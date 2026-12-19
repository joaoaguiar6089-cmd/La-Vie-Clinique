/**
 * Confere o nome da clínica nos links da paciente (`venusjk.ai.studio/<nome>?anamnese=…`):
 *   - as regras do nome (formato, reservados, sugestão a partir do nome da clínica, caminho);
 *   - a montagem do link no painel e no conector do Claude (com nome; sem nome, com `c=`);
 *   - a página da paciente descobrindo a clínica pelo caminho e pela meta que o servidor põe;
 *   - o servidor: reserva única, "-2" quando o nome já é de outra, troca só pela admin, o nome
 *     antigo que continua da mesma clínica, a limpeza quando a clínica é apagada, o cache;
 *   - o cartão do WhatsApp de um link com nome lendo a clínica certa.
 *
 * Sem emulador: o banco é um Firestore de mentira em memória, com o que o servidor usa.
 *
 *   npx tsx scripts/verificar-endereco-da-clinica.ts
 */
import type { AddressInfo } from 'node:net';
import express from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import { ehZulia } from '../src/lib/projetoFirebase';
import {
  clinicaAtual,
  definirClinicaAtual,
  definirClinicaDoLink,
  definirEnderecoDaClinica,
  enderecoDaClinica,
} from '../src/lib/estadoDaClinica';
import { CLINICA_DOS_LINKS_ANTIGOS } from '../src/utils/clinicas';
import {
  META_DA_CLINICA,
  enderecoDoCaminho,
  enderecoDoNome,
  enderecoValido,
  motivoDoEnderecoInvalido,
  normalizarEnderecoDigitado,
} from '../src/utils/enderecoNoLink';
import { ENDERECO_DO_SITE, buildPublicLink, montarLinkPublico } from '../src/utils/publicLinks';
import { enderecoDoLink } from '../server/conectorClaudeAgenda';
import {
  COLECAO_DOS_ENDERECOS,
  apagarEnderecosDaClinica,
  criarResolvedorDeEndereco,
  criarRotasDoEndereco,
  garantirEndereco,
  marcarClinicaNoHtml,
  reservarEndereco,
  trocarEndereco,
} from '../server/enderecoDaClinica';
import type { LoginDoPainel } from '../server/login';
import { criarResolvedorDePreview } from '../server/previewDosLinks';
import type { ClinicProfile } from '../src/types';

let falhas = 0;
const ok = (nome: string, condicao: boolean, extra = '') => {
  console.log(`${condicao ? '  ok  ' : ' FALHA'}  ${nome}${extra ? `  — ${extra}` : ''}`);
  if (!condicao) falhas++;
};

const lancaCom = async (fazer: () => Promise<unknown>, codigo: string): Promise<boolean> => {
  try {
    await fazer();
    return false;
  } catch (e) {
    return (e as { codigo?: string }).codigo === codigo;
  }
};

if (!ehZulia) {
  console.log('Este teste é do modo Zulia (plataforma.json). Rode sem VITE_PLATAFORMA=legado.');
  process.exit(1);
}

// ==========================================
console.log('\nRegras do nome');
// ==========================================
ok('nome da clínica sem o subtítulo', enderecoDoNome('La Vie - Clínica de Estética Facial e Corporal') === 'la-vie', enderecoDoNome('La Vie - Clínica de Estética Facial e Corporal'));
ok('acentos e espaços', enderecoDoNome('Clínica Estética Alfa') === 'clinica-estetica-alfa');
ok('nome de profissional', enderecoDoNome('Dra. Karoline Ferreira') === 'dra-karoline-ferreira', enderecoDoNome('Dra. Karoline Ferreira'));
ok('parêntese fica de fora', enderecoDoNome('Bella Pele (Indaiatuba)') === 'bella-pele');
ok('nome reservado ganha "-clinica"', enderecoDoNome('Login') === 'login-clinica');
ok('nome curto demais: vazio', enderecoDoNome('Á') === '' && enderecoDoNome('') === '');
const longo = enderecoDoNome('Instituto de Dermatologia e Estética Avançada Professora Maria Aparecida');
ok('nome longo corta numa palavra inteira, com folga para o "-2"', longo.length <= 37 && !longo.endsWith('-') && enderecoValido(longo) === longo, longo);

