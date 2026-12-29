import { deleteDoc, doc, getDoc, onSnapshot, setDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { colecao, documento } from '../lib/clinicaAtual';
import { ehZulia } from '../lib/projetoFirebase';
import type { ClinicProfile, DocumentoDaClinica, ModeloDeDocumento, ProvaDoAceite } from '../types';
import {
  CAMPOS_DO_DOCUMENTO,
  descricaoDoCampo,
  textoDoCodigo,
  type ImpedimentoDoEnvio,
} from '../utils/documentosDaClinica';
import { buildPublicLink } from '../utils/publicLinks';
import type { AssinadoEnviado } from './comprovantes';
import { chamarDocumentos, ErroDoDocumento } from './documentoPublicoApi';
import { comoEstava, registrarNoHistorico } from './historico';
import { subscribeShared } from './sharedSubscription';

/**
 * Os documentos da clínica, do lado do painel. Os modelos e os rascunhos a equipe grava direto no
 * banco; enviar, cancelar e registrar o papel assinado passam pelo servidor, que congela o texto e
 * guarda a prova (ver `server/documentos.ts`).
 */

const MODELOS = 'document_templates';
const DOCUMENTOS = 'documents';
const PROVAS = 'document_acceptances';

const semVazios = <T extends object>(dados: T): T =>
  Object.fromEntries(Object.entries(dados).filter(([, v]) => v !== undefined)) as T;

const agoraIso = () => new Date().toISOString();

// ==========================================
// LEITURAS
// ==========================================

const assinarDocumentos = (onUpdate: (docs: DocumentoDaClinica[]) => void, onError?: (e: Error) => void) =>
  onSnapshot(
    colecao(DOCUMENTOS),
    (snap) =>
      onUpdate(
        snap.docs
          .filter((d) => !d.get('arquivadoEm'))
          .map((d) => ({ ...(d.data() as DocumentoDaClinica), id: d.id }))
          .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''))
      ),
    (e) => {
      console.error('Documentos subscription error:', e);
      onError?.(e);
    }
  );

/** Os documentos das clientes, do que mudou por último para o mais antigo. O arquivo fica de fora. */
export const subscribeToDocumentos = (onUpdate: (docs: DocumentoDaClinica[]) => void, onError?: (e: Error) => void) =>
  subscribeShared<DocumentoDaClinica[]>(DOCUMENTOS, assinarDocumentos, onUpdate, onError);

const assinarModelos = (onUpdate: (modelos: ModeloDeDocumento[]) => void, onError?: (e: Error) => void) =>
  onSnapshot(
    colecao(MODELOS),
    (snap) =>
      onUpdate(
        snap.docs
          .map((d) => ({ ...(d.data() as ModeloDeDocumento), id: d.id }))
          .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      ),
    (e) => {
      console.error('Modelos de documento subscription error:', e);
      onError?.(e);
    }
  );

export const subscribeToModelosDeDocumento = (
  onUpdate: (modelos: ModeloDeDocumento[]) => void,
  onError?: (e: Error) => void
) => subscribeShared<ModeloDeDocumento[]>(MODELOS, assinarModelos, onUpdate, onError);

/**
 * A prova de um aceite. `null` quando ela não existe ou esta função não a alcança (a da anamnese é
 * dado de saúde). No projeto antigo da La Vie não há provas legíveis.
 */
export async function provaDoAceite(id: string): Promise<ProvaDoAceite | null> {
  if (!ehZulia) return null;
  const snap = await getDoc(documento(PROVAS, id));
  return snap.exists() ? ({ ...(snap.data() as ProvaDoAceite), id: snap.id }) : null;
}

