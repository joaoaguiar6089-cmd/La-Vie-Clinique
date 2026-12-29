/**
 * Prepara o banco de cada clínica para as funções da equipe (Recepção, Financeiro) e o histórico de
 * alterações, e liga os dois (`clinicas/{c}.versaoDaBase = 2`).
 *
 * O banco não esconde um campo só: o que a recepção não pode ver precisa sair do documento que ela
 * lê. Este script leva, com o mesmo id:
 *
 *   stock_products.custoUnitario e .caixa.custo   →  stock_costs/{produto}
 *   attendances.custoMateriais                    →  attendance_costs/{atendimento}
 *   patients.angulosAntesDepois                   →  patient_photos/{paciente}
 *
 * Em cada clínica, nesta ordem, para nunca haver um instante sem o dado:
 *   1. copia para as coleções novas (o campo antigo continua lá, e é ele que o painel lê);
 *   2. confere os totais — diferente em um centavo, para antes de ligar qualquer coisa;
 *   3. liga: o painel aberto pede para atualizar, e as regras passam a recusar o campo antigo;
 *   4. tira os campos antigos, trazendo o que alguém tenha mudado entre o 1 e o 3;
 *   5. confere de novo.
 * Rodar outra vez não faz mal: o que já está pronto fica como está.
 *
 *   npx tsx scripts/ligar-funcoes.ts --producao              ENSAIO: lê, soma e diz o que faria
 *   npx tsx scripts/ligar-funcoes.ts --producao --gravar     faz, em todas as clínicas
 *   npx tsx scripts/ligar-funcoes.ts --producao --desfazer   a volta: devolve tudo e desliga
 *   (+ --id <clinicaId>: só uma; --emulador no lugar de --producao: nos emuladores locais)
 *
 * O destino é sempre dito. Até o ensaio lê cadastros de verdade, então rodar sem dizer onde não faz
 * nada — nem com a credencial de produção no ambiente.
 *
 * ANTES: publicar o site novo (Google AI Studio) e depois as regras (`npm run publicar-regras --
 * --projeto zulia`). Com as regras antigas no ar as coleções novas ficariam fechadas para todo
 * mundo; por isso o script confere as regras publicadas e não grava sem elas.
 *
 * Só mostra contagens e somas: nenhum nome, nenhuma foto. Credencial: ZULIA_CLIENT_EMAIL e
 * ZULIA_PRIVATE_KEY.
 */
import { basename } from 'node:path';
import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { getSecurityRules } from 'firebase-admin/security-rules';
import { DOCUMENTO_DA_BASE } from '../server/clinicasNovas';
import { emOrdem } from '../src/utils/firestoreShapes';
import { BASE_COM_FUNCOES } from '../src/lib/estadoDaClinica';
import { abrirZulia, pediuEmulador, type AcessoZulia } from './zuliaAdmin';

type Dados = Record<string, unknown>;

/** O que sai de um documento, para onde vai e como se confere. */
interface Parte {
  rotulo: string;
  de: string;
  para: string;
  /** O que vai para a coleção nova, ou `null` se o documento não tem o campo antigo. */
  separar: (d: Dados) => Dados | null;
  /** A volta: os campos que o documento de origem recebe de novo. */
  juntar: (novo: Dados, origem: Dados) => Dados;
  /** Os campos que saem do documento de origem. */
  camposAntigos: string[];
  /** Quanto isto soma, do documento novo ou do antigo — o número que não pode mudar. */
  somar: (separado: Dados) => number;
  unidade: 'reais' | 'fotos';
}

const numero = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

const comCustoNaCaixa = (d: Dados): boolean => !!d.caixa && typeof d.caixa === 'object' && 'custo' in (d.caixa as object);

const quando = (d: Dados): string => (typeof d.updatedAt === 'string' ? d.updatedAt : new Date().toISOString());