ok('válido', motivoDoEnderecoInvalido('la-vie') === null);
ok('curto', motivoDoEnderecoInvalido('lv') !== null);
ok('maiúscula não', motivoDoEnderecoInvalido('La-vie') !== null);
ok('hífen na ponta não', motivoDoEnderecoInvalido('-lavie') !== null && motivoDoEnderecoInvalido('lavie-') !== null);
ok('dois hífens não', motivoDoEnderecoInvalido('la--vie') !== null);
ok('reservado não', motivoDoEnderecoInvalido('api') !== null && motivoDoEnderecoInvalido('privacidade') !== null);
ok('o que a pessoa digita vira formato de link', normalizarEnderecoDigitado('  Dra. Karoline  Ferreira') === 'dra-karoline-ferreira', normalizarEnderecoDigitado('  Dra. Karoline  Ferreira'));
ok('mantém o hífen do fim enquanto digita', normalizarEnderecoDigitado('dra-') === 'dra-');

ok('caminho com nome', enderecoDoCaminho('/la-vie') === 'la-vie' && enderecoDoCaminho('/la-vie/') === 'la-vie');
ok('caminho em maiúsculas vale', enderecoDoCaminho('/La-Vie') === 'la-vie');
ok('raiz não é nome', enderecoDoCaminho('/') === '' && enderecoDoCaminho('') === '');
ok('dois trechos não é nome', enderecoDoCaminho('/la-vie/x') === '');
ok('caminho reservado não é nome', enderecoDoCaminho('/login') === '' && enderecoDoCaminho('/api') === '');
ok('lixo no caminho não é nome', enderecoDoCaminho('/%E0%A4%A') === '' && enderecoDoCaminho('/a.b') === '');

// ==========================================
console.log('\nMontagem do link');
// ==========================================
const BASE = 'https://venusjk.ai.studio';
ok('com nome: no caminho, sem c', montarLinkPublico(BASE, { anamnese: 'tpl-1' }, { id: 'u9JYfN', endereco: 'la-vie' }) === `${BASE}/la-vie?anamnese=tpl-1`);
ok('sem nome: com c, como antes', montarLinkPublico(BASE, { anamnese: 'tpl-1' }, { id: 'u9JYfN', endereco: null }) === `${BASE}?anamnese=tpl-1&c=u9JYfN`);
ok('nome inválido é ignorado (vai o c)', montarLinkPublico(BASE, { orcamento: 'q1' }, { id: 'u9JYfN', endereco: 'API' }) === `${BASE}?orcamento=q1&c=u9JYfN`);
ok('sem parâmetro (catálogo): só a base', montarLinkPublico(BASE, {}, { id: 'u9JYfN', endereco: 'la-vie' }) === BASE);
ok('legado (sem clínica): como sempre', montarLinkPublico(BASE, { ficha: 'f1' }, { id: null, endereco: 'la-vie' }) === `${BASE}?ficha=f1`);
ok('valores codificados', montarLinkPublico(BASE, { agendamento: 'a b' }, { id: 'x1y2z3', endereco: 'alfa' }) === `${BASE}/alfa?agendamento=a%20b`);

const perfil = { publicBaseUrl: '' } as ClinicProfile;
ok('conector do Claude: com nome', enderecoDoLink(perfil, 'tok', 'clinA', 'la-vie') === `${ENDERECO_DO_SITE}/la-vie?agendamento=tok`);
ok('conector do Claude: sem nome, com c', enderecoDoLink(perfil, 'tok', 'clinA', null) === `${ENDERECO_DO_SITE}?agendamento=tok&c=clinA`);

// ==========================================
console.log('\nPágina da paciente');
// ==========================================
const semMeta = () => null;
ok('nome no caminho + meta do servidor: a clínica da meta', definirClinicaDoLink('?anamnese=x', '/la-vie', () => 'u9JYfN') && clinicaAtual() === 'u9JYfN' && enderecoDaClinica() === 'la-vie');
ok('o link que a página monta mantém o nome', buildPublicLink(null, { ficha: 'f1' }) === `${ENDERECO_DO_SITE}/la-vie?ficha=f1`, buildPublicLink(null, { ficha: 'f1' }));
ok('nome sem meta (ninguém tem esse nome): link inválido', !definirClinicaDoLink('?anamnese=x', '/nao-existe', semMeta) && clinicaAtual() === null && enderecoDaClinica() === null);
ok('meta com lixo não vira clínica', !definirClinicaDoLink('?anamnese=x', '/la-vie', () => '../x') && clinicaAtual() === null);
ok('c no link vale mais que o caminho', definirClinicaDoLink('?anamnese=x&c=abc123', '/la-vie', () => 'u9JYfN') && clinicaAtual() === 'abc123' && enderecoDaClinica() === null);
ok('link antigo, sem nome e sem c: a La Vie', definirClinicaDoLink('?anamnese=x', '/', semMeta) && clinicaAtual() === CLINICA_DOS_LINKS_ANTIGOS);
definirClinicaAtual('clinA');
definirEnderecoDaClinica('alfa');
definirClinicaAtual('clinB');
ok('trocar de clínica esquece o nome da anterior', enderecoDaClinica() === null);
definirClinicaAtual(null);
definirEnderecoDaClinica('alfa');
ok('sem clínica não guarda nome', enderecoDaClinica() === null);

