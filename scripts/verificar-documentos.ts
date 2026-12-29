/**
 * Confere os documentos com aceite pelo servidor (`server/documentos.ts`): o que o envio congela, o
 * que o link abre, quem aceita e o que fica como prova.
 *
 * O erro que este script caça é o de confiança: um texto que muda depois do envio, um aceite sem
 * prova, um link antigo que ainda aceita, uma cliente que vê o documento de outra (ou de outra
 * clínica), um número infinito de tentativas de CPF, alguém sem a função que envia ou apaga.
 *
 * Roda nos emuladores locais, nunca num projeto de verdade. Leva alguns segundos:
 *
 *   PLATAFORMA=zulia npx -y firebase-tools@15 emulators:exec --only auth,firestore,storage \
 *     --config zulia/firebase.json --project demo-zulia "npx tsx scripts/verificar-documentos.ts"
 */
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { abrirZulia } from './zuliaAdmin';
import { modoPlataforma } from '../src/lib/projetoFirebase';
import { definirBancoAdmin, type ArquivosDaClinica } from '../server/firebaseAdmin';
import { criarLimites, criarRotasDosDocumentos } from '../server/documentos';
import type { LoginDoPainel } from '../server/login';
import type { DocumentoDaClinica, ProvaDoAceite } from '../src/types';
import {
  blocosDoTexto,
  camposDesconhecidos,
  camposUsados,
  clienteDoCadastro,
  clinicaDoPerfil,
  ehMenorDeIdade,
  hojeNaClinica,
  lacunasDoTexto,
  preencherDocumento,
  textoDoCodigo,
  textoDoDocumento,
} from '../src/utils/documentosDaClinica';
import { MODELOS_PRONTOS } from '../src/utils/modelosDeDocumento';
import type { Papel } from '../src/utils/funcoes';

let falhas = 0;
const ok = (nome: string, condicao: boolean, extra = '') => {
  console.log(`${condicao ? '  ok  ' : ' FALHA'}  ${nome}${extra && !condicao ? `  — ${extra}` : ''}`);
  if (!condicao) falhas++;
};

if (modoPlataforma !== 'zulia' || !process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Rode com PLATAFORMA=zulia, dentro dos emuladores (ver o topo do arquivo): este teste grava e apaga.');
  process.exit(1);
}

const zulia = abrirZulia({ emulador: true });
const { db } = zulia;
definirBancoAdmin(db);

const A = 'doc-a';
const B = 'doc-b';
const sha = (t: string | Buffer) => crypto.createHash('sha256').update(t).digest('hex');
const PNG = `data:image/png;base64,${Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(200, 7),
]).toString('base64')}`;

const ANA = { nome: 'Ana Lima', cpf: '111.222.333-44', dataNascimento: '1990-01-05', contato: '11999990000', endereco: 'Rua das Flores, 10' };
const quemAna = { cpf: '111.222.333-44', nascimento: '1990-01-05' };
const BIA = { nome: 'Bia Souza', cpf: '99988877766', dataNascimento: '1985-07-20', contato: '11988880000' };
const quemBia = { cpf: '99988877766', nascimento: '1985-07-20' };
const PERFIL = { name: 'Clínica Alfa', cnpj: '12345678000190', address: 'Av. Central, 1', cityState: 'São Paulo - SP', professionals: [{ id: 'k', name: 'Dra. K', uid: 'uid-admin', title: '', registryNumber: '' }] };

const TEXTO = '# Contrato\n\nEu, **{nome}**, CPF {CPF}, moradora em {endereço}, contrato {procedimentos} por {valor}.\n\n{cidade}, {data}. {clínica}, CNPJ {CNPJ}.';
const VALORES = { procedimentos: 'Limpeza de pele (3 sessões)', valor: 'R$ 300,00' };