/** SHA-256 em hexadecimal, pelo navegador. `null` onde ele não oferece isso (página sem https). */
export async function codigoDoTexto(texto: string): Promise<string | null> {
  if (!crypto.subtle) return null;
  const resumo = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(resumo)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Refaz a conta: o texto que está aqui ainda dá o código que foi gravado? */
export const textoConfere = async (d: { titulo: string; versao: number; texto?: string; codigo?: string }): Promise<boolean | null> => {
  const codigo = await codigoDoTexto(textoDoCodigo({ titulo: d.titulo, versao: d.versao, texto: d.texto || '' }));
  return codigo === null ? null : codigo === d.codigo;
};

// ==========================================
// MODELOS
// ==========================================

export async function salvarModeloDeDocumento(modelo: ModeloDeDocumento): Promise<void> {
  const ref = documento(MODELOS, modelo.id);
  const antes = await comoEstava<ModeloDeDocumento>(ref);
  const lote = writeBatch(db);
  lote.set(ref, semVazios({ ...modelo, updatedAt: agoraIso() }));
  const mudou = !antes || (['nome', 'tipo', 'nivel', 'texto', 'rascunho'] as const).some((c) => antes[c] !== modelo[c]);
  registrarNoHistorico(
    lote,
    mudou
      ? {
          area: 'documento',
          acao: antes ? 'alterou-modelo' : 'salvou-modelo',
          alvoId: modelo.id,
          alvoNome: modelo.nome,
          resumo:
            antes?.rascunho && !modelo.rascunho
              ? `Marcou o modelo “${modelo.nome}” como pronto para usar`
              : `${antes ? 'Alterou' : 'Salvou'} o modelo “${modelo.nome}”`,
        }
      : null
  );
  await lote.commit();
}

/** Excluir o modelo não mexe em nenhum documento feito com ele: cada um tem o próprio texto. */
export async function excluirModeloDeDocumento(modelo: ModeloDeDocumento): Promise<void> {
  const lote = writeBatch(db);
  lote.delete(documento(MODELOS, modelo.id));
  registrarNoHistorico(lote, {
    area: 'documento',
    acao: 'excluiu-modelo',
    alvoId: modelo.id,
    alvoNome: modelo.nome,
    resumo: `Excluiu o modelo “${modelo.nome}”`,
  });
  await lote.commit();
}

export const novoIdDeModelo = (): string => doc(colecao(MODELOS)).id;

// ==========================================
// RASCUNHO
// ==========================================

const CAMPOS_DO_RASCUNHO = [
  'id', 'titulo', 'tipo', 'nivel', 'versao', 'versaoAnteriorId', 'modeloId', 'pacienteId', 'pacienteNome',
  'orcamentoId', 'orcamentoNumero', 'textoBase', 'valores', 'createdAt', 'criadoPorUid',
] as const satisfies readonly (keyof DocumentoDaClinica)[];

/** Grava o rascunho, só com os campos que as regras deixam a equipe escrever. */
export async function salvarRascunho(d: DocumentoDaClinica): Promise<void> {
  const dados = Object.fromEntries(CAMPOS_DO_RASCUNHO.map((c) => [c, d[c]]));
  await setDoc(
    documento(DOCUMENTOS, d.id),
    semVazios({
      ...dados,
      criadoPorUid: d.criadoPorUid || auth.currentUser?.uid,
      situacao: 'rascunho',
      updatedAt: agoraIso(),
    })
  );
}

export const excluirRascunho = (id: string): Promise<void> => deleteDoc(documento(DOCUMENTOS, id));

// ==========================================
// PELO SERVIDOR
// ==========================================

async function chamarDaEquipe<T>(rota: string, corpo: object): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new ErroDoDocumento('login', 401);
  return chamarDocumentos<T>(rota, corpo, token);
}

/** `texto`: o que a equipe acabou de conferir na tela. O servidor só envia se montar o mesmo. */
export const enviarDocumento = async (id: string, texto: string): Promise<DocumentoDaClinica> =>
  (await chamarDaEquipe<{ documento: DocumentoDaClinica }>('enviar', { id, texto })).documento;

export const cancelarDocumento = (id: string): Promise<unknown> => chamarDaEquipe('cancelar', { id });

export const registrarPapelAssinado = (id: string, assinadoEm: string, arquivos: AssinadoEnviado[]): Promise<unknown> =>
  chamarDaEquipe('papel', { id, assinadoEm, arquivos });

