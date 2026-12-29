/**
 * Confere `scripts/ligar-funcoes.ts`: os custos e as fotos mudam de coleção sem perder um centavo
 * nem uma foto, a clínica só é ligada depois de a cópia bater, e rodar de novo não estraga nada.
 *
 *   npx -y firebase-tools@15 emulators:exec --config zulia/firebase.json --project demo-zulia \
 *     "npx tsx scripts/verificar-ligar-funcoes.ts"
 *
 * Sempre nos emuladores: este teste não tem modo para o projeto de verdade. Cria as próprias
 * clínicas (`teste-ligar*`) e apaga só elas.
 */
import { criarClinica, DOCUMENTO_DA_BASE } from '../server/clinicasNovas';
import { emOrdem } from '../src/utils/firestoreShapes';
import { clinicasQueExistem, desfazerFuncoes, ligarFuncoes, situacaoDaClinica } from './ligar-funcoes';
import { abrirZulia } from './zuliaAdmin';

let falhas = 0;
const ok = (nome: string, condicao: boolean, extra = '') => {
  console.log(`${condicao ? '  ok  ' : ' FALHA'}  ${nome}${extra ? `  — ${extra}` : ''}`);
  if (!condicao) falhas++;
};
const igual = (a: unknown, b: unknown) => JSON.stringify(emOrdem(a)) === JSON.stringify(emOrdem(b));

const CLINICA = 'teste-ligar';
const OUTRA = 'teste-ligar-outra';
const NOVA = 'teste-ligar-nova';
/** Só um documento solto: a clínica em si não existe. */
const RESTO = 'teste-ligar-resto';
const EMAIL = 'dona@ligar.invalid';

const zulia = abrirZulia({ emulador: true });
const { db } = zulia;
const base = `clinicas/${CLINICA}`;

const limpar = async () => {
  for (const c of [CLINICA, OUTRA, NOVA, RESTO]) await db.recursiveDelete(db.doc(`clinicas/${c}`));
  await db.doc(DOCUMENTO_DA_BASE).delete();
  const dona = await zulia.auth.getUserByEmail(EMAIL).catch(() => null);
  if (dona) await zulia.auth.deleteUser(dona.uid);
};

const ler = async (caminho: string) => (await db.doc(`${base}/${caminho}`).get()).data();

/** Uma clínica como as de hoje, com mais documentos do que cabem num lote só (400). */
const semear = async () => {
  const escritor = db.bulkWriter();
  const por = (caminho: string, dados: Record<string, unknown>) => void escritor.set(db.doc(caminho), dados);
  por(base, { nome: 'Clínica', situacao: 'ativa', plano: 'completo' });
  por(`clinicas/${OUTRA}`, { nome: 'Outra', situacao: 'ativa' });
  por(`clinicas/${OUTRA}/stock_products/x`, { nome: 'X', custoUnitario: 7 });
  por(`clinicas/${RESTO}/patients/p`, { nome: 'Solta' });
  por(`${base}/stock_products/simples`, { nome: 'Agulha', unidade: 'un', custoUnitario: 0.1, valorCliente: 1, updatedAt: '2026-01-01' });
  por(`${base}/stock_products/caixa`, { nome: 'Toxina', custoUnitario: 12.35, caixa: { unidades: 100, custo: 1235, abreInteira: true } });
  por(`${base}/stock_products/sem-custo`, { nome: 'Brinde' });
  for (let i = 0; i < 850; i++) {
    por(`${base}/attendances/a${i}`, {
      pacienteNome: `P${i}`,
      status: 'realizado',
      ...(i % 2 ? { custoMateriais: i / 100, materiaisRegistradosEm: '2026-01-01' } : {}),
    });
  }
  por(`${base}/patients/com-fotos`, { nome: 'Ana', angulosAntesDepois: [{ id: 'f', nome: 'Frente' }, { id: 'p', nome: 'Perfil' }] });
  por(`${base}/patients/lista-vazia`, { nome: 'Bia', angulosAntesDepois: [] });
  por(`${base}/patients/sem-fotos`, { nome: 'Carla' });
  await escritor.close();
};

/** O banco, com `antes` rodando logo antes de cada transação — o painel que grava no meio da troca. */
const comAlguemNoMeio = (antes: () => Promise<void>): typeof db =>
  new Proxy(db, {
    get(alvo, chave) {
      if (chave === 'runTransaction') {
        return async (fazer: Parameters<typeof db.runTransaction>[0]) => {
          await antes();
          return alvo.runTransaction(fazer);
        };
      }
      const valor = Reflect.get(alvo, chave);
      return typeof valor === 'function' ? valor.bind(alvo) : valor;
    },
  });

