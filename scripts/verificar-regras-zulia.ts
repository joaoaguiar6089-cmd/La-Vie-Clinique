/**
 * Confere o isolamento entre clínicas nas regras da Zulia (`zulia/firestore.rules` e
 * `zulia/storage.rules`), entrando de verdade com cada tipo de login pelo SDK do navegador.
 *
 * O que está em jogo: na plataforma, todas as clínicas moram no mesmo banco e no mesmo bucket. Uma
 * regra frouxa aqui é uma clínica lendo as fichas das pacientes de outra. Por isso o teste não lê
 * o arquivo de regras: ele cria duas clínicas, entra com cada login e tenta.
 *
 *   1. Pelo Admin SDK: as clínicas `teste-a` e `teste-b`, cada uma com uma admin e uma
 *      profissional; um dono da plataforma; e um login sem clínica (alguém que criou conta por fora).
 *   2. Entra com cada um pelo SDK do cliente (senhas geradas aqui, que não saem da memória).
 *   3. Firestore: A não lê nem grava B; o anônimo só alcança as formas públicas; ninguém grava
 *      `clinicas/{c}` pelo navegador; o dono não lê nada pelo navegador (só pelo servidor).
 *   4. Storage: o mesmo.
 *   5. As funções da equipe (recepção, financeiro) contra a tabela que as telas usam
 *      (`src/utils/funcoes.ts`), os campos que saíram do documento comum, e o histórico, que
 *      ninguém edita nem apaga.
 *   6. Os documentos com aceite: a equipe só escreve rascunho; ninguém envia, aceita nem mexe numa
 *      prova pelo navegador; e nada disso é público.
 *   7. Apaga tudo o que criou (também no começo, se uma rodada anterior ficou pela metade).
 *
 * Onde roda:
 *   npx tsx scripts/verificar-regras-zulia.ts
 *     no zulia-plataforma, com ZULIA_CLIENT_EMAIL e ZULIA_PRIVATE_KEY. Testa as regras PUBLICADAS:
 *     publique antes com `npm run publicar-regras -- --projeto zulia`.
 *   npx -y firebase-tools@15 emulators:exec --config zulia/firebase.json --project demo-zulia \
 *     "npx tsx scripts/verificar-regras-zulia.ts --emulador"
 *     nos emuladores locais, com as regras de `zulia/` do jeito que estão no disco.
 */
import crypto from 'node:crypto';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocsFromServer,
  initializeFirestore,
  query,
  setDoc,
  serverTimestamp,
  setLogLevel,
  terminate,
  updateDoc,
  where,
  writeBatch,
  increment,
  type Firestore,
} from 'firebase/firestore';
import {
  connectStorageEmulator,
  deleteObject,
  getBytes,
  getStorage,
  listAll,
  ref,
  uploadBytes,
  type FirebaseStorage,
} from 'firebase/storage';
import { PAPEIS, podeFazer, type Papel, type Permissao } from '../src/utils/funcoes';
import { abrirZulia, EMULADORES, pediuEmulador } from './zuliaAdmin';

// Cada recusa das regras vira um aviso do SDK no console; aqui as recusas são o esperado.
setLogLevel('silent');

const emulador = pediuEmulador();
const zulia = abrirZulia({ emulador });
const { config } = zulia;

// A e B no plano completo (o isolamento); G no gratuito (os limites do plano).
const CLINICAS = ['teste-a', 'teste-b', 'teste-g'] as const;
type Clinica = (typeof CLINICAS)[number];
/** Os logins de teste usam este domínio, que não existe: nenhum e-mail sai para ninguém. */
const DOMINIO = 'regras.zulia.invalid';

let falhas = 0;
const ok = (nome: string, condicao: boolean, extra = '') => {
  console.log(`${condicao ? '  ok  ' : ' FALHA'}  ${nome}${extra ? `  — ${extra}` : ''}`);
  if (!condicao) falhas++;
};

// ==========================================
// LOGINS
// ==========================================

interface Sessao {
  nome: string;
  app: FirebaseApp;
  db: Firestore;
  storage: FirebaseStorage;
}

interface Login {
  chave: string;
  email: string;
  senha: string;
  claims: Record<string, unknown> | null;
}

const senhaGerada = () => `${crypto.randomBytes(18).toString('base64url')}Aa1!`;

const LOGINS: Login[] = [
  ...CLINICAS.flatMap((c) => [
    { chave: `admin-${c}`, email: `admin-${c}@${DOMINIO}`, senha: senhaGerada(), claims: { clinicaId: c, papel: 'admin' } },
    {
      chave: `prof-${c}`,
      email: `prof-${c}@${DOMINIO}`,
      senha: senhaGerada(),
      claims: { clinicaId: c, papel: 'profissional' },
    },
  ]),
  // As funções novas da equipe, em A, e uma que não existe (uma claim errada não pode abrir nada).
  ...(['recepcao', 'financeiro', 'gerente'] as const).map((papel) => ({
    chave: `${papel}-teste-a`,
    email: `${papel}-teste-a@${DOMINIO}`,
    senha: senhaGerada(),
    claims: { clinicaId: 'teste-a', papel },
  })),
  { chave: 'recepcao-teste-g', email: `recepcao-teste-g@${DOMINIO}`, senha: senhaGerada(), claims: { clinicaId: 'teste-g', papel: 'recepcao' } },
  { chave: 'dono', email: `dono@${DOMINIO}`, senha: senhaGerada(), claims: { donoDaPlataforma: true } },
  { chave: 'sem-clinica', email: `sem-clinica@${DOMINIO}`, senha: senhaGerada(), claims: null },
];

const abrirSessao = async (nome: string, login?: Login): Promise<Sessao> => {
  const app = initializeApp(config, `sessao-${nome}-${Date.now()}`);
  const db = initializeFirestore(app, {}, config.firestoreDatabaseId || '(default)');
  const storage = getStorage(app);
  const auth = getAuth(app);
  if (emulador) {
    const [hostF, portaF] = EMULADORES.firestore.split(':');
    const [hostS, portaS] = EMULADORES.storage.split(':');
    connectFirestoreEmulator(db, hostF, Number(portaF));
    connectStorageEmulator(storage, hostS, Number(portaS));
    connectAuthEmulator(auth, `http://${EMULADORES.auth}`, { disableWarnings: true });
  }
  if (login) await signInWithEmailAndPassword(auth, login.email, login.senha);
  return { nome, app, db, storage };
};

const fecharSessao = async (s: Sessao) => {
  await signOut(getAuth(s.app)).catch(() => {});
  await terminate(s.db).catch(() => {});
  await deleteApp(s.app).catch(() => {});
};

// ==========================================
// PREPARO E LIMPEZA (Admin SDK)
// ==========================================

const limpar = async () => {
  for (const c of CLINICAS) {
    await zulia.db.recursiveDelete(zulia.db.doc(`clinicas/${c}`));
    await zulia.bucket.deleteFiles({ prefix: `clinicas/${c}/` }).catch(() => {});
  }
  for (const l of LOGINS) {
    const existente = await zulia.auth.getUserByEmail(l.email).catch(() => null);
    if (existente) await zulia.auth.deleteUser(existente.uid);
  }
};

