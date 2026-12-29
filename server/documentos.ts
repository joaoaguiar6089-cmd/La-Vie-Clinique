import express, { type Request, type Response, type Router } from 'express';
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { ehZulia } from '../src/lib/projetoFirebase';
import type {
  ArquivoAssinado,
  ClienteDoDocumento,
  ClinicProfile,
  DocumentoDaClinica,
  NivelDoAceite,
  Patient,
  ProvaDoAceite,
} from '../src/types';
import {
  clienteDoCadastro,
  clinicaDoPerfil,
  hojeNaClinica,
  impedimentosDoEnvio,
  podeAnexarAssinado,
  podeCancelar,
  podeCorrigir,
  textoDoCodigo,
  textoDoDocumento,
  TIPOS_DE_DOCUMENTO,
  TITULO_MAX,
  NIVEIS_DO_ACEITE,
} from '../src/utils/documentosDaClinica';
import { equipeInteira } from '../src/utils/equipe';
import { podeFazer, type Permissao } from '../src/utils/funcoes';
import { UID_DA_CLIENTE, type EntradaDoHistorico } from '../src/utils/historico';
import { chaveDeNome } from '../src/utils/templateMatching';
import { clinicaDoPedido, colecaoDaClinica } from './clinicas';
import { nomeNaEquipe } from './equipe';
import { criarLimitador, idDoLink, resolverPaciente } from './fichaPublica';
import { arquivosDaClinica, bancoAdmin, type ArquivosDaClinica } from './firebaseAdmin';
import { baseComFuncoes, registroDoHistorico, type AutorDoRegistro } from './historico';
import { loginDoPedido, type LoginDoPainel } from './login';
import { origemDoPedido, PROVAS, provaParaGravar, sha256, type OrigemDoPedido } from './provaDeAceite';
import { conferirComLimite, esquecerTentativas } from './tentativas';

/**
 * Os documentos da clínica: contrato, garantia, termo, orientações.
 *
 * A equipe escreve o rascunho direto no banco; tudo o que dá valor ao documento passa por aqui, e
 * as regras não deixam mais ninguém fazer:
 *   - enviar: monta o texto final, compara com o que a equipe conferiu na tela, congela e calcula o
 *     SHA-256;
 *   - a cliente abre com CPF e nascimento (cinco erros travam por uma hora, com o contador no
 *     banco), aceita ou pede correção, e a prova nasce junto com o aceite, na mesma transação;
 *   - o papel assinado é registrado com o código de cada arquivo.
 *
 * Rotas (todas em /api/documentos). Da equipe, com `Authorization: Bearer <token do painel>`:
 *   POST /enviar    { id, texto }                   → { documento }
 *   POST /cancelar  { id }                          → { ok }
 *   POST /papel     { id, assinadoEm, arquivos }    → { ok }
 *   POST /excluir-da-paciente { pacienteId }        → { documentos, provas }
 * Da cliente, sem login, com `c` (a clínica) e `id` (o link):
 *   POST /abrir     { id, cpf?, nascimento? }       → { precisaConfirmar } | { documento, prova? }
 *   POST /aceitar   { id, cpf, nascimento, codigo, aceito, nome?, assinatura? } → { documento, prova }
 *   POST /corrigir  { id, cpf, nascimento, texto }  → { documento }
 *
 * Só na plataforma (Zulia): no projeto antigo da La Vie não há papéis nem estas coleções.
 */

export const DOCUMENTOS = 'documents';

export class ErroDoDocumento extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    readonly detalhe?: unknown
  ) {
    super(codigo);
  }
}

/** A clínica em que se está mexendo. Aqui nunca é a raiz. */
export interface Lugar {
  db: Firestore;
  clinicaId: string;
}

const doc = (l: Lugar, id: string): DocumentReference => colecaoDaClinica(l.db, l.clinicaId, DOCUMENTOS).doc(id);
const prova = (l: Lugar, id: string): DocumentReference => colecaoDaClinica(l.db, l.clinicaId, PROVAS).doc(id);
const clinicaRef = (l: Lugar): DocumentReference => l.db.doc(`clinicas/${l.clinicaId}`);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const idDoDocumento = (valor: unknown): string => {
  const id = idDoLink(valor).toLowerCase();
  if (!UUID.test(id)) throw new ErroDoDocumento(404, 'documento-nao-encontrado');
  return id;
};