const html = '<html><head><title>Venus JK</title></head><body></body></html>';
ok('servidor marca a clínica na página', marcarClinicaNoHtml(html, 'u9JYfN').includes(`<meta name="${META_DA_CLINICA}" content="u9JYfN" />`));
ok('id com lixo não entra na página', marcarClinicaNoHtml(html, '"><script>') === html);

// ==========================================
// UM FIRESTORE DE MENTIRA, SÓ COM O QUE O SERVIDOR USA
// ==========================================
type Dados = Record<string, any>;
const criarBanco = () => {
  const docs = new Map<string, Dados>();
  let leituras = 0;
  const ref = (path: string) => ({
    path,
    async get() {
      leituras++;
      const d = docs.get(path);
      return { exists: !!d, data: () => (d ? { ...d } : undefined), ref: ref(path) };
    },
    async set(dados: Dados) {
      docs.set(path, { ...dados });
    },
    async update(dados: Dados) {
      if (!docs.has(path)) throw new Error(`update sem documento: ${path}`);
      docs.set(path, { ...docs.get(path), ...dados });
    },
    async delete() {
      docs.delete(path);
    },
  });
  const db = {
    doc: ref,
    collection: (nome: string) => ({
      where: (campo: string, _op: '==', valor: unknown) => ({
        async get() {
          const achados = [...docs.entries()]
            .filter(([p, d]) => p.startsWith(`${nome}/`) && !p.slice(nome.length + 1).includes('/') && d[campo] === valor)
            .map(([p]) => ({ ref: ref(p) }));
          return { empty: achados.length === 0, size: achados.length, docs: achados };
        },
      }),
    }),
    batch: () => {
      const apagar: ReturnType<typeof ref>[] = [];
      return { delete: (r: ReturnType<typeof ref>) => apagar.push(r), commit: async () => void (await Promise.all(apagar.map((r) => r.delete()))) };
    },
    async runTransaction<T>(fazer: (tx: any) => Promise<T>): Promise<T> {
      const escritas: Array<() => Promise<void>> = [];
      const tx = {
        get: (r: ReturnType<typeof ref>) => r.get(),
        set: (r: ReturnType<typeof ref>, d: Dados) => escritas.push(() => r.set(d)),
        update: (r: ReturnType<typeof ref>, d: Dados) => escritas.push(() => r.update(d)),
      };
      const resultado = await fazer(tx);
      for (const escrever of escritas) await escrever();
      return resultado;
    },
  };
  return { db: db as unknown as Firestore, docs, leituras: () => leituras };
};