/** O que é dado de saúde e o que é custo — o que a recepção não alcança. */
const DE_SAUDE = ['evaluation_records', 'followup_records', 'followup_templates', 'patient_photos'] as const;
const DE_CUSTO = [
  'stock_costs',
  'attendance_costs',
  'attendance_materials',
  'quote_costs',
  'stock_lots',
  'stock_types',
  'purchase_orders',
] as const;

const IMAGEM = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const preparar = async () => {
  for (const l of LOGINS) {
    const usuario = await zulia.auth.createUser({ email: l.email, password: l.senha, emailVerified: true });
    if (l.claims) await zulia.auth.setCustomUserClaims(usuario.uid, l.claims);
  }
  const agora = new Date().toISOString();
  for (const c of CLINICAS) {
    const base = `clinicas/${c}`;
    const lote = zulia.db.batch();
    lote.set(zulia.db.doc(base), {
      nome: `Clínica ${c}`,
      plano: c === 'teste-g' ? 'gratuito' : 'completo',
      situacao: 'ativa',
      criadaEm: agora,
      uso: { clientes: 1, procedimentos: 0 },
      // A e B com a base preparada (custos e fotos à parte); G ainda como antes.
      ...(c === 'teste-g' ? {} : { versaoDaBase: 2 }),
    });
    lote.set(zulia.db.doc(`${base}/patients/p1`), { nome: `Paciente de ${c}`, cpf: '00000000000' });
    lote.set(zulia.db.doc(`${base}/anamnesis_records/r1`), { pacienteId: 'p1', respostasGerais: {} });
    lote.set(zulia.db.doc(`${base}/clinic_settings/main_profile`), { name: `Clínica ${c}`, professionals: [] });
    lote.set(zulia.db.doc(`${base}/clinic_settings/public_profile`), { name: `Clínica ${c}` });
    lote.set(zulia.db.doc(`${base}/clinic_settings/laser_body_map`), { mapas: [] });
    lote.set(zulia.db.doc(`${base}/anamnesis_general_questions/g1`), { texto: 'Pergunta geral' });
    lote.set(zulia.db.doc(`${base}/anamnesis_templates/t1`), { procedimentoNome: 'Procedimento' });
    lote.set(zulia.db.doc(`${base}/evaluation_templates/e1`), { nome: 'Avaliação' });
    lote.set(zulia.db.doc(`${base}/quotes/q1`), { numero: 1, itens: [] });
    lote.set(zulia.db.doc(`${base}/receipts/rc1`), { numero: 1, cpf: '00000000000' });
    lote.set(zulia.db.doc(`${base}/appointment_links/l1`), {
      situacao: 'ativo',
      data: '2030-01-10',
      hora: '10:00',
      respostaPendente: false,
    });
    for (const colecao of DE_SAUDE) lote.set(zulia.db.doc(`${base}/${colecao}/s1`), { pacienteId: 'p1' });
    for (const colecao of DE_CUSTO) lote.set(zulia.db.doc(`${base}/${colecao}/c1`), { custoUnitario: 10 });
    lote.set(zulia.db.doc(`${base}/stock_products/pd1`), { nome: 'Produto', unidade: 'ml', valorCliente: 20 });
    lote.set(zulia.db.doc(`${base}/clinic_settings/google_agenda`), { contas: {} });
    lote.set(zulia.db.doc(`${base}/attendances/at-simples`), { pacienteId: 'p1', status: 'agendado' });
    lote.set(zulia.db.doc(`${base}/attendances/at-relatorio`), { pacienteId: 'p1', acompanhamentoPreenchidoEm: agora });
    lote.set(zulia.db.doc(`${base}/attendances/at-materiais`), { pacienteId: 'p1', materiaisRegistradosEm: agora });
    lote.set(zulia.db.doc(`${base}/audit_log/h1`), { em: new Date(), porUid: 'x', porNome: 'X', area: 'agenda', acao: 'criou', alvoId: 'a', resumo: 'r' });
    await lote.commit();
    await zulia.bucket.file(`${base}/acompanhamentos/foto.png`).save(IMAGEM, { contentType: 'image/png' });
    await zulia.bucket.file(`${base}/clinica/logo.png`).save(IMAGEM, { contentType: 'image/png' });
  }
  // Um documento na raiz, no formato antigo: nada na Zulia pode alcançá-lo pelo navegador.
  await zulia.db.doc('patients/raiz-teste').set({ nome: 'Raiz' });
};

// ==========================================
// CONFERÊNCIAS
// ==========================================

const negado = (erro: unknown): boolean => {
  const codigo = String((erro as { code?: string })?.code || '');
  return codigo === 'permission-denied' || codigo === 'storage/unauthorized' || codigo === 'storage/unauthenticated';
};

/** Tenta `acao` e confere se as regras deixaram (`permitido`) ou barraram. */
const espera = async (nome: string, permitido: boolean, acao: () => Promise<unknown>) => {
  try {
    await acao();
    ok(nome, permitido, permitido ? '' : 'deveria ter sido barrado');
  } catch (erro) {
    if (negado(erro)) {
      ok(nome, !permitido, permitido ? `barrado: ${(erro as Error).message}` : '');
    } else {
      ok(nome, false, `erro inesperado: ${(erro as { code?: string }).code || ''} ${(erro as Error).message}`);
    }
  }
};

const ler = (s: Sessao, caminho: string) => () => getDocFromServer(doc(s.db, caminho));
const listar = (s: Sessao, caminho: string) => () => getDocsFromServer(collection(s.db, caminho));
const gravar = (s: Sessao, caminho: string, dados: Record<string, unknown> = { teste: true }) => () =>
  setDoc(doc(s.db, caminho), dados, { merge: true });
const apagar = (s: Sessao, caminho: string) => () => deleteDoc(doc(s.db, caminho));
const enviar = (s: Sessao, caminho: string, tipo = 'image/png') => () =>
  uploadBytes(ref(s.storage, caminho), new Uint8Array(IMAGEM), { contentType: tipo });
const baixar = (s: Sessao, caminho: string) => () => getBytes(ref(s.storage, caminho));
const apagarArquivo = (s: Sessao, caminho: string) => () => deleteObject(ref(s.storage, caminho));
const listarPasta = (s: Sessao, caminho: string) => () => listAll(ref(s.storage, caminho));