const lerNaTransacao = async (tx: Transaction, ref: DocumentReference): Promise<DocumentoDaClinica> => {
  const snap = await tx.get(ref);
  if (!snap.exists) throw new ErroDoDocumento(404, 'documento-nao-encontrado');
  return { ...(snap.data() as DocumentoDaClinica), id: snap.id };
};

const historicoDo = (
  d: Pick<DocumentoDaClinica, 'id' | 'titulo' | 'pacienteId' | 'pacienteNome'>,
  acao: string,
  resumo: string
): EntradaDoHistorico => ({
  area: 'documento',
  acao,
  alvoId: d.id,
  alvoNome: `${d.titulo} · ${d.pacienteNome}`,
  pacienteId: d.pacienteId,
  resumo,
});

/** O que a cliente (e a transação do histórico) precisa saber da versão: "", " (versão 2)". */
const daVersao = (d: Pick<DocumentoDaClinica, 'versao'>): string => (d.versao > 1 ? ` (versão ${d.versao})` : '');

// ==========================================
// DA EQUIPE
// ==========================================

/** Quem fez, para o histórico e para a prova do papel. */
export type QuemFez = AutorDoRegistro;

/**
 * Envia (ou, no papel, finaliza para imprimir). O texto é montado de novo aqui, a partir do rascunho,
 * do cadastro e dos Ajustes como estão no banco: se não for igual ao que a equipe acabou de conferir
 * na tela, nada sai.
 */
export async function enviarDocumento(
  l: Lugar,
  quem: QuemFez,
  pedido: { id?: unknown; texto?: unknown },
  agora: Date = new Date()
): Promise<DocumentoDaClinica> {
  const ref = doc(l, idDoDocumento(pedido.id));
  const rascunho = (await ref.get()).data() as DocumentoDaClinica | undefined;
  if (!rascunho) throw new ErroDoDocumento(404, 'documento-nao-encontrado');
  const paciente = await resolverPaciente(l, String(rascunho.pacienteId || ''));
  if (!paciente || paciente.arquivadoEm) throw new ErroDoDocumento(409, 'cliente-nao-encontrada');
  const perfilRef = colecaoDaClinica(l.db, l.clinicaId, 'clinic_settings').doc('main_profile');

  return l.db.runTransaction(async (tx) => {
    const d = await lerNaTransacao(tx, ref);
    if (d.situacao !== 'rascunho') throw new ErroDoDocumento(409, 'ja-enviado');
    if (!(d.tipo in TIPOS_DE_DOCUMENTO) || !(d.nivel in NIVEIS_DO_ACEITE)) throw new ErroDoDocumento(400, 'documento-invalido');
    const [clinica, perfil] = await tx.getAll(clinicaRef(l), perfilRef);
    const anteriorRef = d.versaoAnteriorId ? doc(l, idDoDocumento(d.versaoAnteriorId)) : null;
    const anteriorSnap = anteriorRef ? await tx.get(anteriorRef) : null;
    const anterior = anteriorSnap?.exists ? (anteriorSnap.data() as DocumentoDaClinica) : null;
    if (anterior && anterior.pacienteId !== d.pacienteId && anterior.pacienteId !== paciente.id) {
      throw new ErroDoDocumento(400, 'documento-invalido');
    }
    // Ela aceitou a versão anterior enquanto a nova era escrita: o que vale é o que ela aceitou.
    if (anterior?.situacao === 'aceito') throw new ErroDoDocumento(409, 'versao-anterior-aceita');
    if (anterior?.situacao === 'substituido') throw new ErroDoDocumento(409, 'versao-anterior-substituida');

    const fontes = {
      cliente: clienteDoCadastro(paciente as unknown as Patient),
      clinica: clinicaDoPerfil((perfil.data() || {}) as ClinicProfile),
      hoje: hojeNaClinica(agora),
    };
    const titulo = (d.titulo || '').trim().slice(0, TITULO_MAX);
    const impedimentos = impedimentosDoEnvio({ ...d, titulo }, fontes);
    if (impedimentos.length) throw new ErroDoDocumento(409, 'incompleto', impedimentos);
    const { texto } = textoDoDocumento(d, fontes);
    if (texto !== pedido.texto) throw new ErroDoDocumento(409, 'texto-mudou');

    const versao = anterior ? (Number(anterior.versao) || 1) + 1 : 1;
    const enviado: DocumentoDaClinica = {
      ...d,
      titulo,
      versao,
      situacao: 'enviado',
      pacienteId: paciente.id,
      pacienteNome: fontes.cliente.nome,
      texto,
      codigo: sha256(textoDoCodigo({ titulo, versao, texto })),
      cliente: fontes.cliente,
      clinica: fontes.clinica,
      enviadoEm: agora.toISOString(),
      enviadoPorNome: quem.nome,
      updatedAt: agora.toISOString(),
    };
    tx.set(ref, enviado);
    if (anterior && anteriorRef && podeCorrigir(anterior)) {
      tx.update(anteriorRef, { situacao: 'substituido', substituidoPor: ref.id, updatedAt: agora.toISOString() });
    }
    if (baseComFuncoes(clinica.data())) {
      const acao = d.nivel === 'papel' ? 'preparou' : 'enviou';
      tx.set(
        ...registroDoHistorico(
          l.db,
          l.clinicaId,
          quem,
          historicoDo(
            enviado,
            acao,
            d.nivel === 'papel'
              ? `Preparou para assinar no papel “${titulo}”${daVersao(enviado)}, de ${enviado.pacienteNome}`
              : `Enviou para aceite “${titulo}”${daVersao(enviado)}, de ${enviado.pacienteNome}`
          )
        )
      );
    }
    return enviado;
  });
}