export const PARTES: Parte[] = [
  {
    rotulo: 'Custo dos produtos',
    de: 'stock_products',
    para: 'stock_costs',
    separar: (d) =>
      'custoUnitario' in d || comCustoNaCaixa(d)
        ? {
            custoUnitario: numero(d.custoUnitario),
            ...(comCustoNaCaixa(d) ? { custoDaCaixa: numero((d.caixa as Dados).custo) } : {}),
            updatedAt: quando(d),
          }
        : null,
    juntar: (novo, origem) => ({
      custoUnitario: numero(novo.custoUnitario),
      ...(origem.caixa && 'custoDaCaixa' in novo ? { 'caixa.custo': numero(novo.custoDaCaixa) } : {}),
    }),
    camposAntigos: ['custoUnitario', 'caixa.custo'],
    somar: (s) => numero(s.custoUnitario) + numero(s.custoDaCaixa),
    unidade: 'reais',
  },
  {
    rotulo: 'Custo dos atendimentos',
    de: 'attendances',
    para: 'attendance_costs',
    separar: (d) => ('custoMateriais' in d ? { custoMateriais: numero(d.custoMateriais), updatedAt: quando(d) } : null),
    juntar: (novo) => ({ custoMateriais: numero(novo.custoMateriais) }),
    camposAntigos: ['custoMateriais'],
    somar: (s) => numero(s.custoMateriais),
    unidade: 'reais',
  },
  {
    rotulo: 'Fotos do antes e depois',
    de: 'patients',
    para: 'patient_photos',
    separar: (d) => ('angulosAntesDepois' in d ? { angulosAntesDepois: d.angulosAntesDepois, updatedAt: quando(d) } : null),
    juntar: (novo) => ({ angulosAntesDepois: novo.angulosAntesDepois ?? [] }),
    camposAntigos: ['angulosAntesDepois'],
    somar: (s) => (Array.isArray(s.angulosAntesDepois) ? s.angulosAntesDepois.length : 0),
    unidade: 'fotos',
  },
];

/** Sem a data: é o conteúdo que se compara. */
const conteudo = (d: Dados | undefined): string => {
  const { updatedAt: _quando, ...resto } = d || {};
  return JSON.stringify(emOrdem(resto));
};

export interface Situacao {
  rotulo: string;
  unidade: Parte['unidade'];
  /** Documentos que ainda têm o campo antigo. */
  antigos: number;
  /** Quantos documentos têm o dado, no lugar antigo ou no novo, e quanto somam. */
  documentos: number;
  total: number;
}

/** Como a clínica está agora: soma o novo e, onde ele falta, o antigo — que é o que o painel lê. */
export async function situacaoDaClinica(db: Firestore, clinicaId: string): Promise<Situacao[]> {
  const base = `clinicas/${clinicaId}`;
  return Promise.all(
    PARTES.map(async (parte) => {
      const [antigos, novos] = await Promise.all([
        db.collection(`${base}/${parte.de}`).get(),
        db.collection(`${base}/${parte.para}`).get(),
      ]);
      const porId = new Map<string, Dados>();
      let comCampoAntigo = 0;
      antigos.forEach((d) => {
        const separado = parte.separar(d.data());
        if (!separado) return;
        comCampoAntigo++;
        porId.set(d.id, separado);
      });
      novos.forEach((d) => porId.set(d.id, d.data()));
      const total = [...porId.values()].reduce((soma, d) => soma + parte.somar(d), 0);
      return {
        rotulo: parte.rotulo,
        unidade: parte.unidade,
        antigos: comCampoAntigo,
        documentos: porId.size,
        total: Math.round(total * 100) / 100,
      };
    })
  );
}

const mesmosTotais = (a: Situacao[], b: Situacao[]): boolean =>
  a.every((s, i) => s.total === b[i].total && s.documentos === b[i].documentos);

/** Uma ação por item, alguns por vez: rápido sem abrir centenas de transações juntas. */
async function emFila<T>(itens: T[], fazer: (item: T) => Promise<void>): Promise<void> {
  const fila = [...itens];
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      for (let item = fila.shift(); item !== undefined; item = fila.shift()) await fazer(item);
    })
  );
}

interface Copiado {
  parte: Parte;
  origem: DocumentReference;
  destino: DocumentReference;
  /** O que foi copiado no passo 1 — para saber, no 4, se alguém mexeu no meio. */
  valor: string;
}

/** Passo 1: copia o que ainda não está na coleção nova. */
async function copiar(db: Firestore, base: string): Promise<Copiado[]> {
  const copiados: Copiado[] = [];
  for (const parte of PARTES) {
    const [origens, destinos] = await Promise.all([db.collection(`${base}/${parte.de}`).get(), db.collection(`${base}/${parte.para}`).get()]);
    const prontos = new Set(destinos.docs.map((d) => d.id));
    const aCopiar = origens.docs.flatMap((d) => {
      const separado = parte.separar(d.data());
      return separado ? [{ origem: d.ref, destino: db.doc(`${base}/${parte.para}/${d.id}`), separado, id: d.id }] : [];
    });
    copiados.push(...aCopiar.map(({ origem, destino, separado }) => ({ parte, origem, destino, valor: conteudo(separado) })));
    const faltam = aCopiar.filter((c) => !prontos.has(c.id));
    for (let i = 0; i < faltam.length; i += 400) {
      const lote = db.batch();
      faltam.slice(i, i + 400).forEach((c) => lote.create(c.destino, c.separado));
      await lote.commit();
    }
  }
  return copiados;
}