async function conferirFirestore(sessoes: Record<string, Sessao>) {
  const adminA = sessoes['admin-teste-a'];
  const profA = sessoes['prof-teste-a'];
  const adminB = sessoes['admin-teste-b'];
  const { dono, anonimo } = sessoes;
  const semClinica = sessoes['sem-clinica'];

  console.log('\nFirestore — a própria clínica');
  for (const s of [adminA, profA]) {
    await espera(`${s.nome} lê paciente de A`, true, ler(s, 'clinicas/teste-a/patients/p1'));
    await espera(`${s.nome} lista pacientes de A`, true, listar(s, 'clinicas/teste-a/patients'));
    await espera(`${s.nome} grava paciente em A`, true, gravar(s, `clinicas/teste-a/patients/novo-${s.nome}`));
    await espera(`${s.nome} apaga paciente em A`, true, apagar(s, `clinicas/teste-a/patients/novo-${s.nome}`));
    await espera(`${s.nome} lê o perfil completo de A`, true, ler(s, 'clinicas/teste-a/clinic_settings/main_profile'));
    await espera(`${s.nome} lista orçamentos de A`, true, listar(s, 'clinicas/teste-a/quotes'));
    await espera(`${s.nome} lê recibo de A`, true, ler(s, 'clinicas/teste-a/receipts/rc1'));
    await espera(`${s.nome} lê o documento da clínica A`, true, ler(s, 'clinicas/teste-a'));
    await espera(`${s.nome} NÃO grava o documento da clínica A`, false, gravar(s, 'clinicas/teste-a', { plano: 'completo' }));
  }
  await espera('profissional de A NÃO cria uma clínica nova', false, gravar(profA, 'clinicas/teste-c', { nome: 'X' }));

  console.log('\nFirestore — a outra clínica');
  for (const [s, outra] of [
    [adminA, 'teste-b'],
    [profA, 'teste-b'],
    [adminB, 'teste-a'],
  ] as const) {
    await espera(`${s.nome} NÃO lê paciente de ${outra}`, false, ler(s, `clinicas/${outra}/patients/p1`));
    await espera(`${s.nome} NÃO lista pacientes de ${outra}`, false, listar(s, `clinicas/${outra}/patients`));
    await espera(`${s.nome} NÃO grava paciente em ${outra}`, false, gravar(s, `clinicas/${outra}/patients/intruso`));
    await espera(`${s.nome} NÃO lê ficha de ${outra}`, false, ler(s, `clinicas/${outra}/anamnesis_records/r1`));
    await espera(`${s.nome} NÃO lê o perfil completo de ${outra}`, false, ler(s, `clinicas/${outra}/clinic_settings/main_profile`));
    await espera(`${s.nome} NÃO lista orçamentos de ${outra}`, false, listar(s, `clinicas/${outra}/quotes`));
    await espera(`${s.nome} NÃO lê o documento da clínica ${outra}`, false, ler(s, `clinicas/${outra}`));
    await espera(`${s.nome} NÃO grava o perfil público de ${outra}`, false, gravar(s, `clinicas/${outra}/clinic_settings/public_profile`));
  }

  console.log('\nFirestore — sem login (a paciente pelo link)');
  await espera('anônimo lê o perfil público', true, ler(anonimo, 'clinicas/teste-a/clinic_settings/public_profile'));
  await espera('anônimo lê o mapa do laser', true, ler(anonimo, 'clinicas/teste-a/clinic_settings/laser_body_map'));
  await espera('anônimo lista as perguntas gerais da anamnese', true, listar(anonimo, 'clinicas/teste-a/anamnesis_general_questions'));
  await espera('anônimo lê a ficha-modelo', true, ler(anonimo, 'clinicas/teste-a/anamnesis_templates/t1'));
  await espera('anônimo lê o orçamento pelo id', true, ler(anonimo, 'clinicas/teste-a/quotes/q1'));
  await espera('anônimo lê o link do agendamento pelo id', true, ler(anonimo, 'clinicas/teste-a/appointment_links/l1'));
  await espera('anônimo responde ao agendamento', true, () =>
    updateDoc(doc(anonimo.db, 'clinicas/teste-a/appointment_links/l1'), {
      resposta: { tipo: 'confirmar' },
      respostaPendente: true,
      respondidoEm: new Date().toISOString(),
    })
  );
  await espera('anônimo NÃO muda o horário do agendamento', false, () =>
    updateDoc(doc(anonimo.db, 'clinicas/teste-a/appointment_links/l1'), {
      hora: '23:00',
      respostaPendente: true,
      respondidoEm: new Date().toISOString(),
    })
  );
  await espera('anônimo NÃO lista orçamentos', false, listar(anonimo, 'clinicas/teste-a/quotes'));
  await espera('anônimo NÃO lista links de agendamento', false, listar(anonimo, 'clinicas/teste-a/appointment_links'));
  await espera('anônimo NÃO lê paciente', false, ler(anonimo, 'clinicas/teste-a/patients/p1'));
  await espera('anônimo NÃO lê ficha preenchida', false, ler(anonimo, 'clinicas/teste-a/anamnesis_records/r1'));
  await espera('anônimo NÃO lê ficha de avaliação', false, ler(anonimo, 'clinicas/teste-a/evaluation_templates/e1'));
  await espera('anônimo NÃO lê o perfil completo', false, ler(anonimo, 'clinicas/teste-a/clinic_settings/main_profile'));
  await espera('anônimo NÃO lê o documento da clínica', false, ler(anonimo, 'clinicas/teste-a'));
  await espera('anônimo NÃO grava o perfil público', false, gravar(anonimo, 'clinicas/teste-a/clinic_settings/public_profile'));
  await espera('anônimo NÃO grava ficha-modelo', false, gravar(anonimo, 'clinicas/teste-a/anamnesis_templates/t1'));
  await espera('anônimo NÃO cria orçamento', false, gravar(anonimo, 'clinicas/teste-a/quotes/q-novo'));

  console.log('\nFirestore — login sem clínica');
  await espera('sem clínica NÃO lê paciente de A', false, ler(semClinica, 'clinicas/teste-a/patients/p1'));
  await espera('sem clínica NÃO lê o documento da clínica A', false, ler(semClinica, 'clinicas/teste-a'));
  await espera('sem clínica NÃO grava paciente em A', false, gravar(semClinica, 'clinicas/teste-a/patients/intruso'));
  await espera('sem clínica lê o perfil público (como qualquer um)', true, ler(semClinica, 'clinicas/teste-a/clinic_settings/public_profile'));

  console.log('\nFirestore — dono da plataforma');
  // O dono vê as clínicas só pelo servidor, com o segundo fator (server/dono.ts): nada pelo navegador.
  await espera('dono NÃO lê o documento da clínica pelo navegador', false, ler(dono, 'clinicas/teste-a'));
  await espera('dono NÃO lista as clínicas pelo navegador', false, listar(dono, 'clinicas'));
  await espera('dono NÃO grava o documento da clínica', false, gravar(dono, 'clinicas/teste-a', { plano: 'completo' }));
  await espera('dono NÃO lê paciente de A', false, ler(dono, 'clinicas/teste-a/patients/p1'));
  await espera('dono NÃO lista pacientes de A', false, listar(dono, 'clinicas/teste-a/patients'));
  await espera('dono NÃO lê o perfil completo de A', false, ler(dono, 'clinicas/teste-a/clinic_settings/main_profile'));
  await espera('dono NÃO lê recibo de A', false, ler(dono, 'clinicas/teste-a/receipts/rc1'));

  console.log('\nFirestore — fora de clinicas/');
  await espera('admin de A NÃO lê a raiz (formato antigo)', false, ler(adminA, 'patients/raiz-teste'));
  await espera('admin de A NÃO grava na raiz', false, gravar(adminA, 'patients/raiz-intruso'));
  await espera('dono NÃO lê a raiz', false, ler(dono, 'patients/raiz-teste'));
  await espera('admin de A NÃO lê coleção sem regra dentro da clínica', false, ler(adminA, 'clinicas/teste-a/colecao_sem_regra/x'));
}