export async function cancelarDocumento(
  l: Lugar,
  quem: QuemFez,
  pedido: { id?: unknown },
  agora: Date = new Date()
): Promise<void> {
  const ref = doc(l, idDoDocumento(pedido.id));
  await l.db.runTransaction(async (tx) => {
    const d = await lerNaTransacao(tx, ref);
    if (!podeCancelar(d)) throw new ErroDoDocumento(409, d.situacao === 'aceito' ? 'ja-aceito' : 'situacao');
    const clinica = (await tx.get(clinicaRef(l))).data();
    const em = agora.toISOString();
    tx.update(ref, { situacao: 'cancelado', canceladoEm: em, updatedAt: em });
    if (baseComFuncoes(clinica)) {
      tx.set(
        ...registroDoHistorico(l.db, l.clinicaId, quem, historicoDo(d, 'cancelou', `Cancelou “${d.titulo}”${daVersao(d)}, de ${d.pacienteNome}`))
      );
    }
  });
}

const ARQUIVOS_MAX = 10;
const TAMANHO_MAX = 10 * 1024 * 1024;

/** O que o painel diz ter enviado ao Storage, só com o que é deste documento. */
const arquivosDoPedido = (l: Lugar, documentoId: string, valor: unknown): Omit<ArquivoAssinado, 'conferido'>[] => {
  const pasta = `clinicas/${l.clinicaId}/documentos/${documentoId}/assinados/`;
  const lista = Array.isArray(valor) ? valor : [];
  if (lista.length === 0 || lista.length > ARQUIVOS_MAX) throw new ErroDoDocumento(400, 'arquivo-invalido');
  return lista.map((a: Record<string, unknown>) => {
    const caminho = typeof a?.caminho === 'string' ? a.caminho : '';
    const tipo = typeof a?.tipo === 'string' ? a.tipo : '';
    const codigo = typeof a?.codigo === 'string' ? a.codigo : '';
    const tamanho = Number(a?.tamanho);
    if (
      !caminho.startsWith(pasta) ||
      !/^[\w.-]{1,200}$/.test(caminho.slice(pasta.length)) ||
      !/^(image\/[\w.+-]{1,40}|application\/pdf)$/.test(tipo) ||
      !/^[0-9a-f]{64}$/.test(codigo) ||
      !(tamanho > 0 && tamanho <= TAMANHO_MAX)
    ) {
      throw new ErroDoDocumento(400, 'arquivo-invalido');
    }
    return { caminho, nome: String(a.nome || 'Documento assinado').slice(0, 200), tipo, tamanho, codigo };
  });
};