/**
 * Passo 4: tira o campo antigo, um documento por transação. Se a coleção nova ainda tem o que o
 * passo 1 copiou e o antigo mudou depois (um painel aberto gravou no meio), vale o que mudou. Se a
 * nova já mudou, é o painel novo que gravou, e vale ela.
 */
async function tirarCampoAntigo(db: Firestore, base: string, copiados: Copiado[]): Promise<number> {
  const copiadoDe = new Map(copiados.map((c) => [c.origem.path, c]));
  let tirados = 0;
  for (const parte of PARTES) {
    const origens = (await db.collection(`${base}/${parte.de}`).get()).docs.filter((d) => parte.separar(d.data()));
    await emFila(origens, async ({ ref: origem }) => {
      const destino = db.doc(`${base}/${parte.para}/${origem.id}`);
      await db.runTransaction(async (tx) => {
        const [antigo, novo] = await tx.getAll(origem, destino);
        const separado = antigo.exists ? parte.separar(antigo.data()!) : null;
        if (!separado) return;
        const copiado = copiadoDe.get(origem.path)?.valor;
        const novoIntocado = copiado !== undefined && conteudo(novo.data()) === copiado;
        if (!novo.exists || (novoIntocado && conteudo(separado) !== copiado)) tx.set(destino, separado);
        const saem = parte.camposAntigos.filter((c) => c !== 'caixa.custo' || comCustoNaCaixa(antigo.data()!));
        tx.update(origem, Object.fromEntries(saem.map((c) => [c, FieldValue.delete()])));
      });
      tirados++;
    });
  }
  return tirados;
}

export interface Resultado {
  antes: Situacao[];
  depois: Situacao[];
  jaLigada: boolean;
  tirados: number;
}

/** Prepara e liga uma clínica. Lança, sem ligar, se a cópia não bater com o original. */
export async function ligarFuncoes(db: Firestore, clinicaId: string): Promise<Resultado> {
  const base = `clinicas/${clinicaId}`;
  const ref = db.doc(base);
  const clinica = await ref.get();
  if (!clinica.exists) throw new Error(`A clínica ${clinicaId} não existe.`);
  const jaLigada = Number(clinica.data()?.versaoDaBase) >= BASE_COM_FUNCOES;

  const antes = await situacaoDaClinica(db, clinicaId);
  const copiados = await copiar(db, base);
  const naCopia = await situacaoDaClinica(db, clinicaId);
  if (!mesmosTotais(antes, naCopia)) {
    throw new Error(`Clínica ${clinicaId}: a cópia não bate com o original. Nada foi ligado nem apagado.`);
  }
  if (!jaLigada) await ref.update({ versaoDaBase: BASE_COM_FUNCOES, atualizadaEm: new Date().toISOString() });
  const tirados = await tirarCampoAntigo(db, base, copiados);
  return { antes, depois: await situacaoDaClinica(db, clinicaId), jaLigada, tirados };
}

/**
 * A volta, para uma emergência: cada custo e cada foto retorna ao documento de onde saiu e some da
 * coleção nova, na mesma transação, e só no fim a clínica é desligada. No meio do caminho o painel
 * novo continua mostrando tudo, porque lê o campo antigo quando não há documento novo. O histórico
 * já registrado fica guardado. Quem já tem a função recepção ou financeiro precisa trocar antes.
 */
export async function desfazerFuncoes(db: Firestore, clinicaId: string): Promise<Omit<Resultado, 'jaLigada'>> {
  const base = `clinicas/${clinicaId}`;
  const antes = await situacaoDaClinica(db, clinicaId);
  let devolvidos = 0;
  for (const parte of PARTES) {
    const novos = (await db.collection(`${base}/${parte.para}`).get()).docs;
    await emFila(novos, async ({ ref: novoRef }) => {
      const origemRef = db.doc(`${base}/${parte.de}/${novoRef.id}`);
      const devolveu = await db.runTransaction(async (tx) => {
        const [novo, origem] = await tx.getAll(novoRef, origemRef);
        // Sem o documento de origem não há para onde devolver: fica onde está, e a conta mostra.
        if (!novo.exists || !origem.exists) return false;
        tx.update(origemRef, parte.juntar(novo.data()!, origem.data()!));
        tx.delete(novoRef);
        return true;
      });
      if (devolveu) devolvidos++;
    });
  }
  const depois = await situacaoDaClinica(db, clinicaId);
  if (!mesmosTotais(antes, depois)) {
    throw new Error(`Clínica ${clinicaId}: os totais não batem depois da volta. Ela continua ligada; confira antes de seguir.`);
  }
  await db.doc(base).update({ versaoDaBase: FieldValue.delete(), atualizadaEm: new Date().toISOString() });
  return { antes, depois, tirados: devolvidos };
}