/**
 * A simulação de custo do Financeiro: cada uma é de quem a criou. A profissional lê, edita e apaga
 * só as dela, e lista só com o filtro pelo próprio login; a admin lê, edita e apaga todas.
 */
async function conferirSimulacoes(sessoes: Record<string, Sessao>) {
  const adminA = sessoes['admin-teste-a'];
  const profA = sessoes['prof-teste-a'];
  const adminB = sessoes['admin-teste-b'];
  const uidDe = (s: Sessao) => getAuth(s.app).currentUser?.uid || '';
  const base = 'clinicas/teste-a/cost_simulations';
  const simulacao = (dona: Sessao) => ({ criadoPorUid: uidDe(dona), criadoPorNome: dona.nome, procedimentos: [] });
  const criar = (s: Sessao, id: string, dados: Record<string, unknown>) => () => setDoc(doc(s.db, `${base}/${id}`), dados);
  const listarAsDe = (s: Sessao, uid: string) => () =>
    getDocsFromServer(query(collection(s.db, base), where('criadoPorUid', '==', uid)));

  console.log('\nFirestore — estoque com lotes');
  for (const colecao of ['stock_lots', 'stock_types', 'purchase_orders']) {
    await espera(`profissional de A grava em ${colecao}`, true, gravar(profA, `clinicas/teste-a/${colecao}/x1`, { teste: true }));
    await espera(`profissional de A lê ${colecao}`, true, listar(profA, `clinicas/teste-a/${colecao}`));
    await espera(`admin de B NÃO lê ${colecao} de A`, false, listar(adminB, `clinicas/teste-a/${colecao}`));
    await espera(`admin de B NÃO grava em ${colecao} de A`, false, gravar(adminB, `clinicas/teste-a/${colecao}/x2`));
  }

  console.log('\nFirestore — simulação de custo');
  await espera('profissional de A cria simulação no próprio nome', true, criar(profA, 'da-prof', simulacao(profA)));
  await espera('admin de A cria simulação no próprio nome', true, criar(adminA, 'da-admin', simulacao(adminA)));
  await espera('profissional de A NÃO cria simulação no nome de outra', false, criar(profA, 'falsa', simulacao(adminA)));
  await espera('profissional de A lê a dela', true, ler(profA, `${base}/da-prof`));
  await espera('profissional de A NÃO lê a da admin', false, ler(profA, `${base}/da-admin`));
  await espera('profissional de A lista as dela, filtrando pelo login', true, listarAsDe(profA, uidDe(profA)));
  await espera('profissional de A NÃO lista as da admin', false, listarAsDe(profA, uidDe(adminA)));
  await espera('profissional de A NÃO lista todas', false, listar(profA, base));
  await espera('admin de A lê a da profissional', true, ler(adminA, `${base}/da-prof`));
  await espera('admin de A lista todas', true, listar(adminA, base));
  await espera('profissional de A edita a dela', true, gravar(profA, `${base}/da-prof`, { procedimentos: [{ titulo: 'X' }] }));
  await espera('profissional de A NÃO edita a da admin', false, gravar(profA, `${base}/da-admin`, { procedimentos: [] }));
  await espera('admin de A edita a da profissional', true, gravar(adminA, `${base}/da-prof`, { procedimentos: [] }));
  await espera('admin de A NÃO troca a dona', false, gravar(adminA, `${base}/da-prof`, { criadoPorUid: uidDe(adminA) }));
  await espera('profissional de A NÃO toma a da admin', false, gravar(profA, `${base}/da-admin`, { criadoPorUid: uidDe(profA) }));
  await espera('admin de B NÃO lê simulação de A', false, ler(adminB, `${base}/da-prof`));
  await espera('admin de B NÃO lista simulações de A', false, listar(adminB, base));
  await espera('profissional de A NÃO apaga a da admin', false, apagar(profA, `${base}/da-admin`));
  await espera('admin de A apaga a da profissional', true, apagar(adminA, `${base}/da-prof`));
  await espera('profissional de A apaga a dela', true, async () => {
    await criar(profA, 'outra-da-prof', simulacao(profA))();
    await apagar(profA, `${base}/outra-da-prof`)();
  });
}

/**
 * Cada função da equipe alcança o que `src/utils/funcoes.ts` diz às telas, nem mais nem menos: a
 * tabela de lá é conferida contra as regras, permissão por permissão.
 */