async function main() {
  await limpar();
  await semear();
  try {
    console.log('\nO ensaio só lê');
    const ensaio = await situacaoDaClinica(db, CLINICA);
    const centavos = Array.from({ length: 425 }, (_, i) => 2 * i + 1).reduce((a, b) => a + b, 0);
    ok('soma o custo dos produtos', ensaio[0].total === 1247.45 && ensaio[0].documentos === 2, `${ensaio[0].total}`);
    ok('soma o custo dos atendimentos', ensaio[1].total === centavos / 100 && ensaio[1].documentos === 425, `${ensaio[1].total}`);
    ok('conta as fotos', ensaio[2].total === 2 && ensaio[2].documentos === 2);
    ok('não gravou nada', (await db.collection(`${base}/stock_costs`).count().get()).data().count === 0);

    const existentes = await clinicasQueExistem(db);
    ok('lista as clínicas, e não o resto de uma apagada', existentes.includes(CLINICA) && existentes.includes(OUTRA) && !existentes.includes(RESTO));

    console.log('\nA troca');
    const r = await ligarFuncoes(db, CLINICA);
    ok(
      'os totais são os mesmos antes e depois',
      r.antes.every((a, i) => a.total === r.depois[i].total && a.documentos === r.depois[i].documentos)
    );
    ok('não sobrou nenhum campo antigo', r.depois.every((s) => s.antigos === 0));
    ok('a clínica foi ligada', (await db.doc(base).get()).data()?.versaoDaBase === 2);
    ok(
      'a outra clínica ficou como estava',
      igual((await db.doc(`clinicas/${OUTRA}/stock_products/x`).get()).data(), { nome: 'X', custoUnitario: 7 })
    );
    ok(
      'o custo do produto foi inteiro',
      igual({ ...(await ler('stock_costs/caixa')), updatedAt: 0 }, { custoUnitario: 12.35, custoDaCaixa: 1235, updatedAt: 0 })
    );
    ok(
      'o produto ficou sem o custo e com o resto',
      igual(await ler('stock_products/caixa'), { nome: 'Toxina', caixa: { unidades: 100, abreInteira: true } })
    );
    ok('a data do custo é a do produto', (await ler('stock_costs/simples'))?.updatedAt === '2026-01-01');
    ok('produto sem custo não ganhou documento', !(await ler('stock_costs/sem-custo')));
    ok(
      'o atendimento ficou com o resto',
      igual(await ler('attendances/a1'), { pacienteNome: 'P1', status: 'realizado', materiaisRegistradosEm: '2026-01-01' })
    );
    ok('as fotos foram com todos os ângulos', ((await ler('patient_photos/com-fotos'))?.angulosAntesDepois as unknown[]).length === 2);
    ok('o cadastro ficou sem as fotos', igual(await ler('patients/com-fotos'), { nome: 'Ana' }));

    console.log('\nDe novo');
    await db.doc(`${base}/stock_costs/simples`).set({ custoUnitario: 0.2, updatedAt: '2026-02-01' });
    const outraVez = await ligarFuncoes(db, CLINICA);
    ok('rodar de novo não move nada', outraVez.jaLigada && outraVez.tirados === 0);
    ok('e não desfaz o custo que o painel novo já mudou', (await ler('stock_costs/simples'))?.custoUnitario === 0.2);

    console.log('\nQuem gravou no meio da troca');
    // Um painel aberto grava do jeito antigo depois da cópia: o que ele mudou é o que vale.
    const produto = db.doc(`${base}/stock_products/novo`);
    await produto.set({ nome: 'Fio', custoUnitario: 3 });
    await ligarFuncoes(comAlguemNoMeio(async () => void (await produto.update({ custoUnitario: 4 }))), CLINICA);
    ok('o custo que o painel antigo mudou no meio é o que fica', (await ler('stock_costs/novo'))?.custoUnitario === 4);
    ok('e o campo antigo saiu do produto', igual(await ler('stock_products/novo'), { nome: 'Fio' }));

    console.log('\nA volta');
    const cheia = await situacaoDaClinica(db, CLINICA);
    const volta = await desfazerFuncoes(db, CLINICA);
    ok('os totais são os mesmos', cheia.every((s, i) => s.total === volta.depois[i].total && s.documentos === volta.depois[i].documentos));
    ok('a clínica foi desligada', (await db.doc(base).get()).data()?.versaoDaBase === undefined);
    ok(
      'o produto voltou a ser o que era',
      igual(await ler('stock_products/caixa'), { nome: 'Toxina', custoUnitario: 12.35, caixa: { unidades: 100, custo: 1235, abreInteira: true } })
    );
    ok('com o custo mudado depois da troca, e não o antigo', (await ler('stock_products/simples'))?.custoUnitario === 0.2);
    ok('o atendimento voltou a ser o que era', (await ler('attendances/a1'))?.custoMateriais === 0.01);
    ok('as fotos voltaram ao cadastro', ((await ler('patients/com-fotos'))?.angulosAntesDepois as unknown[]).length === 2);
    const sobras = await Promise.all(['stock_costs', 'attendance_costs', 'patient_photos'].map((c) => db.collection(`${base}/${c}`).count().get()));
    ok('não sobrou nada nas coleções novas', sobras.every((s) => s.data().count === 0));
    const deNovo = await ligarFuncoes(db, CLINICA);
    ok('e dá para ligar de novo, com os mesmos totais', cheia.every((s, i) => s.total === deNovo.depois[i].total && deNovo.depois[i].antigos === 0));

    console.log('\nClínica nova');
    const antes = await criarClinica(zulia, { nome: 'Nova', email: EMAIL, id: NOVA });
    ok('antes de todas prontas, nasce como as de hoje', (await db.doc(`clinicas/${NOVA}`).get()).data()?.versaoDaBase === undefined);
    await zulia.auth.deleteUser(antes.uid);
    await db.recursiveDelete(db.doc(`clinicas/${NOVA}`));
    await db.doc(DOCUMENTO_DA_BASE).set({ versao: 2 });
    await criarClinica(zulia, { nome: 'Nova', email: EMAIL, id: NOVA });
    ok('depois, já nasce pronta', (await db.doc(`clinicas/${NOVA}`).get()).data()?.versaoDaBase === 2);
  } finally {
    await limpar();
    await zulia.encerrar();
  }
  console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} falha(s).`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(`\nNão foi possível conferir: ${(e as Error).stack}`);
  process.exit(1);
});