/** O documento voltou assinado à mão: registra os arquivos e a prova. */
export async function registrarPapelAssinado(
  l: Lugar,
  quem: QuemFez,
  pedido: { id?: unknown; assinadoEm?: unknown; arquivos?: unknown },
  arquivos: ArquivosDaClinica,
  agora: Date = new Date()
): Promise<void> {
  const ref = doc(l, idDoDocumento(pedido.id));
  const assinadoEm = typeof pedido.assinadoEm === 'string' ? pedido.assinadoEm : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(assinadoEm) || assinadoEm > hojeNaClinica(agora)) {
    throw new ErroDoDocumento(400, 'data-invalida');
  }
  const conferidos: ArquivoAssinado[] = [];
  for (const a of arquivosDoPedido(l, ref.id, pedido.arquivos)) {
    // `undefined`: a conta do servidor não alcança os arquivos. O código do navegador fica valendo,
    // e a prova diz que o servidor não o conferiu.
    const conteudo = await arquivos.ler(a.caminho);
    if (conteudo === null || (conteudo && sha256(conteudo) !== a.codigo)) throw new ErroDoDocumento(409, 'arquivo-nao-confere');
    conferidos.push({ ...a, conferido: !!conteudo });
  }

  await l.db.runTransaction(async (tx) => {
    const d = await lerNaTransacao(tx, ref);
    if (!podeAnexarAssinado(d)) throw new ErroDoDocumento(409, d.situacao === 'aceito' ? 'ja-aceito' : 'situacao');
    const clinica = (await tx.get(clinicaRef(l))).data();
    gravarAceite(tx, l, ref, d, 'papel', agora, {
      identidade: 'presencial',
      assinadoEm,
      arquivos: conferidos,
      registradoPorNome: quem.nome,
    });
    if (baseComFuncoes(clinica)) {
      tx.set(
        ...registroDoHistorico(
          l.db,
          l.clinicaId,
          quem,
          historicoDo(d, 'anexou-assinado', `Anexou “${d.titulo}”${daVersao(d)} assinado no papel por ${d.pacienteNome}`)
        )
      );
    }
  });
}

/** A prova e o documento aceito, na mesma transação. `create` recusa uma segunda prova. */
const gravarAceite = (
  tx: Transaction,
  l: Lugar,
  ref: DocumentReference,
  d: DocumentoDaClinica,
  nivel: NivelDoAceite,
  agora: Date,
  resto: Pick<ProvaDoAceite, 'identidade'> & Partial<ProvaDoAceite>
): { documento: DocumentoDaClinica; prova: ProvaDoAceite } => {
  const texto = d.texto || '';
  const codigo = sha256(textoDoCodigo({ titulo: d.titulo, versao: d.versao, texto }));
  // O texto que está no banco tem de ser o que foi congelado no envio.
  if (!texto || codigo !== d.codigo) throw new ErroDoDocumento(409, 'texto-nao-confere');
  const em = agora.toISOString();
  const registro: ProvaDoAceite = {
    id: ref.id,
    tipo: 'documento',
    documentoId: ref.id,
    pacienteId: d.pacienteId,
    titulo: d.titulo,
    versao: d.versao,
    nivel,
    texto,
    codigo,
    nome: d.cliente?.nome || d.pacienteNome,
    cpf: d.cliente?.cpf,
    em,
    ...resto,
  };
  tx.create(prova(l, ref.id), provaParaGravar(registro));
  const mudou = { situacao: 'aceito' as const, aceitoEm: em, aceitoComo: nivel, updatedAt: em };
  tx.update(ref, mudou);
  return { documento: { ...d, ...mudou }, prova: registro };
};

/**
 * Os documentos e as provas de uma cliente arquivada, quando ela é excluída de vez. É a única forma
 * de uma prova sair do banco, e só vale para quem já está no arquivo: o painel chama isto antes de
 * apagar o cadastro. Os arquivos do papel saem também, se a conta do servidor puder apagá-los.
 */