/** Antes de excluir de vez uma cliente arquivada: as provas só o servidor apaga. */
export const excluirDocumentosDaPaciente = (pacienteId: string): Promise<{ documentos: number; provas: number }> =>
  chamarDaEquipe('excluir-da-paciente', { pacienteId });

export const linkDoDocumento = (clinica: Pick<ClinicProfile, 'publicBaseUrl'>, id: string): string =>
  buildPublicLink(clinica, { documento: id });

// ==========================================
// FRASES
// ==========================================

const listar = (itens: string[]): string =>
  itens.length < 2 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;

/** O que falta para enviar, em frases curtas. */
export const frasesDosImpedimentos = (impedimentos: ImpedimentoDoEnvio[]): string[] =>
  impedimentos.map((i) => {
    switch (i.tipo) {
      case 'titulo':
        return 'Dê um nome ao documento.';
      case 'texto-vazio':
        return 'O documento está sem texto.';
      case 'texto-longo':
        return 'O texto passou do tamanho máximo. Divida em dois documentos.';
      case 'campos':
        return `Falta preencher: ${listar(i.campos.map((c) => descricaoDoCampo(c).rotulo.toLowerCase().replace(/\b(cpf|cnpj)\b/g, (s) => s.toUpperCase())))}.`;
      case 'desconhecidos':
        return `O texto tem ${listar(i.escritos)}, que não é um campo. Os campos são: ${CAMPOS_DO_DOCUMENTO.map((c) => `{${c.escrito}}`).join(', ')}.`;
      case 'lacunas':
        return `Complete no texto: ${i.lacunas.join(' ')}`;
      case 'menor':
        return 'A cliente tem menos de 18 anos. Escolha o aceite no papel, assinado pelo responsável legal.';
    }
  });

/** Uma frase para a equipe, a partir do erro do servidor ou do banco. */
export function mensagemDoErroDoDocumento(erro: unknown): string {
  const codigo = erro instanceof ErroDoDocumento ? erro.codigo : String((erro as { code?: unknown })?.code || '');
  switch (codigo) {
    case 'incompleto':
      return frasesDosImpedimentos(((erro as ErroDoDocumento).detalhe as ImpedimentoDoEnvio[]) || []).join(' ') || 'O documento está incompleto.';
    case 'texto-mudou':
      return 'O cadastro ou os Ajustes mudaram enquanto você conferia. Confira o texto de novo e envie.';
    case 'ja-enviado':
      return 'Este documento já foi enviado.';
    case 'ja-aceito':
      return 'Este documento já foi aceito e não muda mais.';
    case 'versao-anterior-aceita':
      return 'A cliente aceitou a versão anterior enquanto você escrevia esta. Se precisar mudar algo, faça um documento novo.';
    case 'versao-anterior-substituida':
      return 'Já existe uma versão mais nova deste documento.';
    case 'situacao':
      return 'Este documento mudou de situação. Feche e abra de novo.';
    case 'cliente-nao-encontrada':
      return 'O cadastro desta cliente não foi encontrado ou está no arquivo.';
    case 'texto-nao-confere':
      return 'O texto guardado não confere com o código do envio. Avise o suporte.';
    case 'arquivo-nao-confere':
      return 'O arquivo não chegou inteiro. Envie de novo.';
    case 'arquivo-invalido':
      return 'Envie fotos ou PDF, com até 10 MB cada.';
    case 'data-invalida':
      return 'Informe o dia em que ela assinou, até hoje.';
    case 'sem-permissao':
      return 'A sua função não permite isso.';
    case 'login':
      return 'Entre de novo no painel e repita.';
    case 'permission-denied':
      return 'O banco recusou. A área de Documentos ainda não foi ligada nesta clínica, ou a sua função não permite.';
    case 'servidor-nao-configurado':
      return 'O servidor não está configurado. Avise o suporte.';
    default:
      return 'Não foi possível concluir agora. Verifique a conexão e tente de novo.';
  }
}