async function conferirFuncoes(sessoes: Record<string, Sessao>) {
  const base = 'clinicas/teste-a';
  const daFuncao: Record<Papel, Sessao> = {
    admin: sessoes['admin-teste-a'],
    profissional: sessoes['prof-teste-a'],
    recepcao: sessoes['recepcao-teste-a'],
    financeiro: sessoes['financeiro-teste-a'],
  };
  for (const papel of PAPEIS) {
    const s = daFuncao[papel];
    const pode = (p: Permissao) => podeFazer(papel, p);
    const nome = (texto: string, permitido: boolean) => `${s.nome} ${permitido ? '' : 'NÃO '}${texto}`;
    const confere = (texto: string, permissao: Permissao, acao: () => Promise<unknown>) =>
      espera(nome(texto, pode(permissao)), pode(permissao), acao);
    console.log(`\nFunções — ${papel}`);

    // Toda a equipe vê.
    for (const caminho of ['patients', 'attendances', 'session_plans', 'procedures', 'stock_products', 'quotes', 'receipts'])
      await espera(`${s.nome} lê ${caminho}`, true, listar(s, `${base}/${caminho}`));

    await confere('marca um horário', 'agenda', gravar(s, `${base}/attendances/novo-${papel}`, { status: 'agendado' }));
    await confere('edita o cadastro', 'agenda', gravar(s, `${base}/patients/p1`, { contato: papel }));
    await confere('grava plano de sessões', 'agenda', gravar(s, `${base}/session_plans/${papel}`));
    await confere('cria o link do agendamento', 'agenda', gravar(s, `${base}/appointment_links/${papel}`, { situacao: 'ativo' }));
    await confere('lê a ligação com o Google Agenda', 'agenda', ler(s, `${base}/clinic_settings/google_agenda`));

    await confere('lê a ficha de anamnese', 'saude', ler(s, `${base}/anamnesis_records/r1`));
    await confere('lista as fichas de anamnese', 'saude', listar(s, `${base}/anamnesis_records`));
    for (const colecao of DE_SAUDE) {
      await confere(`lê ${colecao}`, 'saude', listar(s, `${base}/${colecao}`));
      await confere(`grava ${colecao}`, 'saude', gravar(s, `${base}/${colecao}/novo-${papel}`));
    }
    await confere('arquiva um cadastro', 'saude', gravar(s, `${base}/patients/p1`, { arquivadoEm: papel }));
    await confere('junta um cadastro', 'saude', gravar(s, `${base}/patients/p1`, { juntadoA: papel }));
    await confere('exclui um cadastro', 'saude', apagar(s, `${base}/patients/nenhum`));
    await confere('baixa a foto do acompanhamento', 'saude', baixar(s, `${base}/acompanhamentos/foto.png`));
    await confere('envia foto do acompanhamento', 'saude', enviar(s, `${base}/acompanhamentos/de-${papel}.png`));

    await confere('grava orçamento', 'vendas', gravar(s, `${base}/quotes/de-${papel}`, { numero: 2 }));
    await confere('emite recibo', 'vendas', gravar(s, `${base}/receipts/de-${papel}`, { numero: 2 }));
    await confere('usa a numeração', 'vendas', gravar(s, `${base}/counters/orcamentos`, { ultimo: 1 }));
    await confere('anexa comprovante', 'vendas', enviar(s, `${base}/orcamentos/q1/comprovantes/${papel}.png`));

    for (const colecao of DE_CUSTO) {
      await confere(`lê ${colecao}`, 'custos', listar(s, `${base}/${colecao}`));
      await confere(`grava ${colecao}`, 'custos', gravar(s, `${base}/${colecao}/novo-${papel}`));
    }
    await confere('edita produto do estoque', 'custos', gravar(s, `${base}/stock_products/pd1`, { nome: papel }));
    await confere('muda o consumo padrão', 'custos', gravar(s, `${base}/procedure_consumption/${papel}`));
    // Quem mexe na agenda grava o atendimento inteiro; o financeiro, só as marcas dos materiais.
    await espera(`${s.nome} grava a marca dos materiais`, true, gravar(s, `${base}/attendances/at-materiais`, { materiaisSemValor: PAPEIS.indexOf(papel) + 1 }));
    await confere('anexa pedido de compra', 'custos', enviar(s, `${base}/pedidos/ped-${papel}/p.png`));

    await confere('edita o catálogo', 'catalogo', gravar(s, `${base}/procedures/de-${papel}`, { titulo: 'X' }));
    await confere('edita a ficha-modelo', 'catalogo', gravar(s, `${base}/anamnesis_templates/t1`, { procedimentoNome: papel }));
    await confere('edita o mapa do laser', 'catalogo', gravar(s, `${base}/clinic_settings/laser_body_map`, { por: papel }));

    await confere('muda os Ajustes', 'administrar', gravar(s, `${base}/clinic_settings/main_profile`, { tagline: papel }));
    await confere('muda o perfil público', 'administrar', gravar(s, `${base}/clinic_settings/public_profile`, { tagline: papel }));
    await confere('lê o histórico', 'administrar', listar(s, `${base}/audit_log`));
  }

  const { recepcao, financeiro } = daFuncao;
  console.log('\nFunções — os casos de fronteira');
  await espera('recepção de A apaga um horário sem relatório nem materiais', true, apagar(recepcao, `${base}/attendances/at-simples`));
  await espera('recepção de A NÃO apaga atendimento com relatório', false, apagar(recepcao, `${base}/attendances/at-relatorio`));
  await espera('recepção de A NÃO apaga atendimento com materiais', false, apagar(recepcao, `${base}/attendances/at-materiais`));
  await espera('financeiro de A NÃO remarca, nem junto com os materiais', false, gravar(financeiro, `${base}/attendances/at-materiais`, { materiaisSemValor: 9, hora: '10:00' }));
  await espera('recepção de A NÃO lê o histórico pelo id', false, ler(recepcao, `${base}/audit_log/h1`));
  await espera('recepção de A NÃO lista simulações, nem as próprias', false, () =>
    getDocsFromServer(query(collection(recepcao.db, `${base}/cost_simulations`), where('criadoPorUid', '==', getAuth(recepcao.app).currentUser?.uid)))
  );

  const estranho = sessoes['gerente-teste-a'];
  for (const caminho of ['patients', 'attendances', 'quotes', 'stock_costs', 'anamnesis_records', 'audit_log'])
    await espera(`função que não existe NÃO lê ${caminho}`, false, listar(estranho, `${base}/${caminho}`));
  await espera('função que não existe NÃO grava cadastro', false, gravar(estranho, `${base}/patients/intruso`));
  await espera('função que não existe NÃO lê o documento da clínica', false, ler(estranho, base));
}

/** Com a base preparada, o custo e as fotos não voltam para o documento que toda a equipe lê. */
async function conferirCamposAntigos(sessoes: Record<string, Sessao>) {
  const adminA = sessoes['admin-teste-a'];
  const adminG = sessoes['admin-teste-g'];
  const casos: [string, string, Record<string, unknown>][] = [
    ['o custo no produto', 'stock_products/antigo', { nome: 'X', custoUnitario: 5 }],
    ['o custo na caixa do produto', 'stock_products/antigo-caixa', { nome: 'X', caixa: { unidades: 10, custo: 50 } }],
    ['o custo no atendimento', 'attendances/antigo', { status: 'realizado', custoMateriais: 5 }],
    ['as fotos no cadastro', 'patients/p1', { angulosAntesDepois: [{ id: 'a' }] }],
  ];
  console.log('\nBase preparada — o custo e as fotos não voltam ao documento que todas leem');
  for (const [nome, caminho, dados] of casos) {
    await espera(`base preparada: admin de A NÃO grava ${nome}`, false, gravar(adminA, `clinicas/teste-a/${caminho}`, dados));
    await espera(`base antiga: a admin de G ainda grava ${nome}`, true, gravar(adminG, `clinicas/teste-g/${caminho}`, dados));
  }
  await espera('base preparada: a caixa sem custo passa', true, gravar(adminA, 'clinicas/teste-a/stock_products/caixa', { caixa: { unidades: 10 } }));
  await espera('ninguém da equipe liga a versão da base', false, gravar(adminG, 'clinicas/teste-g', { versaoDaBase: 2 }));
}

async function conferirHistorico(sessoes: Record<string, Sessao>) {
  const adminA = sessoes['admin-teste-a'];
  const recepcao = sessoes['recepcao-teste-a'];
  const adminB = sessoes['admin-teste-b'];
  const { anonimo } = sessoes;
  const base = 'clinicas/teste-a/audit_log';
  const uidDe = (s: Sessao) => getAuth(s.app).currentUser?.uid || '';
  const registro = (s: Sessao, mais: Record<string, unknown> = {}) => ({
    em: serverTimestamp(),
    porUid: uidDe(s),
    porNome: s.nome,
    area: 'agenda',
    acao: 'criou',
    alvoId: 'a1',
    resumo: 'Agendou Limpeza de pele',
    ...mais,
  });
  const criar = (s: Sessao, id: string, dados: Record<string, unknown>) => () => setDoc(doc(s.db, `${base}/${id}`), dados);

  console.log('\nHistórico de alterações');
  for (const chave of ['admin-teste-a', 'prof-teste-a', 'recepcao-teste-a', 'financeiro-teste-a'])
    await espera(`${sessoes[chave].nome} registra o que fez`, true, criar(sessoes[chave], `de-${chave}`, registro(sessoes[chave])));
  await espera('NÃO registra no nome de outra pessoa', false, criar(recepcao, 'falso', registro(recepcao, { porUid: uidDe(adminA) })));
  await espera('NÃO registra com data escolhida', false, criar(recepcao, 'antigo', registro(recepcao, { em: new Date('2020-01-01') })));
  await espera('NÃO registra na área da equipe, que é do servidor', false, criar(recepcao, 'equipe', registro(recepcao, { area: 'equipe' })));
  await espera('NÃO registra campo desconhecido', false, criar(recepcao, 'a-mais', registro(recepcao, { cpf: '000' })));
  await espera('NÃO registra texto sem fim', false, criar(recepcao, 'longo', registro(recepcao, { resumo: 'x'.repeat(501) })));
  await espera('admin de A lê o histórico', true, listar(adminA, base));
  await espera('admin de A NÃO edita um registro', false, gravar(adminA, `${base}/h1`, { resumo: 'outro' }));
  await espera('admin de A NÃO apaga um registro', false, apagar(adminA, `${base}/h1`));
  await espera('admin de A NÃO apaga nem o próprio', false, apagar(adminA, `${base}/de-admin-teste-a`));
  await espera('admin de B NÃO lê o histórico de A', false, listar(adminB, base));
  await espera('admin de B NÃO registra em A', false, criar(adminB, 'de-b', registro(adminB)));
  await espera('anônimo NÃO registra', false, criar(anonimo, 'anonimo', registro(anonimo)));
}