const criarRascunho = async (clinica: string, extra: Partial<DocumentoDaClinica> = {}): Promise<string> => {
  const id = crypto.randomUUID();
  await db.doc(`clinicas/${clinica}/documents/${id}`).set({
    id,
    titulo: 'Contrato de serviços',
    tipo: 'contrato',
    nivel: 'reforcado',
    situacao: 'rascunho',
    versao: 1,
    pacienteId: 'pat-ana',
    pacienteNome: 'Ana',
    textoBase: TEXTO,
    valores: VALORES,
    createdAt: new Date().toISOString(),
    ...extra,
  });
  return id;
};
const lerDoc = async (clinica: string, id: string) =>
  (await db.doc(`clinicas/${clinica}/documents/${id}`).get()).data() as DocumentoDaClinica | undefined;
const lerProva = async (clinica: string, id: string) =>
  (await db.doc(`clinicas/${clinica}/document_acceptances/${id}`).get()).data() as ProvaDoAceite | undefined;

const limpar = async () => {
  for (const c of [A, B]) await db.recursiveDelete(db.doc(`clinicas/${c}`));
  await zulia.bucket.deleteFiles({ prefix: `clinicas/${A}/` }).catch(() => {});
};

const preparar = async () => {
  for (const c of [A, B]) {
    await db.doc(`clinicas/${c}`).set({ nome: c, plano: 'completo', versaoDaBase: 2 });
    await db.doc(`clinicas/${c}/clinic_settings/main_profile`).set(PERFIL);
    await db.doc(`clinicas/${c}/patients/pat-ana`).set(ANA);
    await db.doc(`clinicas/${c}/patients/pat-bia`).set(BIA);
  }
  await db.doc(`clinicas/${A}/patients/pat-velha`).set({ nome: 'Ana (duplicada)', juntadoA: 'pat-ana' });
  await db.doc(`clinicas/${A}/patients/pat-menor`).set({ nome: 'Lia Nunes', cpf: '12312312312', dataNascimento: `${new Date().getFullYear() - 15}-01-01` });
  await db.doc(`clinicas/${A}/patients/pat-sem-cpf`).set({ nome: 'Sem CPF' });
};

// ==========================================
// SEM BANCO
// ==========================================

function conferirTexto() {
  console.log('\nO texto do documento');
  ok('campos com e sem acento são o mesmo', camposUsados('{Endereço} {endereco} { CPF }').join() === 'endereco,cpf');
  ok('acha o que não é campo', camposDesconhecidos('{nome} {idade}').join() === '{idade}');
  ok('acha as lacunas do modelo', lacunasDoTexto('Prazo de [preencher: prazo] dias').length === 1);
  const p = preencherDocumento('{nome} e {cpf}', { nome: '{cpf}' });
  ok('valor com chaves não é preenchido de novo', p.texto === '{cpf} e {cpf}' && p.faltando.join() === 'cpf');
  ok('menor de idade: faz 18 amanhã', ehMenorDeIdade('2008-12-30', '2026-12-29'));
  ok('maior de idade: faz 18 hoje', !ehMenorDeIdade('2008-12-29', '2026-12-29'));
  ok('o dia é o da clínica, não o do servidor', hojeNaClinica(new Date('2026-12-30T01:00:00Z')) === '2026-12-29');
  const blocos = blocosDoTexto('# Um\ntexto\nmais\n\n- item **forte**\n<script>alert(1)</script>');
  ok('blocos: título, parágrafo, item, parágrafo', blocos.map((b) => b.tipo).join() === 'titulo,paragrafo,item,paragrafo');
  for (const m of MODELOS_PRONTOS) {
    ok(`modelo pronto “${m.nome}”: só usa campos que existem`, camposDesconhecidos(m.texto).length === 0, camposDesconhecidos(m.texto).join());
  }
}

// ==========================================
// COM O EMULADOR
// ==========================================

type Resposta = { status: number; corpo: any };