/**
 * As clínicas que existem. `listDocuments` traria também as que foram apagadas e deixaram algum
 * documento solto para trás — os testes antigos, por exemplo —, e nelas não há o que ligar.
 */
export const clinicasQueExistem = async (db: Firestore): Promise<string[]> =>
  (await db.collection('clinicas').select().get()).docs.map((d) => d.id);

/** As regras publicadas já conhecem as coleções novas? No emulador valem as do disco. */
async function regrasProntas(zulia: AcessoZulia): Promise<boolean> {
  if (zulia.emulador) return true;
  const publicadas = await getSecurityRules(zulia.app).getFirestoreRuleset();
  const texto = publicadas.source.map((f) => f.content).join('\n');
  return ['stock_costs', 'attendance_costs', 'patient_photos', 'audit_log', 'basePreparada'].every((nome) => texto.includes(nome));
}

const valor = (s: Situacao): string =>
  s.unidade === 'reais' ? s.total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : `${s.total} ângulo(s)`;

async function main() {
  const gravar = process.argv.includes('--gravar');
  const desfazer = process.argv.includes('--desfazer');
  if (gravar && desfazer) throw new Error('Escolha um: --gravar ou --desfazer.');
  const i = process.argv.indexOf('--id');
  const so = i >= 0 ? process.argv[i + 1] : undefined;
  if (pediuEmulador() === process.argv.includes('--producao')) {
    throw new Error('Diga onde: --emulador ou --producao.');
  }
  const zulia = abrirZulia({ emulador: pediuEmulador() });
  try {
    if (gravar && !(await regrasProntas(zulia))) {
      throw new Error('As regras novas ainda não estão publicadas neste projeto. Publique-as antes de ligar.');
    }
    const ids = so ? [so] : await clinicasQueExistem(zulia.db);
    console.log(`${zulia.config.projectId}: ${ids.length} clínica(s)${gravar ? '' : desfazer ? ' — DESFAZENDO' : ' — ENSAIO, nada é gravado'}\n`);
    // Antes de tudo: uma clínica que nascesse agora não pode nascer na versão que está saindo.
    if (desfazer && !so) await zulia.db.doc(DOCUMENTO_DA_BASE).set({ versao: 1 }, { merge: true });
    let diferencas = 0;
    for (const id of ids) {
      console.log(`Clínica ${id}`);
      if (desfazer) {
        const r = await desfazerFuncoes(zulia.db, id);
        r.depois.forEach((s) => console.log(`  ok    ${s.rotulo.padEnd(26)} ${s.documentos} registro(s), ${valor(s)}`));
        console.log(`  desligada; ${r.tirados} registro(s) devolvido(s)`);
        continue;
      }
      if (!gravar) {
        const versao = Number((await zulia.db.doc(`clinicas/${id}`).get()).data()?.versaoDaBase) || 1;
        console.log(versao >= BASE_COM_FUNCOES ? '  já ligada' : '  ainda não ligada');
        (await situacaoDaClinica(zulia.db, id)).forEach((s) =>
          console.log(`  ${s.rotulo.padEnd(26)} ${s.documentos} registro(s), ${valor(s)}; ${s.antigos} a mover`)
        );
        continue;
      }
      const r = await ligarFuncoes(zulia.db, id);
      r.antes.forEach((antes, k) => {
        const depois = r.depois[k];
        const certo = antes.total === depois.total && antes.documentos === depois.documentos && depois.antigos === 0;
        if (!certo) diferencas++;
        console.log(
          `  ${certo ? 'ok   ' : 'DIFERE'} ${antes.rotulo.padEnd(26)} antes ${antes.documentos} registro(s), ${valor(antes)}; ` +
            `depois ${depois.documentos}, ${valor(depois)}; campo antigo em ${depois.antigos}`
        );
      });
      console.log(`  ${r.jaLigada ? 'já estava ligada' : 'ligada agora'}; ${r.tirados} registro(s) movido(s)`);
    }
    // Todas prontas: as clínicas que nascerem daqui em diante já nascem assim.
    if (gravar && !so) await zulia.db.doc(DOCUMENTO_DA_BASE).set({ versao: BASE_COM_FUNCOES }, { merge: true });
    if (diferencas) {
      console.log(`\n${diferencas} diferença(s). Se alguém usou o painel durante a troca, rode o ensaio de novo e compare.`);
      process.exitCode = 1;
    }
  } finally {
    await zulia.encerrar();
  }
}

// Só como programa, e pelo nome inteiro: `verificar-ligar-funcoes.ts` também termina assim, e importar
// este arquivo não pode abrir banco nenhum.
if (process.argv[1] && basename(process.argv[1]) === 'ligar-funcoes.ts') {
  main().catch((e) => {
    console.error(`\nParou: ${(e as Error).message}`);
    process.exitCode = 1;
  });
}