export async function excluirDaPaciente(
  l: Lugar,
  pedido: { pacienteId?: unknown },
  arquivos: ArquivosDaClinica
): Promise<{ documentos: number; provas: number }> {
  const pacienteId = idDoLink(pedido.pacienteId);
  const pacientes = colecaoDaClinica(l.db, l.clinicaId, 'patients');
  const cadastro = pacienteId ? (await pacientes.doc(pacienteId).get()).data() : undefined;
  if (!cadastro?.arquivadoEm) throw new ErroDoDocumento(409, 'nao-arquivada');

  // Os cadastros que um dia foram juntados a este: a prova guarda o id de quando foi feita.
  const ids = [pacienteId];
  for (let i = 0; i < ids.length && ids.length < 50; i++) {
    const juntados = await pacientes.where('juntadoA', '==', ids[i]).get();
    juntados.docs.forEach((d) => !ids.includes(d.id) && ids.push(d.id));
  }
  const documentos = new Map<string, DocumentReference>();
  const provas = new Map<string, DocumentReference>();
  for (const id of ids) {
    const [porPaciente, porArquivo, provasDela] = await Promise.all([
      colecaoDaClinica(l.db, l.clinicaId, DOCUMENTOS).where('pacienteId', '==', id).get(),
      colecaoDaClinica(l.db, l.clinicaId, DOCUMENTOS).where('arquivoDe', '==', id).get(),
      colecaoDaClinica(l.db, l.clinicaId, PROVAS).where('pacienteId', '==', id).get(),
    ]);
    [...porPaciente.docs, ...porArquivo.docs].forEach((d) => documentos.set(d.id, d.ref));
    provasDela.docs.forEach((d) => provas.set(d.id, d.ref));
  }
  for (const id of documentos.keys()) {
    const dela = await prova(l, id).get();
    if (dela.exists) provas.set(id, dela.ref);
  }
  const refs = [...provas.values(), ...documentos.values()];
  for (let i = 0; i < refs.length; i += 400) {
    const lote = l.db.batch();
    refs.slice(i, i + 400).forEach((r) => lote.delete(r));
    await lote.commit();
  }
  await Promise.all(
    [...documentos.keys()].map(async (id) => {
      await esquecerTentativas(l.db, l.clinicaId, chaveDasTentativas(id)).catch(() => {});
      await arquivos
        .apagarPasta(`clinicas/${l.clinicaId}/documentos/${id}/`)
        .catch((e) => console.warn(`[documentos] os arquivos de ${id} não puderam ser apagados:`, (e as Error).message));
    })
  );
  return { documentos: documentos.size, provas: provas.size };
}

// ==========================================
// DA CLIENTE
// ==========================================

export interface PedidoDaCliente {
  id?: unknown;
  cpf?: unknown;
  nascimento?: unknown;
}

/** O que a página dela recebe: nada do que é interno da clínica (rascunho, orçamento, quem enviou). */
export type DocumentoParaACliente = Pick<
  DocumentoDaClinica,
  | 'id'
  | 'titulo'
  | 'tipo'
  | 'nivel'
  | 'situacao'
  | 'versao'
  | 'texto'
  | 'codigo'
  | 'cliente'
  | 'clinica'
  | 'enviadoEm'
  | 'pedidoDeCorrecao'
  | 'aceitoEm'
  | 'aceitoComo'
>;
/** Do papel, ela não recebe os arquivos: os caminhos deles são da clínica. */
export type ProvaParaACliente = Omit<ProvaDoAceite, 'arquivos' | 'pacienteId' | 'ipsDoCaminho'> & { arquivosAssinados?: number };

const paraACliente = (d: DocumentoDaClinica): DocumentoParaACliente => ({
  id: d.id,
  titulo: d.titulo,
  tipo: d.tipo,
  nivel: d.nivel,
  situacao: d.situacao,
  versao: d.versao,
  texto: d.texto,
  codigo: d.codigo,
  cliente: d.cliente,
  clinica: d.clinica,
  enviadoEm: d.enviadoEm,
  pedidoDeCorrecao: d.pedidoDeCorrecao,
  aceitoEm: d.aceitoEm,
  aceitoComo: d.aceitoComo,
});

const provaParaACliente = (p: ProvaDoAceite): ProvaParaACliente => {
  const { arquivos, pacienteId: _p, ipsDoCaminho: _i, ...resto } = p;
  delete (resto as Record<string, unknown>).registradoEm;
  return { ...resto, ...(arquivos ? { arquivosAssinados: arquivos.length } : {}) };
};