/**
 * Cria (delta 1) ou exclui de vez (delta -1) um cadastro contado, com o contador da clínica no mesmo
 * lote — como o painel faz (`gravarCadastroContado` em src/services/databaseService.ts).
 */
const contado =
  (s: Sessao, c: string, colecao: 'patients' | 'procedures', id: string, delta: 1 | -1 = 1, extra: Record<string, unknown> = {}) =>
  () => {
    const [contador, ultimo] = colecao === 'patients' ? ['clientes', 'ultimoCliente'] : ['procedimentos', 'ultimoProcedimento'];
    const lote = writeBatch(s.db);
    const ref = doc(s.db, `clinicas/${c}/${colecao}/${id}`);
    if (delta > 0) lote.set(ref, { nome: id });
    else lote.delete(ref);
    lote.update(doc(s.db, `clinicas/${c}`), { [`uso.${contador}`]: increment(delta), [`uso.${ultimo}`]: id, ...extra });
    return lote.commit();
  };

const mexerNoContador = (s: Sessao, c: string, dados: Record<string, unknown>) => () => updateDoc(doc(s.db, `clinicas/${c}`), dados);

async function conferirLimites(sessoes: Record<string, Sessao>) {
  const adminG = sessoes['admin-teste-g'];
  const profG = sessoes['prof-teste-g'];
  const adminA = sessoes['admin-teste-a'];

  console.log('\nPlano gratuito — clientes (G começa com 1)');
  await espera('gratuito: cliente nova SEM o contador é recusada', false, gravar(adminG, 'clinicas/teste-g/patients/sem-contador'));
  await espera('gratuito: cliente nova com o contador (2)', true, contado(adminG, 'teste-g', 'patients', 'c2'));
  await espera('gratuito: a profissional também cadastra, contando (3)', true, contado(profG, 'teste-g', 'patients', 'c3'));
  await espera('gratuito: a recepção também, contando (4)', true, contado(sessoes['recepcao-teste-g'], 'teste-g', 'patients', 'c4'));
  await espera('gratuito: 5', true, contado(adminG, 'teste-g', 'patients', 'c5'));
  await espera('gratuito: a 6ª cliente é recusada', false, contado(adminG, 'teste-g', 'patients', 'c6'));
  await espera('gratuito: editar uma cliente que existe continua livre', true, gravar(adminG, 'clinicas/teste-g/patients/c2', { nome: 'Outro nome' }));
  await espera('contador NÃO sobe sem cadastro novo', false, mexerNoContador(adminG, 'teste-g', { 'uso.clientes': increment(1), 'uso.ultimoCliente': 'p1' }));
  await espera('contador NÃO desce sem excluir', false, mexerNoContador(adminG, 'teste-g', { 'uso.clientes': increment(-1), 'uso.ultimoCliente': 'c2' }));
  await espera('contador NÃO vai a zero direto', false, mexerNoContador(adminG, 'teste-g', { 'uso.clientes': 0 }));
  await espera('excluir de vez, com o contador, libera a vaga', true, contado(adminG, 'teste-g', 'patients', 'c5', -1));
  await espera('NÃO muda o plano junto com o contador', false, contado(adminG, 'teste-g', 'patients', 'c6', 1, { plano: 'completo' }));
  await espera('com a vaga liberada, cabe mais uma', true, contado(adminG, 'teste-g', 'patients', 'c6'));
  const usoG = (await zulia.db.doc('clinicas/teste-g').get()).data()?.uso;
  const clientesG = (await zulia.db.collection('clinicas/teste-g/patients').count().get()).data().count;
  ok('o contador bate com as clientes que existem', usoG?.clientes === clientesG && clientesG === 5, `${usoG?.clientes} × ${clientesG}`);

  console.log('\nPlano gratuito — procedimentos');
  await espera('gratuito: procedimento SEM o contador é recusado', false, gravar(adminG, 'clinicas/teste-g/procedures/sem-contador'));
  await espera('gratuito: 1º procedimento', true, contado(adminG, 'teste-g', 'procedures', 'pr1'));
  await espera('gratuito: 2º procedimento', true, contado(adminG, 'teste-g', 'procedures', 'pr2'));
  await espera('gratuito: o 3º procedimento é recusado', false, contado(adminG, 'teste-g', 'procedures', 'pr3'));
  await espera('editar um procedimento que existe continua livre', true, gravar(adminG, 'clinicas/teste-g/procedures/pr1', { titulo: 'X' }));

  console.log('\nContadores — outras clínicas e o completo');
  await espera('admin de A NÃO mexe no contador de G', false, mexerNoContador(adminA, 'teste-g', { 'uso.clientes': increment(-1), 'uso.ultimoCliente': 'c2' }));
  await espera('admin de A NÃO cria cliente em G, nem contando', false, contado(adminA, 'teste-g', 'patients', 'intrusa'));
  await espera('completo: cliente nova com o contador também passa', true, contado(adminA, 'teste-a', 'patients', 'ca1'));
  await espera('completo: e sem o contador (não trava quem paga)', true, gravar(adminA, 'clinicas/teste-a/patients/ca2'));
}