async function main() {
  conferirTexto();
  await limpar();
  await preparar();

  // O login vem do cabeçalho, no lugar do token: "Bearer <papel>@<clínica>". O token de verdade é
  // conferido em `verificar-servidor-zulia.ts`.
  const login = async (req: express.Request): Promise<LoginDoPainel | null> => {
    const achado = /^Bearer (\w+)@([\w-]+)$/.exec(req.headers.authorization || '');
    return achado
      ? { uid: `uid-${achado[1]}`, email: null, clinicaId: achado[2], papel: achado[1] as Papel, dono: false, emailVerificado: true, segundoFator: null }
      : null;
  };
  /** O servidor sem acesso aos arquivos, como fica se a conta dele não puder ler o Storage. */
  let semArquivos = false;
  const arquivos: ArquivosDaClinica = {
    ler: async (caminho) => {
      if (semArquivos) return undefined;
      const [existe] = await zulia.bucket.file(caminho).exists();
      return existe ? (await zulia.bucket.file(caminho).download())[0] : null;
    },
    apagarPasta: async (pasta) => {
      const [lista] = await zulia.bucket.getFiles({ prefix: pasta });
      await Promise.all(lista.map((a) => a.delete()));
      return lista.length;
    },
  };
  const app = express();
  app.set('trust proxy', true);
  let limites = criarLimites();
  const limitesVivos = {
    pedidosPorIp: { usar: (k: string) => limites.pedidosPorIp.usar(k), esgotado: (k: string) => limites.pedidosPorIp.esgotado(k) },
    errosPorIp: { usar: (k: string) => limites.errosPorIp.usar(k), esgotado: (k: string) => limites.errosPorIp.esgotado(k) },
  } as ReturnType<typeof criarLimites>;
  app.use('/api/documentos', criarRotasDosDocumentos({ login, arquivos, limites: limitesVivos, zulia: true }));
  app.use('/legado', criarRotasDosDocumentos({ login, arquivos, limites: criarLimites(), zulia: false }));
  const servidor = app.listen(0);
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;

  const pedir = async (rota: string, corpo: object, quem?: string, raiz = '/api/documentos'): Promise<Resposta> => {
    const r = await fetch(`${base}${raiz}/${rota}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Celular da Ana',
        'X-Forwarded-For': '203.0.113.9, 10.0.0.1',
        ...(quem ? { Authorization: `Bearer ${quem}` } : {}),
      },
      body: JSON.stringify(corpo),
    });
    return { status: r.status, corpo: await r.json() };
  };
  const recusa = (nome: string, r: Resposta, status: number, erro: string) =>
    ok(nome, r.status === status && r.corpo.erro === erro, `${r.status} ${JSON.stringify(r.corpo)}`);

  const textoPara = async (clinica: string, id: string): Promise<string> => {
    const d = (await lerDoc(clinica, id))!;
    const paciente = (await db.doc(`clinicas/${clinica}/patients/${d.pacienteId}`).get()).data()!;
    return textoDoDocumento(d, { cliente: clienteDoCadastro(paciente), clinica: clinicaDoPerfil(PERFIL), hoje: hojeNaClinica() }).texto;
  };
  const enviar = async (clinica: string, id: string, quem = `admin@${clinica}`) => pedir('enviar', { id, texto: await textoPara(clinica, id) }, quem);
  const daCliente = (rota: string, id: string, extra: object = {}, c = A) => pedir(rota, { c, id, ...extra });

  console.log('\nEnviar');
  const d1 = await criarRascunho(A);
  const texto1 = await textoPara(A, d1);
  ok('o texto leva os dados dela', texto1.includes('**Ana Lima**, CPF 111.222.333-44') && texto1.includes('Rua das Flores, 10'), texto1);
  recusa('sem login', await pedir('enviar', { id: d1, texto: texto1 }), 401, 'login');
  recusa('login de outra clínica não acha o documento', await pedir('enviar', { id: d1, texto: texto1 }, `admin@${B}`), 404, 'documento-nao-encontrado');
  recusa('texto diferente do que foi conferido', await pedir('enviar', { id: d1, texto: `${texto1} ` }, `admin@${A}`), 409, 'texto-mudou');
  recusa('id que não é aleatório', await pedir('enviar', { id: 'contrato', texto: '' }, `admin@${A}`), 404, 'documento-nao-encontrado');
  recusa('no projeto antigo não existe', await pedir('enviar', { id: d1, texto: texto1 }, `admin@${A}`, '/legado'), 404, 'so-na-plataforma');
  recusa('o rascunho não abre pelo link', await daCliente('abrir', d1), 404, 'documento-nao-encontrado');
  const e1 = await enviar(A, d1, `recepcao@${A}`);
  ok('a recepção envia', e1.status === 200 && e1.corpo.documento.situacao === 'enviado', JSON.stringify(e1.corpo));
  const g1 = (await lerDoc(A, d1))!;
  ok('o texto ficou congelado', g1.texto === texto1);
  ok('o código é o SHA-256 do texto', g1.codigo === sha(textoDoCodigo({ titulo: g1.titulo, versao: 1, texto: texto1 })));
  ok('o retrato dela ficou no documento', g1.cliente?.cpf === '11122233344' && g1.pacienteNome === 'Ana Lima');
  recusa('não envia duas vezes', await enviar(A, d1), 409, 'ja-enviado');

  for (const [nome, extra, tipo] of [
    ['falta preencher um campo', { valores: { procedimentos: 'X' } }, 'campos'],
    ['sobrou uma lacuna do modelo', { textoBase: 'Prazo de [preencher: prazo] dias, {nome}.' }, 'lacunas'],
    ['campo que não existe', { textoBase: 'Olá {idade}' }, 'desconhecidos'],
    ['sem CPF no cadastro, no aceite pelo link', { pacienteId: 'pat-sem-cpf', textoBase: 'Olá' }, 'campos'],
    ['menor de idade, no aceite pelo link', { pacienteId: 'pat-menor', textoBase: 'Olá' }, 'menor'],
    ['sem título', { titulo: ' ' }, 'titulo'],
  ] as [string, Partial<DocumentoDaClinica>, string][]) {
    const r = await enviar(A, await criarRascunho(A, extra));
    ok(`não envia: ${nome}`, r.status === 409 && r.corpo.erro === 'incompleto' && r.corpo.detalhe.some((i: any) => i.tipo === tipo), JSON.stringify(r.corpo));
  }

  console.log('\nAbrir pelo link');
  const fechado = await daCliente('abrir', d1);
  ok('sem se identificar, só diz que precisa confirmar', JSON.stringify(fechado.corpo) === '{"precisaConfirmar":true}', JSON.stringify(fechado.corpo));
  recusa('outra clínica com o mesmo id', await daCliente('abrir', d1, quemAna, B), 404, 'documento-nao-encontrado');
  recusa('outra cliente, com os dados dela', await daCliente('abrir', d1, quemBia), 403, 'identidade');
  recusa('CPF certo, nascimento errado', await daCliente('abrir', d1, { ...quemAna, nascimento: '1990-01-06' }), 403, 'identidade');
  recusa('CPF vazio', await daCliente('abrir', d1, { cpf: '', nascimento: '' }), 403, 'identidade');
  const aberto = await daCliente('abrir', d1, quemAna);
  ok('com CPF e nascimento, abre', aberto.status === 200 && aberto.corpo.documento.texto === texto1, JSON.stringify(aberto.corpo));
  ok('não entrega o que é interno', !['textoBase', 'valores', 'pacienteId', 'enviadoPorNome', 'criadoPorUid', 'orcamentoId'].some((k) => k in aberto.corpo.documento));

  console.log('\nMudar depois do envio');
  await db.doc(`clinicas/${A}/patients/pat-ana`).update({ endereco: 'Outra rua', nome: 'Ana de Outro Nome' });
  await db.doc(`clinicas/${A}/clinic_settings/main_profile`).update({ name: 'Outro nome' });
  const depois = await daCliente('abrir', d1, quemAna);
  ok('mudar o cadastro e os Ajustes não muda o enviado', depois.corpo.documento?.texto === texto1 && depois.corpo.documento?.codigo === g1.codigo);
  await db.doc(`clinicas/${A}/patients/pat-ana`).set(ANA);
  await db.doc(`clinicas/${A}/clinic_settings/main_profile`).set(PERFIL);

  console.log('\nPedir correção e nova versão');
  recusa('sem dizer o quê', await daCliente('corrigir', d1, { ...quemAna, texto: '  ' }), 400, 'texto-obrigatorio');
  recusa('com os dados de outra', await daCliente('corrigir', d1, { ...quemBia, texto: 'x' }), 403, 'identidade');
  const c1 = await daCliente('corrigir', d1, { ...quemAna, texto: 'O endereço mudou' });
  ok('pede a correção', c1.corpo.documento?.situacao === 'correcao' && c1.corpo.documento.pedidoDeCorrecao.texto === 'O endereço mudou', JSON.stringify(c1.corpo));
  recusa('com correção pedida, não aceita', await daCliente('aceitar', d1, { ...quemAna, codigo: g1.codigo, aceito: true, nome: 'Ana Lima', assinatura: PNG }), 409, 'situacao');
  const d2 = await criarRascunho(A, { versaoAnteriorId: d1 });
  ok('enquanto a nova não sai, a antiga continua lá', (await daCliente('abrir', d1, quemAna)).status === 200);
  const e2 = await enviar(A, d2);
  ok('a nova sai como versão 2', e2.corpo.documento?.versao === 2, JSON.stringify(e2.corpo));
  recusa('o link antigo deixa de abrir', await daCliente('abrir', d1, quemAna), 410, 'substituido');
  recusa('e de aceitar', await daCliente('aceitar', d1, { ...quemAna, codigo: g1.codigo, aceito: true, nome: 'Ana Lima', assinatura: PNG }), 410, 'substituido');
  const deBia = await criarRascunho(A, { versaoAnteriorId: d2, pacienteId: 'pat-bia', textoBase: 'Olá {nome}' });
  recusa('não vira versão do documento de outra cliente', await enviar(A, deBia), 400, 'documento-invalido');

  console.log('\nAceitar');
  const codigo2 = (await lerDoc(A, d2))!.codigo;
  const aceite = { ...quemAna, codigo: codigo2, aceito: true, nome: 'ana  lima', assinatura: PNG };
  recusa('sem marcar que aceita', await daCliente('aceitar', d2, { ...aceite, aceito: 'true' }), 400, 'aceite-obrigatorio');
  recusa('sem se identificar', await pedir('aceitar', { c: A, id: d2, codigo: codigo2, aceito: true }), 403, 'identidade');
  recusa('com o código de outra versão', await daCliente('aceitar', d2, { ...aceite, codigo: g1.codigo }), 409, 'texto-mudou');
  recusa('com outro nome', await daCliente('aceitar', d2, { ...aceite, nome: 'Bia Souza' }), 400, 'nome-nao-confere');
  recusa('sem a assinatura', await daCliente('aceitar', d2, { ...aceite, assinatura: '' }), 400, 'assinatura-obrigatoria');
  recusa('com uma assinatura que não é imagem', await daCliente('aceitar', d2, { ...aceite, assinatura: `data:image/png;base64,${Buffer.alloc(300, 65).toString('base64')}` }), 400, 'assinatura-obrigatoria');
  ok('nada disso deixou prova', !(await lerProva(A, d2)));
  await db.doc(`clinicas/${A}/documents/${d2}`).update({ texto: 'Texto trocado por fora' });
  recusa('texto trocado no banco é percebido', await daCliente('aceitar', d2, aceite), 409, 'texto-nao-confere');
  await db.doc(`clinicas/${A}/documents/${d2}`).update({ texto: e2.corpo.documento.texto });
  const juntos = await Promise.all([1, 2, 3].map(() => daCliente('aceitar', d2, aceite)));
  ok('três toques ao mesmo tempo: um aceite só', juntos.filter((r) => r.status === 200).length === 1 && juntos.filter((r) => r.corpo.erro === 'ja-aceito').length === 2, JSON.stringify(juntos.map((j) => j.corpo.erro)));
  const p2 = (await lerProva(A, d2))!;
  const g2 = (await lerDoc(A, d2))!;
  ok('o documento ficou aceito', g2.situacao === 'aceito' && g2.aceitoComo === 'reforcado' && g2.aceitoEm === p2.em);
  ok('a prova tem o texto e o código dele', p2.texto === g2.texto && p2.codigo === sha(textoDoCodigo(p2)));
  ok('tem de onde veio', p2.ipsDoCaminho === '203.0.113.9, 10.0.0.1' && p2.aparelho === 'Celular da Ana' && !!p2.ip && !!p2.em);
  ok('tem o nome digitado e a assinatura', p2.nomeDigitado === 'ana lima' && p2.assinatura === PNG && p2.identidade === 'cpf-e-nascimento');
  ok('tem a hora do banco', !!(p2 as any).registradoEm);
  const visto = (await daCliente('abrir', d2, quemAna)).corpo;
  ok('ela vê o documento aceito com a prova', visto.prova?.codigo === g2.codigo && visto.prova.nomeDigitado === 'ana lima');
  ok('sem o caminho interno nem o id do cadastro', !('ipsDoCaminho' in visto.prova) && !('pacienteId' in visto.prova) && !('registradoEm' in visto.prova));

  console.log('\nDepois de aceito, não muda mais');
  recusa('não cancela', await pedir('cancelar', { id: d2 }, `admin@${A}`), 409, 'ja-aceito');
  recusa('não pede correção', await daCliente('corrigir', d2, { ...quemAna, texto: 'x' }), 409, 'ja-aceito');
  recusa('não ganha outra versão', await enviar(A, await criarRascunho(A, { versaoAnteriorId: d2 })), 409, 'versao-anterior-aceita');
  recusa('não recebe papel assinado', await pedir('papel', { id: d2, assinadoEm: '2026-01-01', arquivos: [{ caminho: `clinicas/${A}/documentos/${d2}/assinados/a.pdf`, tipo: 'application/pdf', tamanho: 10, codigo: 'a'.repeat(64) }] }, `admin@${A}`), 409, 'arquivo-nao-confere');

  console.log('\nCancelar');
  const d3 = await criarRascunho(A, { nivel: 'simples', tipo: 'orientacoes', textoBase: 'Beba água, {nome}.' });
  await enviar(A, d3);
  ok('o financeiro cancela', (await pedir('cancelar', { id: d3 }, `financeiro@${A}`)).status === 200);
  recusa('o link cancelado não abre', await daCliente('abrir', d3, quemAna), 410, 'cancelado');
  recusa('nem aceita', await daCliente('aceitar', d3, { ...quemAna, codigo: 'x', aceito: true }), 410, 'cancelado');

  console.log('\nAceite simples');
  const d4 = await criarRascunho(A, { nivel: 'simples', tipo: 'orientacoes', textoBase: 'Beba água, {nome}.', pacienteId: 'pat-velha' });
  const e4 = await pedir('enviar', { id: d4, texto: 'Beba água, Ana Lima.' }, `admin@${A}`);
  ok('cadastro juntado: vai para o que ficou', e4.corpo.documento?.pacienteId === 'pat-ana', JSON.stringify(e4.corpo));
  const a4 = await daCliente('aceitar', d4, { ...quemAna, codigo: e4.corpo.documento.codigo, aceito: true, nome: 'Qualquer', assinatura: PNG });
  ok('aceita só com a marcação', a4.status === 200 && a4.corpo.prova.nivel === 'simples', JSON.stringify(a4.corpo));
  ok('e a prova não diz o que ela não fez', !(await lerProva(A, d4))!.nomeDigitado && !(await lerProva(A, d4))!.assinatura);

  console.log('\nCinco erros travam por uma hora');
  const d5 = await criarRascunho(A, { nivel: 'simples', tipo: 'orientacoes', textoBase: 'Oi, {nome}.' });
  await enviar(A, d5);
  const erros = await Promise.all(Array.from({ length: 12 }, (_, i) => daCliente('abrir', d5, { ...quemAna, cpf: String(10000000000 + i) })));
  ok('de doze palpites ao mesmo tempo, só quatro têm resposta de "não confere"', erros.filter((r) => r.corpo.erro === 'identidade').length === 4 && erros.filter((r) => r.status === 429).length === 8, erros.map((r) => r.corpo.erro).join());
  recusa('travado, nem os dados certos abrem', await daCliente('abrir', d5, quemAna), 429, 'tentativas');
  limites = criarLimites();
  recusa('e a trava sobrevive a reiniciar o servidor', await daCliente('abrir', d5, quemAna), 429, 'tentativas');
  recusa('nem o aceite passa', await daCliente('aceitar', d5, { ...quemAna, codigo: 'x', aceito: true }), 429, 'tentativas');
  ok('os outros documentos dela seguem abrindo', (await daCliente('abrir', d2, quemAna)).status === 200);
  await db.doc(`clinicas/${A}/access_attempts/documento-${d5}`).update({ ate: Date.now() - 1 });
  ok('passada a hora, abre', (await daCliente('abrir', d5, quemAna)).status === 200);
  ok('e o contador some', !(await db.doc(`clinicas/${A}/access_attempts/documento-${d5}`).get()).exists);

  console.log('\nNo papel');
  const d6 = await criarRascunho(A, { nivel: 'papel', pacienteId: 'pat-menor', textoBase: 'Eu, {nome}, aceito.' });
  const e6 = await enviar(A, d6);
  ok('menor de idade pode, no papel, mesmo sem outros dados', e6.status === 200, JSON.stringify(e6.corpo));
  recusa('não se aceita pelo link', await daCliente('aceitar', d6, { cpf: '12312312312', nascimento: `${new Date().getFullYear() - 15}-01-01`, codigo: e6.corpo.documento.codigo, aceito: true }), 409, 'so-no-papel');
  const folha = Buffer.from('%PDF-1.4 folha assinada');
  const caminho = `clinicas/${A}/documentos/${d6}/assinados/folha.pdf`;
  await zulia.bucket.file(caminho).save(folha, { contentType: 'application/pdf' });
  const arq = { caminho, nome: 'folha.pdf', tipo: 'application/pdf', tamanho: folha.length, codigo: sha(folha) };
  const hoje = hojeNaClinica();
  recusa('sem arquivo', await pedir('papel', { id: d6, assinadoEm: hoje, arquivos: [] }, `admin@${A}`), 400, 'arquivo-invalido');
  recusa('arquivo de outra pasta', await pedir('papel', { id: d6, assinadoEm: hoje, arquivos: [{ ...arq, caminho: `clinicas/${B}/documentos/${d6}/assinados/folha.pdf` }] }, `admin@${A}`), 400, 'arquivo-invalido');
  recusa('código que não é o do arquivo', await pedir('papel', { id: d6, assinadoEm: hoje, arquivos: [{ ...arq, codigo: 'a'.repeat(64) }] }, `admin@${A}`), 409, 'arquivo-nao-confere');
  recusa('assinado no futuro', await pedir('papel', { id: d6, assinadoEm: '2999-01-01', arquivos: [arq] }, `admin@${A}`), 400, 'data-invalida');
  recusa('outra clínica', await pedir('papel', { id: d6, assinadoEm: hoje, arquivos: [arq] }, `admin@${B}`), 400, 'arquivo-invalido');
  ok('registra o assinado', (await pedir('papel', { id: d6, assinadoEm: hoje, arquivos: [arq] }, `admin@${A}`)).status === 200);
  const p6 = (await lerProva(A, d6))!;
  ok('com o código do arquivo conferido e quem registrou', p6.arquivos?.[0].conferido === true && p6.registradoPorNome === 'Dra. K' && p6.nivel === 'papel' && p6.assinadoEm === hoje, JSON.stringify(p6));
  semArquivos = true;
  const d7 = await criarRascunho(A, { textoBase: 'Oi, {nome}.' });
  await enviar(A, d7);
  const arq7 = { ...arq, caminho: `clinicas/${A}/documentos/${d7}/assinados/f.pdf` };
  ok('o enviado pelo link também pode ser assinado no papel', (await pedir('papel', { id: d7, assinadoEm: hoje, arquivos: [arq7] }, `admin@${A}`)).status === 200);
  ok('sem acesso aos arquivos, a prova diz que não conferiu', (await lerProva(A, d7))!.arquivos?.[0].conferido === false);
  semArquivos = false;

  console.log('\nHistórico');
  const historico = (await db.collection(`clinicas/${A}/audit_log`).where('alvoId', 'in', [d1, d2, d3, d6]).get()).docs.map((d) => d.data());
  const acoes = (id: string) => historico.filter((h) => h.alvoId === id).map((h) => `${h.acao}:${h.porUid}`).sort().join();
  ok('envio e pedido de correção', acoes(d1) === 'enviou:uid-recepcao,pediu-correcao:cliente', acoes(d1));
  ok('aceite no nome dela', acoes(d2) === 'aceitou:cliente,enviou:uid-admin' && historico.some((h) => h.porNome === 'Ana Lima'), acoes(d2));
  ok('cancelamento', acoes(d3) === 'cancelou:uid-financeiro,enviou:uid-admin', acoes(d3));
  ok('papel', acoes(d6) === 'anexou-assinado:uid-admin,preparou:uid-admin', acoes(d6));

  console.log('\nExcluir de vez uma cliente arquivada');
  recusa('cliente ativa não', await pedir('excluir-da-paciente', { pacienteId: 'pat-ana' }, `admin@${A}`), 409, 'nao-arquivada');
  await db.doc(`clinicas/${A}/patients/pat-ana`).update({ arquivadoEm: new Date().toISOString() });
  recusa('a recepção não', await pedir('excluir-da-paciente', { pacienteId: 'pat-ana' }, `recepcao@${A}`), 403, 'sem-permissao');
  await db.doc(`clinicas/${A}/document_acceptances/da-ficha`).set({ id: 'da-ficha', tipo: 'ficha', pacienteId: 'pat-velha', documentoId: 'rec-1' });
  const rascunhoDela = await criarRascunho(A, { nivel: 'simples' });
  recusa('cliente no arquivo não recebe documento', await enviar(A, rascunhoDela), 409, 'cliente-nao-encontrada');
  const x = await pedir('excluir-da-paciente', { pacienteId: 'pat-ana' }, `profissional@${A}`);
  ok('saem os documentos e as provas dela', x.status === 200 && !(await lerDoc(A, d2)) && !(await lerProva(A, d2)), JSON.stringify(x.corpo));
  ok('e a prova da anamnese do cadastro juntado', !(await lerProva(A, 'da-ficha')));
  ok('os das outras ficam', !!(await lerDoc(A, d6)) && !!(await lerProva(A, d6)) && !!(await lerDoc(A, deBia)));

  servidor.close();
  await limpar();
  await zulia.encerrar();
  console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} falha(s).`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpar().catch(() => {});
  process.exit(1);
});