const chaveDasTentativas = (id: string): string => `documento-${id}`;

export type LimitesDosDocumentos = ReturnType<typeof criarLimites>;
export const criarLimites = (agora?: () => number) => ({
  pedidosPorIp: criarLimitador(120, 10 * 60 * 1000, agora),
  /** Por endereço, somando todos os documentos: quem testa links alheios para aqui. */
  errosPorIp: criarLimitador(20, 60 * 60 * 1000, agora),
});

const digitos = (valor: unknown): string => (typeof valor === 'string' ? valor.replace(/\D/g, '') : '');

/** O documento do link, só depois de conferir CPF e nascimento com o que estava no envio. */
const documentoDaCliente = async (
  l: Lugar,
  pedido: PedidoDaCliente,
  limites: LimitesDosDocumentos,
  ip: string,
  agora: Date
): Promise<DocumentoDaClinica | null> => {
  const id = idDoDocumento(pedido.id);
  const snap = await doc(l, id).get();
  const d = snap.exists ? { ...(snap.data() as DocumentoDaClinica), id } : null;
  if (!d || d.situacao === 'rascunho') throw new ErroDoDocumento(404, 'documento-nao-encontrado');
  if (d.situacao === 'cancelado' || d.situacao === 'substituido') throw new ErroDoDocumento(410, d.situacao);
  if (pedido.cpf === undefined && pedido.nascimento === undefined) return null;

  if (limites.errosPorIp.esgotado(`ip:${ip}`)) throw new ErroDoDocumento(429, 'tentativas');
  const cliente: ClienteDoDocumento | undefined = d.cliente;
  const confere =
    !!cliente?.cpf &&
    !!cliente.dataNascimento &&
    digitos(pedido.cpf) === cliente.cpf &&
    pedido.nascimento === cliente.dataNascimento;
  const resultado = await conferirComLimite(l.db, l.clinicaId, chaveDasTentativas(id), confere, agora);
  if (resultado === 'ok') return d;
  if (!confere) limites.errosPorIp.usar(`ip:${ip}`);
  throw resultado === 'travado' ? new ErroDoDocumento(429, 'tentativas') : new ErroDoDocumento(403, 'identidade');
};

export async function abrirDocumento(
  l: Lugar,
  pedido: PedidoDaCliente,
  limites: LimitesDosDocumentos,
  origem: OrigemDoPedido,
  agora: Date = new Date()
): Promise<{ precisaConfirmar: true } | { documento: DocumentoParaACliente; prova?: ProvaParaACliente }> {
  const d = await documentoDaCliente(l, pedido, limites, origem.ip, agora);
  if (!d) return { precisaConfirmar: true };
  const registro = d.situacao === 'aceito' ? ((await prova(l, d.id).get()).data() as ProvaDoAceite | undefined) : undefined;
  return { documento: paraACliente(d), ...(registro ? { prova: provaParaACliente(registro) } : {}) };
}

const ASSINATURA_MAX = 200_000;
const INICIO_DO_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A assinatura com o dedo: um PNG embutido, de verdade, e pequeno. */
const assinaturaValida = (valor: unknown): string => {
  const achado =
    typeof valor === 'string' && valor.length <= ASSINATURA_MAX ? /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(valor) : null;
  const bytes = achado ? Buffer.from(achado[1], 'base64') : null;
  if (!bytes || bytes.length < 100 || !bytes.subarray(0, 8).equals(INICIO_DO_PNG)) {
    throw new ErroDoDocumento(400, 'assinatura-obrigatoria');
  }
  return valor as string;
};