async function conferirStorage(sessoes: Record<string, Sessao>) {
  const adminA = sessoes['admin-teste-a'];
  const profA = sessoes['prof-teste-a'];
  const adminB = sessoes['admin-teste-b'];
  const { dono, anonimo } = sessoes;
  const semClinica = sessoes['sem-clinica'];

  console.log('\nStorage — a própria clínica');
  await espera('admin de A envia foto do acompanhamento', true, enviar(adminA, 'clinicas/teste-a/acompanhamentos/nova.png'));
  await espera('profissional de A baixa a foto do acompanhamento', true, baixar(profA, 'clinicas/teste-a/acompanhamentos/foto.png'));
  await espera('profissional de A envia comprovante em PDF', true, enviar(profA, 'clinicas/teste-a/orcamentos/q1/comprovantes/c.pdf', 'application/pdf'));
  await espera('profissional de A anexa o PDF de um pedido de compra', true, enviar(profA, 'clinicas/teste-a/pedidos/ped1/pedido.pdf', 'application/pdf'));
  await espera('admin de A baixa o anexo do pedido', true, baixar(adminA, 'clinicas/teste-a/pedidos/ped1/pedido.pdf'));
  await espera('admin de B NÃO baixa o anexo do pedido de A', false, baixar(adminB, 'clinicas/teste-a/pedidos/ped1/pedido.pdf'));
  await espera('anônimo NÃO anexa pedido', false, enviar(anonimo, 'clinicas/teste-a/pedidos/ped2/pedido.pdf', 'application/pdf'));
  await espera('admin de A NÃO envia PDF como foto do catálogo', false, enviar(adminA, 'clinicas/teste-a/procedimentos/p1/x.pdf', 'application/pdf'));
  await espera('profissional de A apaga a foto que a admin enviou', true, apagarArquivo(profA, 'clinicas/teste-a/acompanhamentos/nova.png'));
  await espera('admin de A NÃO lista a pasta de acompanhamentos', false, listarPasta(adminA, 'clinicas/teste-a/acompanhamentos'));

  console.log('\nStorage — a outra clínica');
  await espera('admin de B NÃO baixa a foto do acompanhamento de A', false, baixar(adminB, 'clinicas/teste-a/acompanhamentos/foto.png'));
  await espera('admin de B NÃO envia para A', false, enviar(adminB, 'clinicas/teste-a/clinica/intruso.png'));
  await espera('admin de B NÃO apaga a logo de A', false, apagarArquivo(adminB, 'clinicas/teste-a/clinica/logo.png'));
  await espera('profissional de A NÃO baixa a foto do acompanhamento de B', false, baixar(profA, 'clinicas/teste-b/acompanhamentos/foto.png'));

  console.log('\nStorage — sem login (a paciente pelo link)');
  await espera('anônimo envia a foto dele na ficha', true, enviar(anonimo, 'clinicas/teste-a/anamnese/fotos-pacientes/paciente.png'));
  await espera('anônimo NÃO envia arquivo que não é imagem', false, enviar(anonimo, 'clinicas/teste-a/anamnese/fotos-pacientes/x.pdf', 'application/pdf'));
  await espera('anônimo NÃO troca uma foto já enviada', false, enviar(anonimo, 'clinicas/teste-a/anamnese/fotos-pacientes/paciente.png'));
  await espera('anônimo NÃO apaga a foto enviada', false, apagarArquivo(anonimo, 'clinicas/teste-a/anamnese/fotos-pacientes/paciente.png'));
  await espera('anônimo baixa a logo da clínica', true, baixar(anonimo, 'clinicas/teste-a/clinica/logo.png'));
  await espera('anônimo NÃO baixa a foto do acompanhamento', false, baixar(anonimo, 'clinicas/teste-a/acompanhamentos/foto.png'));
  await espera('anônimo NÃO envia para a pasta da clínica', false, enviar(anonimo, 'clinicas/teste-a/clinica/intruso.png'));
  await espera('anônimo NÃO envia na raiz (formato antigo)', false, enviar(anonimo, 'anamnese/fotos-pacientes/raiz.png'));

  console.log('\nStorage — login sem clínica e dono');
  await espera('sem clínica NÃO baixa a foto do acompanhamento de A', false, baixar(semClinica, 'clinicas/teste-a/acompanhamentos/foto.png'));
  await espera('sem clínica NÃO envia para A', false, enviar(semClinica, 'clinicas/teste-a/acompanhamentos/intruso.png'));
  await espera('dono NÃO baixa a foto do acompanhamento de A', false, baixar(dono, 'clinicas/teste-a/acompanhamentos/foto.png'));
  await espera('dono NÃO envia para A', false, enviar(dono, 'clinicas/teste-a/clinica/dono.png'));
}

// ==========================================
// DOCUMENTOS COM ACEITE
// ==========================================