async function main() {
  // ==========================================
  console.log('\nServidor: reserva do nome');
  // ==========================================
  const { db, docs, leituras } = criarBanco();
  docs.set('clinicas/u9JYfN', { nome: 'La Vie - Clínica de Estética Facial e Corporal' });
  docs.set('clinicas/outraA', { nome: 'La Vie' });
  docs.set('clinicas/alfa01', { nome: 'Clínica Alfa' });

  ok('garantir cria o nome a partir do nome da clínica', (await garantirEndereco(db, 'u9JYfN')) === 'la-vie');
  ok('… grava na clínica e reserva', docs.get('clinicas/u9JYfN')?.endereco === 'la-vie' && docs.get(`${COLECAO_DOS_ENDERECOS}/la-vie`)?.clinicaId === 'u9JYfN');
  ok('garantir de novo devolve o mesmo, sem criar outro', (await garantirEndereco(db, 'u9JYfN')) === 'la-vie');
  ok('outra clínica com o mesmo nome ganha "-2"', (await garantirEndereco(db, 'outraA')) === 'la-vie-2');
  ok('clínica que não existe: 404', await lancaCom(() => garantirEndereco(db, 'naoexiste'), 'clinica-nao-encontrada'));
  // O nome do cadastro na plataforma fica velho; o do perfil é o que a clínica usa hoje.
  docs.set('clinicas/padma1', { nome: 'La Vie - Clínica de Estética Facial e Corporal' });
  docs.set('clinicas/padma1/clinic_settings/public_profile', { name: 'Clínica Padma' });
  ok('o nome automático sai do nome do perfil, não do cadastro antigo', (await garantirEndereco(db, 'padma1')) === 'clinica-padma');
  docs.set('clinicas/semperfil', { nome: 'Bella Pele' });
  docs.set('clinicas/semperfil/clinic_settings/public_profile', { name: '   ' });
  ok('perfil sem nome: vale o nome do cadastro', (await garantirEndereco(db, 'semperfil')) === 'bella-pele');

  ok('trocar para um nome livre', (await trocarEndereco(db, 'u9JYfN', 'La-Vie-Clinique ')) === 'la-vie-clinique');
  ok('… o nome antigo continua reservado para ela (links já enviados abrem)', docs.get(`${COLECAO_DOS_ENDERECOS}/la-vie`)?.clinicaId === 'u9JYfN');
  ok('… e outra clínica não pega o nome antigo', await lancaCom(() => trocarEndereco(db, 'alfa01', 'la-vie'), 'em-uso'));
  ok('voltar ao nome antigo dela mesma vale', (await trocarEndereco(db, 'u9JYfN', 'la-vie')) === 'la-vie' && docs.get('clinicas/u9JYfN')?.endereco === 'la-vie');
  ok('nome de outra clínica: em uso', await lancaCom(() => trocarEndereco(db, 'alfa01', 'la-vie-2'), 'em-uso'));
  ok('nome inválido: 400', await lancaCom(() => trocarEndereco(db, 'alfa01', 'a'), 'invalido'));
  ok('nome reservado: 400', await lancaCom(() => trocarEndereco(db, 'alfa01', 'privacidade'), 'invalido'));
  ok('reservar direto também confere o dono', await lancaCom(() => reservarEndereco(db, 'alfa01', 'la-vie'), 'em-uso'));
  docs.set('clinicas/corrida', { nome: 'Corrida', endereco: 'escolhido-pela-admin' });
  ok(
    'o nome automático não passa por cima de um nome que a admin acabou de escolher',
    (await reservarEndereco(db, 'corrida', 'corrida', { soSeSemNome: true })) === 'escolhido-pela-admin' &&
      docs.get('clinicas/corrida')?.endereco === 'escolhido-pela-admin' &&
      !docs.has(`${COLECAO_DOS_ENDERECOS}/corrida`)
  );

  // ==========================================
  console.log('\nServidor: de nome para clínica');
  // ==========================================
  let agora = 1_000_000;
  const resolver = criarResolvedorDeEndereco(() => db, () => agora);
  ok('nome de agora', (await resolver('la-vie')) === 'u9JYfN');
  ok('nome antigo da mesma clínica', (await resolver('la-vie-clinique')) === 'u9JYfN');
  ok('nome de ninguém', (await resolver('ninguem-tem')) === null);
  const antesDoInvalido = leituras();
  ok('nome inválido nem chega ao banco', (await resolver('../clinicas')) === null && leituras() === antesDoInvalido);
  const antes = leituras();
  await resolver('la-vie');
  ok('segunda vez sai do cache', leituras() === antes);
  await trocarEndereco(db, 'alfa01', 'ninguem-tem');
  ok('"não existe" guardado ainda vale por um minuto…', (await resolver('ninguem-tem')) === null);
  resolver.esquecer('ninguem-tem');
  ok('… mas esquecer (o que as rotas fazem ao reservar) resolve na hora', (await resolver('ninguem-tem')) === 'alfa01');
  agora += 11 * 60 * 1000;
  const antesDeVencer = leituras();
  await resolver('la-vie');
  ok('passados 10 min, lê de novo', leituras() === antesDeVencer + 1);
  ok('sem banco: null, sem lançar', (await criarResolvedorDeEndereco(() => null)('la-vie')) === null);

  ok('apagar a clínica libera os nomes dela', (await apagarEnderecosDaClinica(db, 'u9JYfN')) === 2 && !docs.has(`${COLECAO_DOS_ENDERECOS}/la-vie`));
  ok('… e não mexe nos das outras', docs.get(`${COLECAO_DOS_ENDERECOS}/la-vie-2`)?.clinicaId === 'outraA');

  // ==========================================
  console.log('\nServidor: rotas');
  // ==========================================
  const banco2 = criarBanco();
  banco2.docs.set('clinicas/clinA', { nome: 'Clínica Alfa' });
  banco2.docs.set('clinicas/clinB', { nome: 'Clínica Beta' });
  const logins: Record<string, LoginDoPainel> = {
    admin: { uid: 'u1', email: null, clinicaId: 'clinA', papel: 'admin', dono: false },
    prof: { uid: 'u2', email: null, clinicaId: 'clinA', papel: 'profissional', dono: false },
    adminB: { uid: 'u3', email: null, clinicaId: 'clinB', papel: 'admin', dono: false },
    solto: { uid: 'u4', email: null, clinicaId: null, papel: null, dono: false },
  };
  const login = async (req: express.Request) => logins[String(req.headers.authorization || '').replace('Bearer ', '')] || null;

  const app = express();
  app.use('/api/endereco-da-clinica', criarRotasDoEndereco({ zulia: true, banco: () => banco2.db, login }));
  app.use('/legado', criarRotasDoEndereco({ zulia: false, banco: () => banco2.db, login }));
  const servidor = app.listen(0);
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const pedir = async (rota: string, quem?: string, corpo: unknown = {}) => {
    const r = await fetch(`${base}${rota}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(quem ? { Authorization: `Bearer ${quem}` } : {}) },
      body: JSON.stringify(corpo),
    });
    return { status: r.status, json: (await r.json().catch(() => ({}))) as any };
  };
  try {
    const g = await pedir('/api/endereco-da-clinica/garantir', 'prof');
    ok('garantir: qualquer pessoa da equipe', g.status === 200 && g.json.endereco === 'clinica-alfa', JSON.stringify(g.json));
    ok('garantir sem login: 401', (await pedir('/api/endereco-da-clinica/garantir')).status === 401);
    ok('garantir sem clínica no login: 403', (await pedir('/api/endereco-da-clinica/garantir', 'solto')).status === 403);
    const p = await pedir('/api/endereco-da-clinica/trocar', 'prof', { endereco: 'alfa' });
    ok('trocar: profissional não pode', p.status === 403 && p.json.erro === 'so-admin');
    const a = await pedir('/api/endereco-da-clinica/trocar', 'admin', { endereco: 'alfa-estetica' });
    ok('trocar: a admin pode', a.status === 200 && a.json.endereco === 'alfa-estetica' && banco2.docs.get('clinicas/clinA')?.endereco === 'alfa-estetica');
    const b = await pedir('/api/endereco-da-clinica/trocar', 'adminB', { endereco: 'alfa-estetica' });
    ok('trocar para o nome de outra clínica: 409', b.status === 409 && b.json.erro === 'em-uso');
    const inv = await pedir('/api/endereco-da-clinica/trocar', 'adminB', { endereco: 'x' });
    ok('trocar para nome inválido: 400 com o motivo', inv.status === 400 && inv.json.erro === 'invalido' && !!inv.json.motivo);
    ok('a admin de uma clínica nunca troca o nome de outra', banco2.docs.get('clinicas/clinB')?.endereco === undefined);
    ok('modo legado: 404', (await pedir('/legado/garantir', 'admin')).status === 404);
  } finally {
    servidor.close();
  }

  // ==========================================
  console.log('\nCartão do WhatsApp num link com nome');
  // ==========================================
  const lidos: string[] = [];
  const preview = criarResolvedorDePreview({
    zulia: true,
    lerComCredencial: () => async (colecao) => {
      lidos.push(colecao);
      if (colecao.endsWith('clinic_settings')) return { name: 'Clínica Alfa' };
      return { procedimentoNome: 'Botox' };
    },
  });
  const cartao = await preview('?anamnese=tpl-1', 'clinA');
  ok('lê a clínica do nome, não a dos links antigos', lidos.every((c) => c.startsWith('clinicas/clinA/')), lidos.join(', '));
  ok('cartão com o procedimento', !!cartao?.titulo.includes('Botox'), cartao?.titulo);
  const generico = await preview('?anamnese=tpl-1', null);
  ok('nome que ninguém tem: cartão genérico, sem ler o banco', !!generico && !lidos.some((c) => c.includes(CLINICA_DOS_LINKS_ANTIGOS)));

  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