export async function aceitarDocumento(
  l: Lugar,
  pedido: PedidoDaCliente & { codigo?: unknown; aceito?: unknown; nome?: unknown; assinatura?: unknown },
  limites: LimitesDosDocumentos,
  origem: OrigemDoPedido,
  agora: Date = new Date()
): Promise<{ documento: DocumentoParaACliente; prova: ProvaParaACliente }> {
  const conferido = await documentoDaCliente(l, pedido, limites, origem.ip, agora);
  if (!conferido) throw new ErroDoDocumento(403, 'identidade');
  if (pedido.aceito !== true) throw new ErroDoDocumento(400, 'aceite-obrigatorio');
  const ref = doc(l, conferido.id);

  const feito = await l.db.runTransaction(async (tx) => {
    const d = await lerNaTransacao(tx, ref);
    if (d.situacao !== 'enviado') throw new ErroDoDocumento(409, d.situacao === 'aceito' ? 'ja-aceito' : 'situacao');
    if (d.nivel === 'papel') throw new ErroDoDocumento(409, 'so-no-papel');
    // O código vem da página dela: é a versão que ela tinha na tela.
    if (pedido.codigo !== d.codigo) throw new ErroDoDocumento(409, 'texto-mudou');
    const reforco: Partial<ProvaDoAceite> = {};
    if (d.nivel === 'reforcado') {
      const nome = typeof pedido.nome === 'string' ? pedido.nome.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
      if (!nome || chaveDeNome(nome) !== chaveDeNome(d.cliente?.nome)) throw new ErroDoDocumento(400, 'nome-nao-confere');
      reforco.nomeDigitado = nome;
      reforco.assinatura = assinaturaValida(pedido.assinatura);
    }
    const clinica = (await tx.get(clinicaRef(l))).data();
    const aceite = gravarAceite(tx, l, ref, d, d.nivel, agora, {
      identidade: 'cpf-e-nascimento',
      ip: origem.ip,
      ipsDoCaminho: origem.ipsDoCaminho,
      aparelho: origem.aparelho,
      ...reforco,
    });
    if (baseComFuncoes(clinica)) {
      tx.set(
        ...registroDoHistorico(
          l.db,
          l.clinicaId,
          { uid: UID_DA_CLIENTE, nome: d.pacienteNome },
          historicoDo(d, 'aceitou', `${d.pacienteNome} aceitou pelo link “${d.titulo}”${daVersao(d)}`)
        )
      );
    }
    return aceite;
  });
  return { documento: paraACliente(feito.documento), prova: provaParaACliente(feito.prova) };
}

export async function pedirCorrecao(
  l: Lugar,
  pedido: PedidoDaCliente & { texto?: unknown },
  limites: LimitesDosDocumentos,
  origem: OrigemDoPedido,
  agora: Date = new Date()
): Promise<{ documento: DocumentoParaACliente }> {
  const conferido = await documentoDaCliente(l, pedido, limites, origem.ip, agora);
  if (!conferido) throw new ErroDoDocumento(403, 'identidade');
  const texto = typeof pedido.texto === 'string' ? pedido.texto.replace(/\r\n?/g, '\n').trim().slice(0, 1000) : '';
  if (!texto) throw new ErroDoDocumento(400, 'texto-obrigatorio');
  const ref = doc(l, conferido.id);
  const documento = await l.db.runTransaction(async (tx) => {
    const d = await lerNaTransacao(tx, ref);
    if (d.situacao !== 'enviado') throw new ErroDoDocumento(409, d.situacao === 'aceito' ? 'ja-aceito' : 'situacao');
    const clinica = (await tx.get(clinicaRef(l))).data();
    const em = agora.toISOString();
    const mudou = { situacao: 'correcao' as const, pedidoDeCorrecao: { texto, em }, updatedAt: em };
    tx.update(ref, mudou);
    if (baseComFuncoes(clinica)) {
      tx.set(
        ...registroDoHistorico(
          l.db,
          l.clinicaId,
          { uid: UID_DA_CLIENTE, nome: d.pacienteNome },
          historicoDo(d, 'pediu-correcao', `${d.pacienteNome} pediu correção em “${d.titulo}”${daVersao(d)}`)
        )
      );
    }
    return { ...d, ...mudou };
  });
  return { documento: paraACliente(documento) };
}

// ==========================================
// ROTAS
// ==========================================

export interface OpcoesDosDocumentos {
  banco?: () => Firestore | null;
  login?: (req: Request) => Promise<LoginDoPainel | null>;
  limites?: LimitesDosDocumentos;
  arquivos?: ArquivosDaClinica;
  /** Para os testes. */
  zulia?: boolean;
}