async function conferirDocumentos(sessoes: Record<string, Sessao>) {
  const { anonimo } = sessoes;
  const [admin, prof, recepcao, financeiro, gerente, adminB] = [
    'admin-teste-a',
    'prof-teste-a',
    'recepcao-teste-a',
    'financeiro-teste-a',
    'gerente-teste-a',
    'admin-teste-b',
  ].map((k) => sessoes[k]);
  const A = 'clinicas/teste-a';
  const agora = new Date().toISOString();
  const rascunho = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    titulo: 'Contrato',
    tipo: 'contrato',
    nivel: 'reforcado',
    situacao: 'rascunho',
    versao: 1,
    pacienteId: 'p1',
    pacienteNome: 'Paciente de teste-a',
    textoBase: 'Texto do contrato de {nome}.',
    valores: { valor: 'R$ 100,00' },
    createdAt: agora,
    ...extra,
  });
  const criar = (s: Sessao, id: string, extra?: Record<string, unknown>) => () =>
    setDoc(doc(s.db, `${A}/documents/${id}`), rascunho(id, extra));
  const mudar = (s: Sessao, id: string, dados: Record<string, unknown>) => () => updateDoc(doc(s.db, `${A}/documents/${id}`), dados);

  const enviado = crypto.randomUUID();
  const aceito = crypto.randomUUID();
  for (const [id, situacao] of [
    [enviado, 'enviado'],
    [aceito, 'aceito'],
  ]) {
    await zulia.db.doc(`${A}/documents/${id}`).set({ ...rascunho(id), situacao, texto: 'Texto.', codigo: 'c'.repeat(64), cliente: { nome: 'P' } });
  }
  await zulia.db.doc(`${A}/document_acceptances/${aceito}`).set({ id: aceito, tipo: 'documento', documentoId: aceito, texto: 'Texto.' });
  await zulia.db.doc(`${A}/document_acceptances/da-ficha`).set({ id: 'da-ficha', tipo: 'ficha', documentoId: 'r1', titulo: 'Anamnese · Botox' });
  await zulia.db.doc(`${A}/access_attempts/documento-x`).set({ erros: 5, ate: Date.now() + 1000 });

  console.log('\nDocumentos — os modelos');
  await espera('profissional grava um modelo', true, gravar(prof, `${A}/document_templates/m1`, { nome: 'Contrato' }));
  await espera('recepção lê os modelos', true, listar(recepcao, `${A}/document_templates`));
  await espera('recepção NÃO grava um modelo', false, gravar(recepcao, `${A}/document_templates/m1`, { nome: 'X' }));
  await espera('financeiro NÃO apaga um modelo', false, apagar(financeiro, `${A}/document_templates/m1`));
  await espera('admin de B NÃO lê os modelos de A', false, listar(adminB, `${A}/document_templates`));
  await espera('anônimo NÃO lê um modelo', false, ler(anonimo, `${A}/document_templates/m1`));

  console.log('\nDocumentos — o rascunho');
  const ids = { admin: crypto.randomUUID(), recepcao: crypto.randomUUID(), financeiro: crypto.randomUUID() };
  await espera('admin cria um rascunho', true, criar(admin, ids.admin));
  await espera('recepção cria um rascunho', true, criar(recepcao, ids.recepcao));
  await espera('financeiro cria um rascunho', true, criar(financeiro, ids.financeiro));
  await espera('recepção altera o rascunho', true, mudar(recepcao, ids.admin, { titulo: 'Outro nome', updatedAt: agora }));
  await espera('recepção apaga um rascunho', true, apagar(recepcao, `${A}/documents/${ids.financeiro}`));
  await espera('função inexistente NÃO cria rascunho', false, criar(gerente, crypto.randomUUID()));
  await espera('admin de B NÃO cria rascunho em A', false, criar(adminB, crypto.randomUUID()));
  await espera('anônimo NÃO cria rascunho', false, criar(anonimo, crypto.randomUUID()));
  await espera('id que não é aleatório é recusado', false, criar(admin, 'contrato-1'));
  await espera('rascunho sem cliente é recusado', false, criar(admin, crypto.randomUUID(), { pacienteId: '' }));

  console.log('\nDocumentos — ninguém da equipe envia, aceita nem muda o que foi enviado');
  for (const situacao of ['enviado', 'aceito', 'correcao', 'cancelado', 'substituido']) {
    await espera(`admin NÃO cria um documento já “${situacao}”`, false, criar(admin, crypto.randomUUID(), { situacao }));
    await espera(`admin NÃO passa o rascunho para “${situacao}”`, false, mudar(admin, ids.admin, { situacao }));
  }
  for (const campo of ['texto', 'codigo', 'cliente', 'clinica', 'enviadoEm', 'aceitoEm', 'aceitoComo', 'pedidoDeCorrecao']) {
    await espera(`admin NÃO põe “${campo}” num rascunho`, false, mudar(admin, ids.admin, { [campo]: 'x' }));
  }
  for (const [nome, id] of [
    ['enviado', enviado],
    ['aceito', aceito],
  ]) {
    await espera(`admin NÃO muda o texto do ${nome}`, false, mudar(admin, id, { texto: 'Outro' }));
    await espera(`admin NÃO muda o título do ${nome}`, false, mudar(admin, id, { titulo: 'Outro' }));
    await espera(`admin NÃO volta o ${nome} para rascunho`, false, criar(admin, id));
    await espera(`admin NÃO apaga o ${nome}`, false, apagar(admin, `${A}/documents/${id}`));
    await espera(`profissional marca o arquivo no ${nome}`, true, mudar(prof, id, { arquivadoEm: agora, arquivoDe: 'p1' }));
    await espera(`recepção NÃO marca o arquivo no ${nome}`, false, mudar(recepcao, id, { arquivadoEm: agora }));
  }

  console.log('\nDocumentos — quem lê');
  await espera('financeiro lê o documento', true, ler(financeiro, `${A}/documents/${aceito}`));
  await espera('admin de B NÃO lê o documento de A', false, ler(adminB, `${A}/documents/${aceito}`));
  await espera('admin de B NÃO lista os documentos de A', false, listar(adminB, `${A}/documents`));
  await espera('anônimo NÃO lê o documento, nem com o id', false, ler(anonimo, `${A}/documents/${enviado}`));
  await espera('anônimo NÃO lista os documentos', false, listar(anonimo, `${A}/documents`));

  console.log('\nDocumentos — a prova do aceite');
  const provaNova = `${A}/document_acceptances/${enviado}`;
  const provaPronta = `${A}/document_acceptances/${aceito}`;
  for (const s of [admin, prof, recepcao, financeiro, adminB, anonimo]) {
    await espera(`${s.nome} NÃO cria uma prova`, false, gravar(s, provaNova, { tipo: 'documento', texto: 'x' }));
    await espera(`${s.nome} NÃO altera uma prova`, false, () => updateDoc(doc(s.db, provaPronta), { texto: 'x' }));
    await espera(`${s.nome} NÃO apaga uma prova`, false, apagar(s, provaPronta));
  }
  await espera('recepção lê a prova de um documento', true, ler(recepcao, provaPronta));
  await espera('recepção NÃO lê a prova de uma anamnese', false, ler(recepcao, `${A}/document_acceptances/da-ficha`));
  await espera('profissional lê a prova de uma anamnese', true, ler(prof, `${A}/document_acceptances/da-ficha`));
  await espera('admin de B NÃO lê a prova de A', false, ler(adminB, provaPronta));
  await espera('anônimo NÃO lê a prova', false, ler(anonimo, provaPronta));
  await espera('admin NÃO lê o contador de tentativas', false, ler(admin, `${A}/access_attempts/documento-x`));
  await espera('admin NÃO zera o contador de tentativas', false, apagar(admin, `${A}/access_attempts/documento-x`));

  console.log('\nDocumentos — o arquivo assinado no papel');
  const folha = `${A}/documentos/${enviado}/assinados/folha.pdf`;
  await espera('recepção envia o PDF assinado', true, enviar(recepcao, folha, 'application/pdf'));
  await espera('financeiro baixa o PDF assinado', true, baixar(financeiro, folha));
  await espera('admin NÃO troca o PDF assinado', false, enviar(admin, folha, 'application/pdf'));
  await espera('admin NÃO apaga o PDF assinado', false, apagarArquivo(admin, folha));
  await espera('admin NÃO envia outro tipo de arquivo', false, enviar(admin, `${A}/documentos/${enviado}/assinados/x.html`, 'text/html'));
  await espera('admin de B NÃO baixa o assinado de A', false, baixar(adminB, folha));
  await espera('admin de B NÃO envia um assinado para A', false, enviar(adminB, `${A}/documentos/${enviado}/assinados/b.pdf`, 'application/pdf'));
  await espera('anônimo NÃO baixa o assinado', false, baixar(anonimo, folha));
  await espera('anônimo NÃO envia um assinado', false, enviar(anonimo, `${A}/documentos/${enviado}/assinados/c.pdf`, 'application/pdf'));
}

// ==========================================
// PRINCIPAL
// ==========================================

async function main() {
  console.log(
    emulador
      ? `Emuladores locais (${config.projectId}), regras de zulia/ como estão no disco.`
      : `Projeto ${config.projectId}, regras PUBLICADAS.`
  );

  await limpar();
  await preparar();

  const sessoes: Record<string, Sessao> = { anonimo: await abrirSessao('anonimo') };
  for (const l of LOGINS) sessoes[l.chave] = await abrirSessao(l.chave, l);
  // Nomes curtos nas mensagens.
  sessoes['admin-teste-a'].nome = 'admin de A';
  sessoes['prof-teste-a'].nome = 'profissional de A';
  sessoes['admin-teste-b'].nome = 'admin de B';
  sessoes['recepcao-teste-a'].nome = 'recepção de A';
  sessoes['financeiro-teste-a'].nome = 'financeiro de A';

  try {
    await conferirFirestore(sessoes);
    await conferirSimulacoes(sessoes);
    await conferirLimites(sessoes);
    await conferirStorage(sessoes);
    await conferirFuncoes(sessoes);
    await conferirCamposAntigos(sessoes);
    await conferirHistorico(sessoes);
    await conferirDocumentos(sessoes);
  } finally {
    for (const s of Object.values(sessoes)) await fecharSessao(s);
    await zulia.db.doc('patients/raiz-teste').delete();
    await limpar();
    const sobrou = (await Promise.all(CLINICAS.map((c) => zulia.db.doc(`clinicas/${c}`).get()))).some((d) => d.exists);
    ok('limpeza: as clínicas de teste foram apagadas', !sobrou);
    await zulia.encerrar();
  }

  console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} falha(s).`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(`\nNão foi possível conferir: ${(e as Error).message}`);
  await limpar().catch(() => {});
  process.exit(1);
});