export function criarRotasDosDocumentos(opcoes: OpcoesDosDocumentos = {}): Router {
  const banco = opcoes.banco ?? bancoAdmin;
  const verificar = opcoes.login ?? loginDoPedido;
  const limites = opcoes.limites ?? criarLimites();
  const arquivos = opcoes.arquivos ?? arquivosDaClinica;
  const zulia = opcoes.zulia ?? ehZulia;

  const rotas = express.Router();
  rotas.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  rotas.use(express.json({ limit: '512kb' }));

  const responder = async (res: Response, contexto: string, fazer: () => Promise<unknown>) => {
    try {
      res.json((await fazer()) ?? { ok: true });
    } catch (erro) {
      if (erro instanceof ErroDoDocumento) {
        res.status(erro.status).json({ erro: erro.codigo, ...(erro.detalhe ? { detalhe: erro.detalhe } : {}) });
        return;
      }
      console.error(`[documentos] ${contexto}:`, erro);
      res.status(500).json({ erro: 'interno' });
    }
  };

  const bancoOuErro = (): Firestore => {
    if (!zulia) throw new ErroDoDocumento(404, 'so-na-plataforma');
    const db = banco();
    if (!db) throw new ErroDoDocumento(503, 'servidor-nao-configurado');
    return db;
  };

  /** Uma rota da equipe: o login do painel, com a permissão, e o nome de quem fez. */
  const daEquipe = (
    rota: string,
    permissao: Permissao,
    fazer: (l: Lugar, quem: QuemFez, corpo: Record<string, unknown>) => Promise<unknown>
  ) =>
    rotas.post(rota, (req, res) =>
      responder(res, rota, async () => {
        const db = bancoOuErro();
        const login = await verificar(req).catch((e) => {
          console.warn('[documentos] não foi possível conferir o login:', e);
          return null;
        });
        if (!login) throw new ErroDoDocumento(401, 'login');
        if (!login.clinicaId || !podeFazer(login.papel, permissao)) throw new ErroDoDocumento(403, 'sem-permissao');
        const l = { db, clinicaId: login.clinicaId };
        const perfil = await colecaoDaClinica(db, l.clinicaId, 'clinic_settings').doc('main_profile').get();
        const nome = nomeNaEquipe(equipeInteira(perfil.data() as ClinicProfile | undefined), login.uid, login.email);
        return fazer(l, { uid: login.uid, nome }, req.body || {});
      })
    );

  daEquipe('/enviar', 'vendas', async (l, quem, corpo) => ({ documento: await enviarDocumento(l, quem, corpo) }));
  daEquipe('/cancelar', 'vendas', (l, quem, corpo) => cancelarDocumento(l, quem, corpo));
  daEquipe('/papel', 'vendas', (l, quem, corpo) => registrarPapelAssinado(l, quem, corpo, arquivos));
  daEquipe('/excluir-da-paciente', 'saude', (l, _quem, corpo) => excluirDaPaciente(l, corpo, arquivos));

  /** Uma rota da cliente: sem login, com a clínica do link. */
  const daCliente = (rota: string, fazer: (l: Lugar, corpo: Record<string, unknown>, origem: OrigemDoPedido) => Promise<unknown>) =>
    rotas.post(rota, (req, res) =>
      responder(res, rota, async () => {
        const db = bancoOuErro();
        const origem = origemDoPedido(req);
        if (!limites.pedidosPorIp.usar(`ip:${origem.ip}`)) throw new ErroDoDocumento(429, 'muitos-pedidos');
        const clinicaId = clinicaDoPedido(req.body?.c, zulia);
        if (!clinicaId) throw new ErroDoDocumento(404, 'clinica-nao-encontrada');
        return fazer({ db, clinicaId }, req.body || {}, origem);
      })
    );

  daCliente('/abrir', (l, corpo, origem) => abrirDocumento(l, corpo, limites, origem));
  daCliente('/aceitar', (l, corpo, origem) => aceitarDocumento(l, corpo, limites, origem));
  daCliente('/corrigir', (l, corpo, origem) => pedirCorrecao(l, corpo, limites, origem));

  // Qualquer outro caminho aqui dentro é da API: 404 em JSON, nunca a página do site.
  rotas.use((_req, res) => {
    res.status(404).json({ erro: 'rota' });
  });
  return rotas;
}
