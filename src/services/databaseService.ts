import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  getDoc,
  getDocFromServer,
  getDocFromCache,
  increment,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  onSnapshot,
  query,
  orderBy,
  limit,
  where,
  writeBatch,
  runTransaction,
  arrayUnion,
  type QuerySnapshot,
  type Query,
  type DocumentReference,
  type Transaction,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
// Todo caminho do banco passa por aqui: dentro da clínica do login, ou na raiz no modo legado.
import { colecao as colecaoDaClinica, documento as documentoDaClinica, documentoDaPlataforma } from '../lib/clinicaAtual';
import { cabeMaisUm, ErroDeLimiteDoPlano, usoDe, type UsoDaClinica } from '../utils/planos';
import { subscribeShared } from './sharedSubscription';
import { removerDoGoogleAgenda } from './googleAgenda';
import { excluirDocumentosDaPaciente } from './documentosDaClinica';
import { comoEstava, registrarNoHistorico } from './historico';
import {
  entradaDaConfirmacao,
  entradaDaEdicaoDoOrcamento,
  entradaDaEdicaoDoRecibo,
  entradaDaExclusaoDaFicha,
  entradaDaExclusaoDoAtendimento,
  entradaDaRemarcacao,
  entradaDaRespostaDaCliente,
  entradaDaSubstituicao,
  entradaDoAtendimento,
  entradaDoCadastro,
  entradaDoComprovante,
  entradaDoDesfechoDoOrcamento,
  entradaDoOrcamento,
  entradaDoRecibo,
  entradaDosAjustes,
} from '../utils/historico';
import {
  Procedure,
  ClinicProfile,
  DocumentoDaClinica,
  AnamnesisQuestion,
  AnamnesisTemplate,
  Attendance,
  AppointmentLink,
  AppointmentLinkResposta,
  Patient,
  SessionPlan,
  AnamnesisRecord,
  Quote,
  QuoteDraft,
  QuoteStoredStatus,
  QuoteComprovante,
  QuoteRecebimento,
  Recibo,
  ReciboDraft,
  EspelhoDosMapas,
  MapaDeAreasPublico,
  VistaDoMapa,
  ConsentTermSection,
  EvaluationTemplate,
  EvaluationRecord,
  FotoDaSessao,
  GrupoDePerguntasExtra,
  MaterialUsado,
  ProdutoDeEstoque,
  ConsumoPadrao,
  MateriaisDoAtendimento,
  CustoDoOrcamento,
  SimulacaoDeCusto,
  LoteDeEstoque,
  PedidoDeCompra,
  TipoDeProduto,
} from '../types';
import {
  ehParcelado,
  formatQuoteNumber,
  progressoDoParcelamento,
  statusAntesDoDesfecho,
} from '../utils/quoteCalc';
import { clonarItens, normalizarQuote } from '../utils/quoteFactory';
import { normalizarRecibo } from '../utils/recibos';
import { normalizarSimulacao } from '../utils/simulacaoDeCusto';
import { normalizarLote, normalizarPedido, planejarBaixa } from '../utils/lotes';
import { SAMPLE_PROCEDURES, DEFAULT_CLINIC_PROFILE } from '../data/initialData';
import { PROCEDIMENTOS_DE_EXEMPLO } from '../data/exemplosZulia';
import { ehZulia } from '../lib/projetoFirebase';
import {
  baseComFuncoes,
  definirClinicaAtual,
  definirPapelAtual,
  definirVersaoDaBase,
  posso,
} from '../lib/estadoDaClinica';
import { downscaleDataUrl, estimateFirestoreDocBytes, FIRESTORE_DOC_SAFE_BYTES } from '../utils/imageCompressor';
import { subirImagem, subirImagemOuManter } from './imageStorage';
import { isLaserCategory } from '../utils/templateMatching';
import { fotosDaSessao, MIGRACAO_AVALIACAO, planejarMigracao } from '../utils/evaluations';
import { mesmoConteudo, paraArray } from '../utils/firestoreShapes';
import { ehDaEquipe, uidsDaEquipe } from '../utils/equipe';
import type { Papel, Permissao } from '../utils/funcoes';
import { nomeDosProcedimentos } from '../utils/attendances';
import {
  efeitoDaResposta,
  montarSnapshotDoLink,
  primeiroNomeDe,
  respostaParaGravar,
  situacaoDoLink,
} from '../utils/agendamentoLink';
import { ROTULOS_DA_FICHA, TipoDeFicha } from '../utils/fichasClinicas';
import { minutosDoHHMM } from '../utils/agenda';
import {
  deslocarHora,
  membrosDaVisita,
  novoGrupoId,
  visitaComoUmAtendimento,
} from '../utils/visitas';
import {
  ehAvaliacao,
  focosDe,
  focosDoProcedimento,
  limparCamposDaAvaliacao,
  PROCEDIMENTO_AVALIACAO_ID,
  procedimentoAvaliacaoPadrao,
} from '../utils/procedimentoAvaliacao';
import {
  MIGRACAO_AVALIACAO_VIRA_RELATORIO,
  paraAtendimentoNovo,
  planejarMigracaoDaAvaliacao,
} from '../utils/migracaoDaAvaliacao';
import { AtualizacaoDaJuncao, ColecaoDaPaciente, DocumentoInterno } from '../utils/juncaoDePacientes';
import type { DocumentoDoArquivo } from '../utils/arquivoDePacientes';
import { caixaLida, linhasSemValor } from '../utils/estoque';
import {
  montarMapasPublicos,
  desserializarAreas,
  desserializarAreasDoMapa,
  desserializarVistas,
  serializarAreasDoMapa,
  serializarDesenhos,
  LASER_MANEQUIM_MAX_LADO,
} from '../utils/laserAreas';
import {
  DEFAULT_GENERAL_QUESTIONS,
  DEFAULT_PROCEDURE_TEMPLATES,
  SAMPLE_PATIENTS,
  SAMPLE_ANAMNESIS_RECORDS,
  LASER_HEALTH_QUESTIONS,
} from '../data/anamnesisInitialData';
import { gravarLocal, lerLocal } from '../lib/estadoDaClinica';

const PROCEDURES_COLLECTION = 'procedures';
const CLINIC_SETTINGS_COLLECTION = 'clinic_settings';
const CLINIC_SETTINGS_DOC_ID = 'main_profile';
// Espelho público do perfil da clínica. O documento principal guarda os vínculos de login
// (e-mail/uid/isAdmin) de cada profissional e por isso exige autenticação — mas a paciente que
// abre o link da ficha não tem login, e sem nome/telefone/endereço a página não tem como se
// identificar nem gerar o botão de WhatsApp. Este documento carrega só o que é publicável.
const CLINIC_PUBLIC_PROFILE_DOC_ID = 'public_profile';
// O procedimento fixo "Avaliação" — fora da coleção `procedures`, para não contar no limite do
// plano gratuito e existir em toda clínica sem precisar ser criado. Ver `utils/procedimentoAvaliacao.ts`.
const PROCEDIMENTO_AVALIACAO_DOC_ID = 'procedimento_avaliacao';

const ANAMNESIS_GENERAL_QUESTIONS_COLLECTION = 'anamnesis_general_questions';
const ANAMNESIS_TEMPLATES_COLLECTION = 'anamnesis_templates';
const PATIENTS_COLLECTION = 'patients';
const ANAMNESIS_RECORDS_COLLECTION = 'anamnesis_records';

const QUOTES_COLLECTION = 'quotes';
const COUNTERS_COLLECTION = 'counters';
// Notas de recibo de pagamento. Ao contrário de `quotes`, só a equipe lê: levam o CPF da cliente,
// e ela recebe o PDF, não um link.
const RECEIPTS_COLLECTION = 'receipts';

const ATTENDANCES_COLLECTION = 'attendances';
const SESSION_PLANS_COLLECTION = 'session_plans';
/**
 * O espelho público de cada agendamento compartilhado com a paciente — ver `AppointmentLink`.
 * É a **primeira** coleção da agenda aberta a quem não tem login; as regras liberam a leitura só
 * por id (`get`, nunca `list`) e a escrita só do campo da resposta.
 */
const APPOINTMENT_LINKS_COLLECTION = 'appointment_links';

// Fichas de avaliação — o que a profissional avalia ANTES do procedimento. Ao contrário de
// `patients` e `anamnesis_records`, estas três exigem login nas regras: a paciente preenche a
// própria anamnese sem conta, mas nunca enxerga avaliação nenhuma.
const EVALUATION_TEMPLATES_COLLECTION = 'evaluation_templates';
const EVALUATION_GENERAL_QUESTIONS_COLLECTION = 'evaluation_general_questions';
// Id próprio por avaliação emitida; as antigas, de quando havia uma por visita, têm o do atendimento.
const EVALUATION_RECORDS_COLLECTION = 'evaluation_records';

// Acompanhamento — o registro DEPOIS de cada atendimento. Mesmo formato e mesmas regras da
// avaliação, em coleções próprias: o acompanhamento de uma visita tem o id dela, e dividir a
// coleção com a avaliação faria ele colidir com a avaliação antiga da mesma visita.
const FOLLOWUP_TEMPLATES_COLLECTION = 'followup_templates';
const FOLLOWUP_GENERAL_QUESTIONS_COLLECTION = 'followup_general_questions';
const FOLLOWUP_RECORDS_COLLECTION = 'followup_records';

// Estoque: os produtos com custo e valor repassado, o consumo padrão de cada procedimento e os
// materiais usados em cada atendimento. Tudo interno da equipe — custo e margem nunca vão para
// documento que a paciente consiga ler.
const STOCK_PRODUCTS_COLLECTION = 'stock_products';
// Um documento por procedimento, com o id dele.
const PROCEDURE_CONSUMPTION_COLLECTION = 'procedure_consumption';
// Um documento por atendimento, com o id dele.
/** Os contratos, garantias e termos das clientes (ver `services/documentosDaClinica.ts`). */
const DOCUMENTS_COLLECTION = 'documents';
const ATTENDANCE_MATERIALS_COLLECTION = 'attendance_materials';
// Custo estimado de material de cada orçamento, com o id dele. Fica fora de `quotes` de
// propósito: aquela coleção é pública pelo link da cliente, e custo e margem não podem ir junto.
const QUOTE_COSTS_COLLECTION = 'quote_costs';
// Simulações de custo de material, do Financeiro. Cada uma guarda quem a criou (`criadoPorUid`):
// a profissional lê só as dela, a administradora todas — na Zulia, as regras conferem isso.
const COST_SIMULATIONS_COLLECTION = 'cost_simulations';
// Estoque com lotes: cada compra vira lotes com saldo; o mínimo de cada tipo de produto; os
// pedidos de compra, com o anexo no Storage.
const STOCK_LOTS_COLLECTION = 'stock_lots';
const STOCK_TYPES_COLLECTION = 'stock_types';
const PURCHASE_ORDERS_COLLECTION = 'purchase_orders';

// O que nem toda função da equipe pode ver mora fora do documento que todas leem: o banco não
// esconde um campo só. Com a base preparada (`baseComFuncoes`), o custo sai do produto e do
// atendimento, e as fotos de antes e depois saem do cadastro — cada um para um documento com o
// mesmo id. Aqui se separa na gravação e se junta na leitura: as telas veem os tipos de sempre.
const STOCK_COSTS_COLLECTION = 'stock_costs';
const ATTENDANCE_COSTS_COLLECTION = 'attendance_costs';
const PATIENT_PHOTOS_COLLECTION = 'patient_photos';

/** As coleções de cada tipo de ficha clínica. Ver `utils/fichasClinicas.ts`. */
const COLECOES_DA_FICHA: Record<
  TipoDeFicha,
  { modelos: string; gerais: string; registros: string }
> = {
  avaliacao: {
    modelos: EVALUATION_TEMPLATES_COLLECTION,
    gerais: EVALUATION_GENERAL_QUESTIONS_COLLECTION,
    registros: EVALUATION_RECORDS_COLLECTION,
  },
  acompanhamento: {
    modelos: FOLLOWUP_TEMPLATES_COLLECTION,
    gerais: FOLLOWUP_GENERAL_QUESTIONS_COLLECTION,
    registros: FOLLOWUP_RECORDS_COLLECTION,
  },
};

// Marcador das migrações que valem para a clínica inteira (e não para uma ficha só, como
// `AnamnesisTemplate.migracoesAplicadas`). Mora no banco, e não no localStorage, porque a
// pergunta que ele responde é sobre a clínica: uma marca local faria a migração rodar de novo em
// cada aparelho novo e ressuscitar o que a equipe tivesse apagado de propósito.
const MIGRATIONS_DOC_ID = 'migrations';

/**
 * Deeply removes undefined values so Firestore never throws 'Unsupported field value: undefined'
 */
function cleanForFirestore<T extends Record<string, any>>(obj: T): T {
  const cleaned: any = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      if (Array.isArray(value)) {
        cleaned[key] = value.map((item) =>
          item !== null && typeof item === 'object' && !(item instanceof Date)
            ? cleanForFirestore(item)
            : item
        );
      } else if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
        cleaned[key] = cleanForFirestore(value);
      } else {
        cleaned[key] = value;
      }
    }
  }
  return cleaned;
}

/**
 * Põe uma ficha-modelo lida do banco numa forma em que as telas possam confiar.
 *
 * Uma única ficha com um campo torto apagava o app inteiro: sem `procedimentoNome`, a ordenação
 * alfabética lançava em `localeCompare`; com `perguntasEspecificas` em forma de mapa, o
 * preenchimento lançava no `.map`. Nos dois casos a tela ficava branca, sem nada que indicasse
 * qual ficha era a culpada.
 */
function normalizarTemplateLido(tpl: AnamnesisTemplate): AnamnesisTemplate {
  const bruto = tpl as unknown as Record<string, unknown>;
  return {
    ...tpl,
    procedimentoNome: typeof tpl.procedimentoNome === 'string' ? tpl.procedimentoNome : '',
    categoria: normalizeLaserCategory(tpl.categoria),
    perguntasEspecificas: paraArray<AnamnesisQuestion>(bruto.perguntasEspecificas),
    ...(bruto.termoConsentimentoSecoes !== undefined
      ? { termoConsentimentoSecoes: paraArray<ConsentTermSection>(bruto.termoConsentimentoSecoes) }
      : {}),
  };
}

/**
 * Tempo máximo que esperamos o servidor confirmar uma gravação antes de admitir que ela não foi
 * gravada.
 */
const SERVER_ACK_TIMEOUT_MS = 20000;

/**
 * Espera a confirmação do SERVIDOR para uma gravação, com prazo.
 *
 * O SDK do Firestore aplica toda escrita no cache local antes de falar com o servidor. Quando o
 * servidor recusa — cota diária do projeto esgotada é o caso mais comum aqui — o SDK trata o erro
 * como temporário e deixa a escrita na fila: a promise do `setDoc` simplesmente nunca resolve.
 * Para quem está na tela isso é indistinguível de ter salvo, porque o valor novo aparece na hora e
 * só some quando o listener ressincroniza (ou no próximo F5). Este prazo transforma esse silêncio
 * numa mensagem que diz o que aconteceu e o que fazer.
 */
// ==========================================
// CONTADORES DE USO E LIMITES DO PLANO (ver src/utils/planos.ts e zulia/firestore.rules)
// ==========================================

type ColecaoContada = 'patients' | 'procedures';

const CONTADORES: Record<ColecaoContada, { contador: keyof UsoDaClinica; ultimo: string }> = {
  patients: { contador: 'clientes', ultimo: 'ultimoCliente' },
  procedures: { contador: 'procedimentos', ultimo: 'ultimoProcedimento' },
};

const codigoDoErro = (erro: unknown): string => String((erro as { code?: string })?.code || '');

/** O cadastro está no cache deste aparelho? O painel assina a coleção inteira, então quase sempre. */
async function estaNoCache(ref: DocumentReference): Promise<boolean> {
  try {
    return (await getDocFromCache(ref)).exists();
  } catch {
    return false; // fora do cache
  }
}

/** O cadastro existe no servidor? `null`: não deu para saber (sem rede). */
async function existeNoServidor(ref: DocumentReference): Promise<boolean | null> {
  try {
    return (await getDocFromServer(ref)).exists();
  } catch {
    return null;
  }
}

/**
 * O cadastro já existe? Primeiro no cache, depois no servidor. `null`: não deu para saber (sem
 * rede e fora do cache).
 */
async function cadastroJaExiste(ref: DocumentReference): Promise<boolean | null> {
  return (await estaNoCache(ref)) || existeNoServidor(ref);
}

type SituacaoDaClinica = { plano: unknown; uso: UsoDaClinica } | null;

/** O plano e o uso da clínica, ou `null` sem documento da clínica (legado) ou sem como ler. */
async function planoEUsoDaClinica(): Promise<SituacaoDaClinica> {
  const ref = documentoDaPlataforma();
  if (!ref) return null;
  try {
    const snap = await getDoc(ref);
    return { plano: snap.data()?.plano, uso: usoDe(snap.data()) };
  } catch {
    return null;
  }
}

/** A mudança do contador da clínica, para ir no mesmo lote do cadastro que nasce (+1) ou some (-1). */
function mudancaDoContador(colecao: ColecaoContada, id: string, delta: 1 | -1): Record<string, unknown> {
  const { contador, ultimo } = CONTADORES[colecao];
  return { [`uso.${contador}`]: increment(delta), [`uso.${ultimo}`]: id };
}

/**
 * Põe no lote a criação de um cadastro contado (paciente ou procedimento) e o contador da
 * clínica. Antes, confere o limite do plano: lança `ErroDeLimiteDoPlano` se não couber.
 * Devolve `false` quando a clínica não conta (modo legado), e aí o lote leva só o cadastro.
 *
 * `situacaoJaLida`: o plano e o uso, se quem chamou já os leu — para não ler duas vezes.
 */
async function criarContado(
  lote: WriteBatch,
  colecao: ColecaoContada,
  id: string,
  dados: Record<string, unknown>,
  situacaoJaLida?: SituacaoDaClinica
): Promise<boolean> {
  const ref = documentoDaClinica(colecao, id);
  const clinica = documentoDaPlataforma();
  lote.set(ref, dados, { merge: true });
  if (!clinica) return false;
  const situacao = situacaoJaLida !== undefined ? situacaoJaLida : await planoEUsoDaClinica();
  if (situacao && !cabeMaisUm(situacao.plano, CONTADORES[colecao].contador, situacao.uso)) {
    throw new ErroDeLimiteDoPlano(CONTADORES[colecao].contador);
  }
  lote.update(clinica, mudancaDoContador(colecao, id, 1));
  return true;
}

/**
 * Grava um cadastro contado. Se ele já existe, é uma edição comum. Se é novo, o contador da clínica
 * sobe no mesmo lote — no plano gratuito, as regras recusam a criação sem ele ou além do limite.
 *
 * No plano completo o contador não é exigido: se algo nele for recusado, o cadastro é gravado
 * sozinho, para nunca travar quem paga (o uso é recontado quando o plano muda). Sem saber se o
 * cadastro existe (sem rede e fora do cache), o completo grava sem contador.
 *
 * Cada leitura aqui é uma ida ao servidor antes de gravar, e na internet ruim da recepção cada uma
 * pesa. Por isso: fora do cache, a pergunta "já existe?" e o plano são lidos juntos, e não um
 * depois do outro; e com `novo` (o id acabou de nascer nesta tela) nem se pergunta.
 */
async function gravarCadastroContado(
  colecao: ColecaoContada,
  id: string,
  dados: Record<string, unknown>,
  {
    confirmar = (g) => g,
    novo = false,
    acompanhar,
  }: {
    confirmar?: <T>(gravacao: Promise<T>) => Promise<T>;
    /** Quem chamou acabou de criar o id: o cadastro não pode existir no servidor. */
    novo?: boolean;
    /** O que vai no mesmo lote do cadastro (o histórico, as fotos), sabendo se ele nasceu agora. */
    acompanhar?: (lote: WriteBatch, nasceu: boolean) => void;
  } = {}
): Promise<void> {
  const ref = documentoDaClinica(colecao, id);
  const gravarSo = (nasceu = false) => {
    const lote = writeBatch(db);
    lote.set(ref, dados, { merge: true });
    acompanhar?.(lote, nasceu);
    return confirmar(lote.commit());
  };
  if (!documentoDaPlataforma()) return gravarSo();
  // Uma tentativa anterior que não chegou ao servidor deixa o cadastro no cache: aí é edição.
  if (await estaNoCache(ref)) return gravarSo();
  const [existe, situacao] = await Promise.all([
    novo ? false : existeNoServidor(ref),
    planoEUsoDaClinica(),
  ]);
  if (existe) return gravarSo();
  const completo = situacao?.plano === 'completo';
  if (existe === null && completo) return gravarSo();
  const lote = writeBatch(db);
  await criarContado(lote, colecao, id, dados, situacao);
  acompanhar?.(lote, true);
  try {
    await confirmar(lote.commit());
  } catch (erro) {
    if (codigoDoErro(erro) !== 'permission-denied') throw erro;
    if (completo) return gravarSo(true);
    // No gratuito, a recusa é o limite (outro aparelho criou ao mesmo tempo, por exemplo).
    throw new ErroDeLimiteDoPlano(CONTADORES[colecao].contador);
  }
}

/**
 * Lança `ErroDeLimiteDoPlano` se o cadastro é novo e não cabe no plano. Só um aviso antecipado
 * (antes de subir fotos, por exemplo): quem confere de verdade é `gravarCadastroContado` e as regras.
 */
async function conferirVagaParaNovo(colecao: ColecaoContada, id: string): Promise<void> {
  if (!documentoDaPlataforma()) return;
  if ((await cadastroJaExiste(documentoDaClinica(colecao, id))) !== false) return;
  const situacao = await planoEUsoDaClinica();
  if (situacao && !cabeMaisUm(situacao.plano, CONTADORES[colecao].contador, situacao.uso)) {
    throw new ErroDeLimiteDoPlano(CONTADORES[colecao].contador);
  }
}

/** Põe no lote a exclusão de um cadastro contado e a descida do contador da clínica. */
function excluirContado(lote: WriteBatch, colecao: ColecaoContada, id: string): void {
  lote.delete(documentoDaClinica(colecao, id));
  const clinica = documentoDaPlataforma();
  if (clinica) lote.update(clinica, mudancaDoContador(colecao, id, -1));
}

/**
 * Exclui um cadastro contado, com o contador. Se o contador for recusado, exclui sem ele: excluir
 * nunca pode travar (o uso fica maior do que o real até ser recontado).
 */
async function excluirCadastroContado(
  colecao: ColecaoContada,
  id: string,
  confirmar: <T>(gravacao: Promise<T>) => Promise<T> = (g) => g,
  /** O que vai no mesmo lote da exclusão (o histórico, as fotos). */
  acompanhar?: (lote: WriteBatch) => void
): Promise<void> {
  const ref = documentoDaClinica(colecao, id);
  const excluirSo = async () => {
    const so = writeBatch(db);
    so.delete(ref);
    acompanhar?.(so);
    await confirmar(so.commit());
  };
  if (!documentoDaPlataforma()) return excluirSo();
  const lote = writeBatch(db);
  excluirContado(lote, colecao, id);
  acompanhar?.(lote);
  try {
    await confirmar(lote.commit());
  } catch (erro) {
    if (codigoDoErro(erro) !== 'permission-denied') throw erro;
    await excluirSo();
  }
}

/**
 * A assinatura de uma coleção que a função do login não alcança: responde vazio e não pergunta ao
 * banco, que recusaria. Devolve `null` quando ele alcança — e aí a assinatura de verdade começa.
 */
const semAcesso = <T,>(permissao: Permissao, onUpdate: (vazio: T[]) => void): (() => void) | null => {
  if (posso(permissao)) return null;
  onUpdate([]);
  return () => {};
};

/** Os documentos de uma coleção, por id. */
type DocumentosPorId = Map<string, Record<string, unknown>>;

const porId = (snapshot: QuerySnapshot): DocumentosPorId => {
  const mapa: DocumentosPorId = new Map();
  snapshot.forEach((d) => mapa.set(d.id, d.data() as Record<string, unknown>));
  return mapa;
};

const SEM_COMPLEMENTO: DocumentosPorId = new Map();

/**
 * Assina uma consulta junto com a coleção que guarda a parte reservada dela (custo, fotos). Só
 * entrega depois que as duas chegaram: um produto que aparecesse antes do custo seria salvo com
 * custo zero. Quem não alcança a parte reservada (`complemento` nulo) recebe o mapa vazio na hora.
 */
function assinarComComplemento(
  consulta: Query,
  complemento: string | null,
  aoMudar: (snapshot: QuerySnapshot, complementos: DocumentosPorId) => void,
  aoFalhar: (erro: Error) => void
): () => void {
  let principal: QuerySnapshot | null = null;
  let complementos: DocumentosPorId | null = complemento ? null : SEM_COMPLEMENTO;
  const entregar = () => {
    if (principal && complementos) aoMudar(principal, complementos);
  };
  const paradas = [
    onSnapshot(
      consulta,
      (snapshot) => {
        principal = snapshot;
        entregar();
      },
      aoFalhar
    ),
  ];
  if (complemento) {
    paradas.push(
      onSnapshot(
        colecaoDaClinica(complemento),
        (snapshot) => {
          complementos = porId(snapshot);
          entregar();
        },
        aoFalhar
      )
    );
  }
  return () => paradas.forEach((parar) => parar());
}

async function comConfirmacaoDoServidor<T>(gravacao: Promise<T>, oQue: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            `O servidor não confirmou o salvamento ${oQue} em ${SERVER_ACK_TIMEOUT_MS / 1000} ` +
              `segundos, então a alteração pode não ter sido gravada — recarregue a página para ` +
              `conferir. ` +
              // A cota gratuita com teto é a do banco antigo da La Vie. O da plataforma é pago
              // por uso e não tem teto: lá, a causa é a conexão.
              (ehZulia
                ? `Verifique a conexão com a internet e tente de novo.`
                : `Verifique a conexão; se a internet estiver boa, é quase certo que a cota ` +
                  `diária gratuita do banco de dados (Firebase) se esgotou, e ela se renova ` +
                  `sozinha no começo do dia.`)
          )
        ),
      SERVER_ACK_TIMEOUT_MS
    );
  });

  try {
    return await Promise.race([gravacao, prazo]);
  } catch (err) {
    // Quando o servidor responde a recusa em vez de engolir a escrita, o motivo vem no código.
    if ((err as { code?: string })?.code === 'resource-exhausted') {
      throw new Error(
        `A cota diária gratuita do banco de dados (Firebase) se esgotou, então o salvamento ` +
          `${oQue} foi recusado. A cota se renova sozinha no começo do dia.`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * O documento foi para o arquivo junto com a paciente — ver `MarcaDeArquivo`. As listas da
 * plataforma não o enxergam: a assinatura de cada coleção o deixa de fora, e quem o lê é só a
 * página da paciente dentro do arquivo (`subscribeToDocumentosDoArquivo`).
 *
 * O filtro é aqui, no cliente, e não na consulta: `where('arquivadoEm', '==', null)` não acha o
 * documento que nunca teve o campo — que é quase todos.
 */
const estaNoArquivo = (docSnap: { data: () => Record<string, unknown> | undefined }): boolean =>
  !!docSnap.data()?.arquivadoEm;

let quotaExhaustedSession = false;

/**
 * Detecta se o erro decorre do esgotamento da cota diária gratuita do Firestore
 * (ex: 'Free daily read units per project (free tier database)') ou cliente offline.
 */
export function isQuotaOrOfflineError(error: unknown): boolean {
  if (!error) return false;
  const msg = (error as { message?: string }).message || String(error);
  const code = (error as { code?: string }).code;
  const isQuota = (
    code === 'resource-exhausted' ||
    msg.toLowerCase().includes('quota') ||
    msg.toLowerCase().includes('resource_exhausted') ||
    msg.toLowerCase().includes('offline')
  );
  if (isQuota) {
    quotaExhaustedSession = true;
  }
  return isQuota;
}

/**
 * Responde "esta coleção está vazia?" com uma leitura confirmada pelo SERVIDOR, ou `null` quando
 * não foi possível confirmar.
 *
 * Por que não dá para usar `getDocs` aqui: o app roda com `persistentLocalCache`, e nesse modo
 * uma leitura feita offline NÃO falha — ela é resolvida pelo cache. Num navegador de cache frio
 * (primeira visita, dados do site limpos, aba anônima) o resultado é um snapshot vazio
 * indistinguível de uma coleção realmente vazia. Quem chama usa essa resposta para decidir se
 * popula a coleção com os dados padrão, o que sobrescreve o que a clínica editou; e como o SDK
 * enfileira escritas feitas offline, o estrago só aparecia no servidor minutos depois, quando a
 * conexão voltava. Semear é destrutivo: na dúvida (`null`), não se escreve nada.
 */
async function colecaoVaziaNoServidor(nomeColecao: string): Promise<boolean | null> {
  try {
    const snap = await getDocsFromServer(query(colecaoDaClinica(nomeColecao), limit(1)));
    return snap.empty;
  } catch (err) {
    // 'unavailable' é o código que o SDK usa quando a leitura forçada no servidor não sai por
    // falta de rede — esperado, e exatamente o caso que esta função existe para detectar.
    const semRede = (err as { code?: string })?.code === 'unavailable';
    if (semRede || isQuotaOrOfflineError(err)) {
      console.warn(`Sem confirmação do servidor sobre "${nomeColecao}" — carga inicial adiada.`);
    } else {
      console.error(`Erro ao consultar "${nomeColecao}" no servidor; carga inicial adiada:`, err);
    }
    return null;
  }
}

/**
 * Replace all procedures in Firestore with the current official catalog from PDF.
 */
export async function replaceAllProceduresWithOfficialPdfCatalog(): Promise<void> {
  // O catálogo e o perfil "oficiais" são os da La Vie: na Zulia nunca são gravados em clínica
  // nenhuma (nem a própria La Vie, que já tem os dela).
  if (ehZulia) throw new Error('O catálogo oficial da La Vie não existe na plataforma.');
  try {
    console.log('Synchronizing official PDF catalog to Firebase Firestore...');
    // 1. Delete existing procedures
    const procSnapshot = await getDocs(colecaoDaClinica(PROCEDURES_COLLECTION));
    const deleteBatch = writeBatch(db);
    procSnapshot.forEach((docSnap) => {
      deleteBatch.delete(docSnap.ref);
    });
    await deleteBatch.commit();

    // 2. Insert all 34 procedures from PDF
    const insertBatch = writeBatch(db);
    for (const proc of SAMPLE_PROCEDURES) {
      const docRef = documentoDaClinica(PROCEDURES_COLLECTION, proc.id);
      insertBatch.set(docRef, cleanForFirestore({
        ...proc,
        updatedAt: new Date().toISOString(),
      }));
    }
    await insertBatch.commit();

    // 3. Update clinic profile for Dra. Karoline Ferreira
    const clinicRef = documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_SETTINGS_DOC_ID);
    await setDoc(clinicRef, cleanForFirestore({
      ...DEFAULT_CLINIC_PROFILE,
      updatedAt: new Date().toISOString(),
    }));

    console.log('Firestore replaced with official PDF procedures successfully.');
  } catch (err) {
    if (isQuotaOrOfflineError(err)) {
      console.warn('Error replacing procedures in Firestore (quota/offline):', err);
    } else {
      console.error('Error replacing procedures in Firestore:', err);
    }
    throw err;
  }
}

/**
 * Initialize Firestore with default clinic profile and procedures if empty or outdated.
 */
export async function seedInitialDataIfEmpty(): Promise<void> {
  if (quotaExhaustedSession) return;

  // Só uma leitura confirmada pelo servidor autoriza escrever aqui — ver colecaoVaziaNoServidor.
  const colecaoVazia = await colecaoVaziaNoServidor(PROCEDURES_COLLECTION);
  if (colecaoVazia === null) return;

  if (ehZulia) {
    // Clínica nova da Zulia: só os 2 procedimentos genéricos de exemplo. Nunca o catálogo nem o
    // perfil da La Vie — o perfil nasce com a clínica (`scripts/criar-clinica.ts`).
    if (!colecaoVazia) return;
    try {
      // Um de cada vez, cada um com o contador: no plano gratuito, os 2 exemplos ocupam as vagas.
      for (const proc of PROCEDIMENTOS_DE_EXEMPLO) {
        await gravarCadastroContado(
          'procedures',
          proc.id,
          cleanForFirestore({ ...proc, updatedAt: new Date().toISOString() })
        );
      }
    } catch (err) {
      console.warn('Não foi possível gravar os procedimentos de exemplo:', err);
    }
    return;
  }

  try {
    const [proc1, proc2] = colecaoVazia
      ? [null, null]
      : await Promise.all([
          getDocFromServer(documentoDaClinica(PROCEDURES_COLLECTION, 'proc-1')),
          getDocFromServer(documentoDaClinica(PROCEDURES_COLLECTION, 'proc-2')),
        ]);
    const hasOldTemplate = !!proc1?.exists() || !!proc2?.exists();

    if (colecaoVazia) {
      console.log('Seeding official PDF catalog to Firebase Firestore...');
      await replaceAllProceduresWithOfficialPdfCatalog();
    } else {
      // Se houver algum procedimento de teste legado, remove individualmente sem apagar as alterações do usuário
      if (hasOldTemplate) {
        if (proc1?.exists()) await deleteDoc(documentoDaClinica(PROCEDURES_COLLECTION, 'proc-1')).catch(() => {});
        if (proc2?.exists()) await deleteDoc(documentoDaClinica(PROCEDURES_COLLECTION, 'proc-2')).catch(() => {});
      }

      // Ensure clinic profile exists and has official doctor photo. A leitura precisa vir do
      // servidor: o setDoc abaixo grava o perfil padrão por cima, e um "não existe" vindo de um
      // cache frio apagaria nome, contato e equipe da clínica.
      const clinicRef = documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_SETTINGS_DOC_ID);
      const clinicSnap = await getDocFromServer(clinicRef);
      if (!clinicSnap.exists()) {
        await setDoc(clinicRef, cleanForFirestore({
          ...DEFAULT_CLINIC_PROFILE,
          updatedAt: new Date().toISOString(),
        }));
      } else {
        const existingData = clinicSnap.data() as ClinicProfile;
        const needsPhoto = (existingData.professionals || []).some(
          (p) => (!p.photoUrl || p.photoUrl.trim() === '') && (p.id === 'doc-karoline' || p.name.toLowerCase().includes('karoline'))
        ) || !existingData.professionals || existingData.professionals.length === 0;

        if (needsPhoto) {
          const updatedProfessionals = (existingData.professionals && existingData.professionals.length > 0)
            ? existingData.professionals.map((p) => {
                if (
                  (!p.photoUrl || p.photoUrl.trim() === '') &&
                  (p.id === 'doc-karoline' || p.name.toLowerCase().includes('karoline'))
                ) {
                  return { ...p, photoUrl: '/dra-karoline.jpg' };
                }
                return p;
              })
            : DEFAULT_CLINIC_PROFILE.professionals;

          await setDoc(clinicRef, cleanForFirestore({
            ...existingData,
            professionals: updatedProfessionals,
            updatedAt: new Date().toISOString(),
          }), { merge: true });
        }
      }
    }
  } catch (err) {
    if (isQuotaOrOfflineError(err)) {
      console.warn('Firestore offline/cota diária atingida durante checagem de procedimentos iniciais.');
    } else {
      console.error('Error seeding initial Firestore data:', err);
    }
  }
}

/**
 * Normaliza qualquer variação antiga das categorias de depilação a laser
 * (Facial, Íntima e Corporal) para a categoria única e unificada: "Depilação a Laser".
 */
export function normalizeLaserCategory(category?: string): string {
  if (!category) return '';
  const trimmed = category.trim();
  if (
    trimmed === 'Depilação a Laser - Facial' ||
    trimmed === 'Depilação a Laser - Íntima' ||
    trimmed === 'Depilação a Laser - Corporal' ||
    trimmed === 'Depilação a Laser - Intima'
  ) {
    return 'Depilação a Laser';
  }
  return trimmed;
}

/**
 * Prepara para exibição a lista de procedimentos vinda do Firestore (ou do cache local):
 * unifica as categorias antigas de depilação a laser e ordena por `order`.
 *
 * Esta função também reinseria, na lista, todo procedimento do catálogo oficial que não estivesse
 * nela — e uma rotina irmã regravava esses "ausentes" no Firestore. A intenção era proteger contra
 * uma sincronização parcial, mas o efeito prático era desfazer exclusões: a lista de excluídos
 * vivia só no localStorage de cada navegador, então qualquer outro aparelho (ou o mesmo depois de
 * limpar os dados do site) via o procedimento como "faltando" e o recriava no banco para todo
 * mundo. O Firestore é a fonte da verdade: o que não está lá não aparece e não volta. O catálogo
 * oficial só é gravado quando a coleção está comprovadamente vazia ou quando a clínica pede
 * "Restaurar catálogo oficial".
 */
export function normalizeProcedureList(procedures: Procedure[]): Procedure[] {
  return procedures
    // Arquivado = convertido em área de outro procedimento. Continua no banco, mas não aparece em
    // lista nenhuma — é esta a lista que o app inteiro recebe.
    .filter((proc) => !proc.arquivado)
    .map((proc) => desserializarMapaDoProcedimento({
      ...proc,
      category: normalizeLaserCategory(proc.category),
    }))
    // A Avaliação nunca reordenada (ordem 0) abre o catálogo; reordenada, fica onde a puseram.
    .sort((a, b) => ordemNoCatalogo(a) - ordemNoCatalogo(b));
}

const ordemNoCatalogo = (p: Procedure): number => (ehAvaliacao(p) && !p.order ? 0 : p.order || 99);

/**
 * As áreas voltam do banco em formato de gravação (string por polígono) e precisam virar números
 * antes de qualquer tela tentar desenhá-las — sem isso o manequim aparece vazio, com a lista de
 * áreas cheia. Ver `desserializarAreasDoMapa`.
 */
function desserializarMapaDoProcedimento(proc: Procedure): Procedure {
  const bruto = proc as unknown as Record<string, unknown>;
  return {
    ...proc,
    laserAreas: desserializarAreas(bruto.laserAreas),
    vistasDoMapa: desserializarVistas(bruto.vistasDoMapa),
    areasDoMapa: desserializarAreasDoMapa(bruto.areasDoMapa),
  };
}

/** A Avaliação como veio do banco — ou a padrão, para a clínica que nunca a salvou. */
function avaliacaoLida(dados: Record<string, unknown> | undefined): Procedure {
  const padrao = procedimentoAvaliacaoPadrao();
  if (!dados) return padrao;
  return limparCamposDaAvaliacao(
    desserializarMapaDoProcedimento({
      ...padrao,
      ...(dados as unknown as Procedure),
      title: typeof dados.title === 'string' && dados.title.trim() ? dados.title : padrao.title,
      images: paraArray<string>(dados.images),
      focos: paraArray<string>(dados.focos),
    })
  );
}

/**
 * Subscribe to real-time procedures updates.
 *
 * São duas leituras: a coleção `procedures` e o documento da Avaliação, que entra sempre na lista
 * (ver `PROCEDIMENTO_AVALIACAO_DOC_ID`). A lista só sai depois das duas primeiras respostas, para
 * a Avaliação não piscar com o valor padrão antes do gravado. Se a leitura da Avaliação falhar, a
 * lista segue com a padrão — o catálogo não pode depender dela.
 */
export function subscribeToProcedures(
  onUpdate: (procedures: Procedure[]) => void,
  onError?: (err: Error) => void
) {
  const q = query(colecaoDaClinica(PROCEDURES_COLLECTION), orderBy('order', 'asc'));
  let colecao: Procedure[] | null = null;
  let avaliacao: Procedure | null = null;
  const emitir = () => {
    if (colecao === null || avaliacao === null) return;
    onUpdate([avaliacao, ...colecao]);
  };

  const pararColecao = onSnapshot(
    q,
    (snapshot) => {
      const items: Procedure[] = [];
      snapshot.forEach((docSnap) => {
        // A Avaliação mora fora da coleção; um documento com o id dela aqui seria uma cópia.
        if (docSnap.id === PROCEDIMENTO_AVALIACAO_ID) return;
        const proc = { ...(docSnap.data() as Procedure), id: docSnap.id };
        // Normaliza apenas para exibir. Gravar de volta daqui era uma gravação disparada pela
        // *chegada* do dado, e não por uma ação de alguém: toda máquina que abrisse o app
        // reescrevia os mesmos documentos, e um `category` ausente (`undefined` virando `''`) gerava
        // uma gravação por procedimento, todo dia, em cada navegador. O valor antigo no banco não
        // incomoda ninguém — a tela já mostra a categoria unificada, e o próximo salvamento do
        // procedimento grava a forma normalizada junto com o resto.
        proc.category = normalizeLaserCategory(proc.category);
        // Mesma ideia: converter só para exibir. Os polígonos são gravados como texto (o Firestore
        // não aceita array dentro de array) e precisam voltar a ser números.
        items.push(desserializarMapaDoProcedimento(proc));
      });
      colecao = items;
      emitir();
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Firestore procedures subscription offline/cota diária atingida.');
      } else {
        console.error('Firestore procedures subscription error:', error);
      }
      if (onError) onError(error);
    }
  );

  const pararAvaliacao = onSnapshot(
    documentoDaClinica(CLINIC_SETTINGS_COLLECTION, PROCEDIMENTO_AVALIACAO_DOC_ID),
    (docSnap) => {
      avaliacao = avaliacaoLida(docSnap.exists() ? (docSnap.data() as Record<string, unknown>) : undefined);
      emitir();
    },
    (error) => {
      console.warn('Não foi possível ler o procedimento Avaliação; segue o padrão:', error);
      avaliacao = procedimentoAvaliacaoPadrao();
      emitir();
    }
  );

  return () => {
    pararColecao();
    pararAvaliacao();
  };
}

/**
 * Subscribe to real-time clinic profile updates.
 */
/** O que o painel pode fazer com o login atual — ver `conferirAcessoAoPainel`. */
export type AcessoAoPainel = 'verificando' | 'liberado' | 'negado' | 'indisponivel';

const VERSAO_DA_BASE_KEY = 'lavie:versao-da-base:v1';

/**
 * Descobre se o banco desta clínica já foi preparado (`versaoDaBase`), antes de qualquer leitura:
 * dela depende onde o custo mora e se há histórico. A versão só sobe, então o aparelho que já a
 * viu preparada não pergunta de novo — e o painel abre sem mais uma ida ao servidor.
 */
async function prepararVersaoDaBase(): Promise<void> {
  const lembrada = Number(lerLocal(VERSAO_DA_BASE_KEY)) || 1;
  definirVersaoDaBase(lembrada);
  const clinica = documentoDaPlataforma();
  if (baseComFuncoes() || !clinica) return;
  for (let vez = 1; vez <= 2; vez++) {
    try {
      const versao = (await getDoc(clinica)).data()?.versaoDaBase;
      definirVersaoDaBase(versao);
      if (baseComFuncoes()) gravarLocal(VERSAO_DA_BASE_KEY, String(versao));
      return;
    } catch (e) {
      console.warn('Não foi possível ler a versão da base da clínica:', e);
      // Com outra aba do sistema aberta (a página de um link), é ela que fala com o banco, e leva um
      // instante para saber que alguém entrou: a primeira leitura volta recusada.
      if (vez === 1) await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

/**
 * O login `uid` pode abrir o painel? Só quem está na lista de profissionais da clínica.
 *
 * Lê o perfil uma vez (do servidor, ou do cache local quando sem rede). Com as regras novas, um
 * login de fora nem consegue ler o perfil — `permission-denied` também é "negado". Qualquer outra
 * falha (sem rede e sem cache, cota esgotada) é "indisponível": não dá para afirmar nada, e a tela
 * oferece tentar de novo em vez de dizer à profissional que ela não tem acesso.
 *
 * Na Zulia, quem decide é a claim `clinicaId` do login (`plataforma`, lida pelo
 * `lerAcessoDaPlataforma`): sem ela, "negado"; com ela, a clínica vira a do painel
 * (`definirClinicaAtual`) — antes de qualquer leitura — e o acesso é liberado. `plataforma`
 * ausente (as claims não puderam ser lidas) é "indisponível".
 */
export async function conferirAcessoAoPainel(
  uid: string,
  plataforma?: { clinicaId: string | null; papel: Papel | null } | null
): Promise<AcessoAoPainel> {
  if (ehZulia) {
    if (!plataforma) return 'indisponivel';
    if (!plataforma.clinicaId) return 'negado';
    definirClinicaAtual(plataforma.clinicaId);
    definirPapelAtual(plataforma.papel);
    await prepararVersaoDaBase();
    return 'liberado';
  }
  try {
    const snap = await getDoc(documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_SETTINGS_DOC_ID));
    // Projeto novo, ainda sem perfil: é a primeira instalação, e o seed vai criá-lo.
    if (!snap.exists()) return 'liberado';
    return ehDaEquipe((snap.data() as ClinicProfile).professionals, uid) ? 'liberado' : 'negado';
  } catch (err) {
    if ((err as { code?: string })?.code === 'permission-denied') return 'negado';
    console.warn('Não foi possível conferir o acesso ao painel:', err);
    return 'indisponivel';
  }
}

export function subscribeToClinicProfile(
  onUpdate: (clinic: ClinicProfile) => void,
  onError?: (err: Error) => void
) {
  const clinicRef = documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_SETTINGS_DOC_ID);

  return onSnapshot(
    clinicRef,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as ClinicProfile;
        onUpdate(data);
      }
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Firestore clinic profile subscription offline/cota diária atingida.');
      } else {
        console.error('Firestore clinic profile subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

/**
 * Save or update a single procedure.
 *
 * Envia as fotos do procedimento para o Firebase Storage para que fiquem guardadas como URLs leves
 * em vez de base64 pesadas dentro do documento do Firestore. Caso o Storage esteja indisponível,
 * as imagens recebem compressão client-side garantindo que o documento permaneça seguro (< 250 KB)
 * e abaixo do teto de 1 MB do Firestore. Além disso, utiliza comConfirmacaoDoServidor para assegurar
 * que o servidor do Firestore confirmou a gravação antes de dar como salvo.
 */
export async function saveProcedureToDb(procedureRecebido: Procedure): Promise<Procedure> {
  const ehAAvaliacao = ehAvaliacao(procedureRecebido);
  const procedure = ehAAvaliacao ? limparCamposDaAvaliacao(procedureRecebido) : procedureRecebido;
  // Procedimento novo no plano gratuito cheio: avisa antes de subir as fotos (que ficariam soltas).
  // A Avaliação não conta: ela existe em toda clínica, fora do limite.
  if (!ehAAvaliacao) await conferirVagaParaNovo('procedures', procedure.id);

  // Se ainda houver alguma imagem em base64, processa e envia para o Firebase Storage
  let imagensFinais = procedure.images || [];
  if (imagensFinais.some((img) => img && img.startsWith('data:'))) {
    imagensFinais = await Promise.all(
      imagensFinais.map(async (img) => {
        if (img && img.startsWith('data:')) {
          try {
            const comp = await downscaleDataUrl(img, 1000, 0.78);
            return await subirImagemOuManter(comp, `procedimentos/${procedure.id}`);
          } catch (err) {
            console.warn('Falha ao subir imagem para o Storage, mantendo versão comprimida:', err);
            return await downscaleDataUrl(img, 1000, 0.78);
          }
        }
        return img;
      })
    );
  }

  // As fotos do mapa sobem por um caminho estrito: se o Storage recusar, esta linha lança e o
  // procedimento não é gravado. Ver `subirFotosDoMapa`.
  const vistasDoMapa =
    procedure.exigeSelecaoDeArea && procedure.vistasDoMapa
      ? await subirFotosDoMapa(procedure.vistasDoMapa, procedure.id)
      : undefined;

  const procedureAtualizado: Procedure = {
    ...procedure,
    images: imagensFinais,
    vistasDoMapa,
    updatedAt: new Date().toISOString(),
  };

  const temMapa = !!procedureAtualizado.exigeSelecaoDeArea;
  const areasGravaveis = temMapa ? serializarAreasDoMapa(procedureAtualizado.areasDoMapa) : undefined;
  // Os campos do mapa ficam fora do `cleanForFirestore` e entram logo abaixo, cada um do seu jeito.
  const {
    laserAreas: _legado,
    exigeSelecaoDeArea: _exige,
    vistasDoMapa: _vistas,
    areasDoMapa: _areas,
    ...semMapa
  } = procedureAtualizado;
  const dataToSave = {
    ...cleanForFirestore(semMapa),
    /**
     * Serializado **depois** do `cleanForFirestore`, e nunca antes: ele percorre a estrutura e
     * achataria cada polígono num objeto `{0: x, 1: y}`. A gravação passaria sem erro e o desenho
     * nunca mais apareceria.
     *
     * E `deleteField()` em vez de omitir quando não há área: a gravação usa `merge: true`, onde um
     * campo ausente é um campo **preservado**. Omitir faria "remover as áreas" não remover nada —
     * o desenho antigo continuaria no banco, voltando na próxima leitura.
     */
    exigeSelecaoDeArea: temMapa ? true : deleteField(),
    vistasDoMapa:
      temMapa && vistasDoMapa && vistasDoMapa.length > 0 ? cleanForFirestore(vistasDoMapa) : deleteField(),
    areasDoMapa: areasGravaveis ?? deleteField(),
    // `laserAreas` (o formato antigo) não é regravado nem apagado: só a conversão o lê, e ele fica
    // no banco como está.
    /**
     * Mesma razão das áreas: desmarcar "Mais de 1 sessão" deixa o campo `undefined`, que o
     * `merge: true` trata como "não mexa" — o número antigo continuaria no banco e o orçamento
     * seguiria nascendo com ele.
     */
    sessoesInclusas: procedureAtualizado.sessoesInclusas ?? deleteField(),
  };

  const bytes = estimateFirestoreDocBytes(dataToSave);
  if (bytes > FIRESTORE_DOC_SAFE_BYTES) {
    throw new Error(
      `As imagens deste procedimento somam ${(bytes / 1024 / 1024).toFixed(2)} MB e ultrapassam o ` +
        `limite de 1 MB por procedimento. Remova alguma foto (ou use um link de imagem em vez do ` +
        `upload) e salve novamente.`
    );
  }

  if (ehAAvaliacao) {
    await comConfirmacaoDoServidor(
      setDoc(documentoDaClinica(CLINIC_SETTINGS_COLLECTION, PROCEDIMENTO_AVALIACAO_DOC_ID), dataToSave, {
        merge: true,
      }),
      'do procedimento'
    );
    return procedureAtualizado;
  }

  await gravarCadastroContado('procedures', procedureAtualizado.id, dataToSave, {
    confirmar: (g) => comConfirmacaoDoServidor(g, 'do procedimento'),
  });

  return procedureAtualizado;
}

/**
 * Sobe para o Storage as fotos do mapa ainda em base64 — e, ao contrário do resto do
 * `imageStorage`, **recusa o fallback para base64**.
 *
 * Em qualquer outra imagem do sistema, cair na base64 é um retrocesso tolerável: a tela continua
 * funcionando e só volta a ficar caro. Aqui não. Uma foto de corpo inteiro nítida pesa de 400 a
 * 900 KB, o que em base64 vira 530 KB a 1,2 MB — com duas fotos por vista, o documento do
 * procedimento estouraria o teto de 1 MB, e cada regravação custaria mais de mil write units de
 * uma cota diária de 20.000.
 *
 * Então, se o Storage recusar, esta função lança: melhor a equipe ver "não foi possível enviar" e
 * tentar de novo do que gravar um procedimento que envenena a cota da clínica inteira.
 */
export async function subirFotosDoMapa(
  vistas: VistaDoMapa[],
  procedureId: string
): Promise<VistaDoMapa[]> {
  const pasta = `procedimentos/${procedureId}/mapa`;
  const subir = async (foto?: string): Promise<string | undefined> => {
    if (!foto || !foto.startsWith('data:')) return foto;
    const reduzida = await downscaleDataUrl(foto, LASER_MANEQUIM_MAX_LADO, 0.92);
    const { url, noStorage } = await subirImagem(reduzida, pasta);
    if (!noStorage) {
      throw new Error(
        'Não foi possível enviar a foto do mapa de áreas para o Firebase Storage. Verifique a ' +
          'conexão e tente novamente. O procedimento não foi salvo — fotos de mapa são grandes ' +
          'demais para ficar dentro do documento.'
      );
    }
    return url;
  };

  const saida: VistaDoMapa[] = [];
  for (const vista of vistas) {
    const fotoFemininaUrl = await subir(vista.fotoFemininaUrl);
    const fotoMasculinaUrl = await subir(vista.fotoMasculinaUrl);
    saida.push({
      id: vista.id,
      nome: vista.nome,
      ...(fotoFemininaUrl ? { fotoFemininaUrl } : {}),
      ...(fotoMasculinaUrl ? { fotoMasculinaUrl } : {}),
    });
  }
  return saida;
}

/**
 * Arquiva os procedimentos de área antigos que viraram áreas de `emFavorDe`.
 *
 * Arquivar, e não apagar: o procedimento some de toda lista (`normalizeProcedureList`), mas
 * continua no banco para quem precisar conferir o que havia nele. Fichas e orçamentos antigos não
 * dependem dele — a área convertida tem o mesmo ID, e é por ele que eles a acham.
 */
export async function arquivarProcedimentosNoDb(ids: string[], emFavorDe: string): Promise<void> {
  if (ids.length === 0) return;
  const batch = writeBatch(db);
  const agora = new Date().toISOString();
  ids.forEach((id) => {
    batch.update(documentoDaClinica(PROCEDURES_COLLECTION, id), {
      arquivado: true,
      arquivadoEmFavorDe: emFavorDe,
      updatedAt: agora,
    });
  });
  await comConfirmacaoDoServidor(batch.commit(), 'do arquivamento dos procedimentos convertidos');
}

/**
 * Delete a procedure by ID.
 */
export async function deleteProcedureFromDb(procedureId: string): Promise<void> {
  if (ehAvaliacao(procedureId)) {
    throw new Error('A Avaliação é um procedimento fixo e não pode ser excluída.');
  }
  // Sem confirmação do servidor a exclusão fica apenas na fila local do SDK e a promise nunca
  // resolve: a tela diria "removido" para um procedimento que continua no banco. O contador de uso
  // desce no mesmo lote (libera a vaga no plano gratuito).
  await excluirCadastroContado('procedures', procedureId, (g) => comConfirmacaoDoServidor(g, 'da exclusão do procedimento'));
}

/**
 * Reduz o perfil da clínica ao que pode ser lido sem login: identidade visual, contato e a
 * equipe apenas com os dados que já saem impressos na ficha. E-mail de login, UID do Firebase
 * Auth e a flag de admin ficam de fora — eles são exatamente o motivo de o documento principal
 * ser fechado.
 */
function toPublicClinicProfile(profile: ClinicProfile): Partial<ClinicProfile> {
  return {
    name: profile.name,
    tagline: profile.tagline,
    professionalName: profile.professionalName,
    professionalTitle: profile.professionalTitle,
    registryNumber: profile.registryNumber,
    phone: profile.phone,
    instagram: profile.instagram,
    address: profile.address,
    cityState: profile.cityState,
    logoUrl: profile.logoUrl,
    // A cara dos documentos: o PDF que a paciente baixa pelo link sai com a cor e as fontes da clínica.
    corDosDocumentos: profile.corDosDocumentos,
    fontesDosDocumentos: profile.fontesDosDocumentos,
    logoNosDocumentos: profile.logoNosDocumentos,
    professionals: (profile.professionals || []).map((p) => ({
      id: p.id,
      name: p.name,
      registryNumber: p.registryNumber,
      title: p.title,
      specialty: p.specialty,
      photoUrl: p.photoUrl,
    })),
  };
}

// ==========================================
// IMAGENS DA CLÍNICA — logo, capa e fotos da equipe
// ==========================================

/**
 * Pasta do Storage onde moram as imagens de identidade da clínica. Ver `storage.rules`: leitura
 * aberta (a página da paciente mostra o logo sem login), gravação só para a equipe autenticada.
 */
const CLINIC_IMAGES_FOLDER = 'clinica';

const ehImagemEmbutida = (valor?: string): boolean => !!valor && valor.startsWith('data:');

/**
 * Sobe para o Storage o logo, a capa e as fotos da equipe que ainda estiverem em base64.
 *
 * Estas eram as últimas imagens do sistema gravadas dentro do próprio documento do Firestore —
 * procedimentos e fotos de anamnese já iam para o Storage. O perfil é gravado em dois documentos
 * (o principal e o espelho público), e o espelho é reescrito inteiro, sem merge. Com um logo PNG
 * de 512px e as fotos da equipe embutidas, cada gravação empurrava algumas centenas de KB — e a
 * cota diária do Firestore é medida em KB gravados, não em número de gravações. Com as imagens
 * no Storage o perfil volta a ser texto: poucos KB.
 *
 * Tolerante a falha como o resto do `imageStorage`: se o Storage recusar, a base64 continua valendo
 * e nada quebra na tela — só volta a ficar caro.
 */
async function subirImagensDaClinica(profile: ClinicProfile): Promise<ClinicProfile> {
  const temEmbutida =
    ehImagemEmbutida(profile.logoUrl) ||
    ehImagemEmbutida(profile.coverBannerUrl) ||
    (profile.professionals || []).some((p) => ehImagemEmbutida(p.photoUrl));
  if (!temEmbutida) return profile;

  const [logoUrl, coverBannerUrl, professionals] = await Promise.all([
    ehImagemEmbutida(profile.logoUrl)
      ? subirImagemOuManter(profile.logoUrl as string, `${CLINIC_IMAGES_FOLDER}/logo`)
      : Promise.resolve(profile.logoUrl),
    ehImagemEmbutida(profile.coverBannerUrl)
      ? subirImagemOuManter(profile.coverBannerUrl as string, `${CLINIC_IMAGES_FOLDER}/capa`)
      : Promise.resolve(profile.coverBannerUrl),
    Promise.all(
      (profile.professionals || []).map(async (p) =>
        ehImagemEmbutida(p.photoUrl)
          ? {
              ...p,
              photoUrl: await subirImagemOuManter(
                p.photoUrl as string,
                `${CLINIC_IMAGES_FOLDER}/equipe`
              ),
            }
          : p
      )
    ),
  ]);

  return { ...profile, logoUrl, coverBannerUrl, professionals };
}

/**
 * Save or update the clinic profile and clinical team settings.
 *
 * Grava também o espelho público usado pelas páginas sem login (ficha de anamnese da paciente).
 * A falha do espelho não derruba o salvamento principal: perder a marca na página pública é um
 * problema menor do que perder a edição do perfil.
 */
export async function saveClinicProfileToDb(profile: ClinicProfile): Promise<ClinicProfile> {
  const comImagensNoStorage = await subirImagensDaClinica(profile);

  const clinicRef = documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_SETTINGS_DOC_ID);
  const dataToSave = cleanForFirestore({
    ...comImagensNoStorage,
    // Os logins da equipe, na forma que as regras do Firestore conseguem conferir. Recalculado a
    // cada salvamento: um login criado ou removido aqui vale nas regras na mesma hora.
    equipeUids: uidsDaEquipe(comImagensNoStorage.professionals),
    updatedAt: new Date().toISOString(),
  });

  // Mesmo guarda que procedimentos e fichas-modelo já tinham. Só dispara se o Storage estiver
  // indisponível e as imagens tiverem ficado dentro do próprio documento.
  const bytes = estimateFirestoreDocBytes(dataToSave);
  if (bytes > FIRESTORE_DOC_SAFE_BYTES) {
    throw new Error(
      `Os dados da clínica somam ${(bytes / 1024 / 1024).toFixed(2)} MB e ultrapassam o limite de ` +
        `1 MB por documento. Isso acontece quando o Firebase Storage está indisponível e as imagens ` +
        `(logo e fotos da equipe) precisam ficar dentro do cadastro. Remova uma imagem e salve de novo.`
    );
  }

  const antes = await comoEstava<ClinicProfile>(clinicRef);
  const lote = writeBatch(db);
  lote.set(clinicRef, dataToSave, { merge: true });
  if (antes) registrarNoHistorico(lote, entradaDosAjustes(antes, comImagensNoStorage));
  await lote.commit();

  try {
    await publicarEspelhoPublicoSeMudou(comImagensNoStorage);
  } catch (err) {
    console.warn('Perfil salvo, mas o espelho público da clínica não pôde ser atualizado:', err);
  }

  // Devolve o perfil com as imagens já como URL do Storage: é essa versão que a tela e o backup
  // local devem passar a guardar, em vez das base64 que entraram.
  return comImagensNoStorage;
}

/**
 * Grava só o endereço público do sistema — a base dos links que vão para a paciente.
 *
 * Um campo, e não o perfil inteiro: quem chama é o App, sozinho, quando o perfil guarda um
 * endereço que não serve — antigo ou que pede login (ver `utils/publicLinks`).
 * Regravar o perfil inteiro ali arriscaria sobrescrever uma edição feita em outra aba.
 */
export async function salvarEnderecoPublicoDaClinica(publicBaseUrl: string): Promise<void> {
  const clinicRef = documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_SETTINGS_DOC_ID);
  await updateDoc(clinicRef, { publicBaseUrl });
}

/** Escreve (ou reescreve) o espelho público do perfil da clínica. */
export async function publishPublicClinicProfile(profile: ClinicProfile): Promise<void> {
  const publicRef = documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_PUBLIC_PROFILE_DOC_ID);
  await setDoc(
    publicRef,
    cleanForFirestore({
      ...toPublicClinicProfile(profile),
      updatedAt: new Date().toISOString(),
    }),
    { merge: false } // sem merge: um profissional removido da equipe precisa sumir daqui também
  );
}

/**
 * Assinatura curta do conteúdo público do perfil — serve só para responder "mudou ou não mudou"
 * desde a última publicação. `updatedAt` fica de fora de propósito: ele muda a cada gravação e
 * faria todo perfil parecer diferente de si mesmo.
 */
function assinaturaDoEspelhoPublico(profile: ClinicProfile): string {
  const publico = JSON.stringify(toPublicClinicProfile(profile));
  let hash = 5381;
  for (let i = 0; i < publico.length; i++) {
    hash = ((hash << 5) + hash + publico.charCodeAt(i)) | 0;
  }
  return `${hash}:${publico.length}`;
}

const ESPELHO_PUBLICO_KEY = 'lavie:espelho-publico-publicado:v1';

/** De tempos em tempos republica mesmo sem mudança, para reconstruir um espelho apagado à mão. */
const ESPELHO_PUBLICO_REVALIDA_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Publica o espelho público apenas quando ele realmente mudou.
 *
 * Antes isto rodava uma vez por montagem do app, protegido só por um `useRef` — que zera a cada
 * F5, a cada reabertura do atalho e a cada recarga do servidor de desenvolvimento. Cada abertura
 * reescrevia o documento inteiro, sem merge. Era de longe o maior consumidor da cota diária de
 * gravação: um dia normal de uso reescrevia o mesmo perfil dezenas de vezes sem que uma vírgula
 * tivesse mudado. A marca é por navegador, então no pior caso a publicação acontece uma vez em
 * cada máquina, em vez de sempre.
 */
export async function publicarEspelhoPublicoSeMudou(profile: ClinicProfile): Promise<void> {
  const assinatura = assinaturaDoEspelhoPublico(profile);

  try {
    const marca = lerLocal(ESPELHO_PUBLICO_KEY);
    if (marca) {
      const { assinatura: anterior, em } = JSON.parse(marca) as {
        assinatura?: string;
        em?: number;
      };
      const aindaRecente = typeof em === 'number' && Date.now() - em < ESPELHO_PUBLICO_REVALIDA_MS;
      if (anterior === assinatura && aindaRecente) return;
    }
  } catch {
    // Sem localStorage (aba anônima com storage bloqueado): publica, que é o comportamento antigo.
  }

  await publishPublicClinicProfile(profile);

  try {
    gravarLocal(ESPELHO_PUBLICO_KEY, JSON.stringify({ assinatura, em: Date.now() }));
  } catch {
    // idem — sem a marca, volta a publicar na próxima abertura.
  }
}

// ==========================================
// MAPAS DE ÁREAS — ESPELHO PÚBLICO
// ==========================================

/**
 * Espelho público dos mapas de áreas. Existe pela mesma razão do `public_profile`: a paciente
 * escolhe as áreas pretendidas dentro da ficha de anamnese, que ela abre por link e sem conta —
 * e `procedures`, onde as áreas moram de verdade, exige login para leitura.
 *
 * Leva os polígonos e os nomes, nunca os preços. O ID é o de quando só a depilação a laser tinha
 * mapa: é este o documento que `firestore.rules` libera para leitura pública.
 */
const CLINIC_AREA_MAPS_DOC_ID = 'laser_body_map';

/**
 * Assinatura do conteúdo do espelho, para não regravar um documento idêntico.
 *
 * Fica só em memória, sem marca no `localStorage` como o espelho do perfil: este espelho nunca é
 * publicado em carregamento de página — só por ação explícita da equipe — então não há a enxurrada
 * de reescritas por F5 que aquela marca resolve.
 */
let assinaturaDosMapasPublicados: string | null = null;

/**
 * Publica `clinic_settings/laser_body_map` a partir do catálogo em memória.
 *
 * **Só pode ser chamada a partir de uma ação explícita da equipe** (salvar, arquivar ou excluir um
 * procedimento com mapa). Nunca de dentro de um `useEffect` de carregamento nem de um callback de
 * `onSnapshot`: são ~10 KB por gravação, e uma vez por abertura do app, vezes dezenas de aberturas
 * diárias, vira consumo de fundo real da cota — foi exatamente assim que o espelho do perfil virou
 * o maior consumidor do dia antes de ganhar a marca de "publica só se mudou".
 *
 * Não derruba quem chamou: perder a atualização do mapa público é menos grave do que perder o
 * salvamento do procedimento que acabou de ser editado.
 */
export async function publicarMapasDeAreas(procedures: Procedure[]): Promise<void> {
  try {
    const { updatedAt, mapas } = montarMapasPublicos(procedures);

    // `updatedAt` fora da assinatura: ele muda sempre e faria todo mapa parecer diferente de si.
    const assinatura = JSON.stringify(mapas);
    if (assinatura === assinaturaDosMapasPublicados) return;

    const ref = documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_AREA_MAPS_DOC_ID);
    // Sem merge: um mapa removido do catálogo precisa sumir daqui também — e o formato antigo
    // (um mapa só, com `manequimFrenteUrl` e `areas` na raiz) sai junto.
    // Com os polígonos serializados pelo mesmo motivo de `procedures`: o espelho é um documento do
    // Firestore como qualquer outro, e array dentro de array não passa nele também.
    await setDoc(
      ref,
      {
        updatedAt,
        mapas: mapas.map((m) => ({
          ...cleanForFirestore({
            procedureId: m.procedureId,
            titulo: m.titulo,
            categoria: m.categoria,
            vistas: m.vistas,
          }),
          areas: m.areas.map((a) => ({
            id: a.id,
            nome: a.nome,
            vistaId: a.vistaId,
            desenhos: serializarDesenhos(a.desenhos),
          })),
        })),
      },
      { merge: false }
    );
    assinaturaDosMapasPublicados = assinatura;
  } catch (err) {
    console.warn('Os mapas de áreas não puderam ser publicados no espelho público:', err);
  }
}

/**
 * Lê os mapas de áreas na página pública (ficha de anamnese ou orçamento aberto pela paciente,
 * sem login).
 *
 * Devolve lista vazia quando nada foi publicado — ou quando o documento ainda está no formato
 * antigo, de antes do mapa morar no procedimento. A ficha precisa continuar funcionando sem a
 * etapa de áreas em vez de não abrir.
 */
export async function getMapasDeAreasPublicos(): Promise<MapaDeAreasPublico[]> {
  try {
    const snap = await getDoc(documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_AREA_MAPS_DOC_ID));
    if (!snap.exists()) return [];
    const dados = snap.data() as Partial<EspelhoDosMapas> & Record<string, unknown>;

    return (Array.isArray(dados.mapas) ? dados.mapas : [])
      .map((bruto): MapaDeAreasPublico | null => {
        const r = bruto as unknown as Record<string, unknown>;
        if (typeof r.procedureId !== 'string' || !r.procedureId) return null;
        return {
          procedureId: r.procedureId,
          titulo: String(r.titulo || ''),
          categoria: String(r.categoria || ''),
          vistas: desserializarVistas(r.vistas) || [],
          areas: (desserializarAreasDoMapa(r.areas) || []).map((a) => ({
            id: a.id,
            nome: a.nome,
            vistaId: a.vistaId,
            desenhos: a.desenhos,
          })),
        };
      })
      .filter((m): m is MapaDeAreasPublico => !!m);
  } catch (err) {
    console.warn('Não foi possível ler os mapas de áreas:', err);
    return [];
  }
}

/**
 * Reorder procedures in Firestore using a batch write.
 */
export async function reorderProceduresInDb(procedures: Procedure[]): Promise<void> {
  const batch = writeBatch(db);
  procedures.forEach((proc, index) => {
    if (ehAvaliacao(proc)) {
      // Documento que pode ainda não existir (a clínica nunca salvou a Avaliação): `set` com merge.
      batch.set(
        documentoDaClinica(CLINIC_SETTINGS_COLLECTION, PROCEDIMENTO_AVALIACAO_DOC_ID),
        { order: index + 1 },
        { merge: true }
      );
      return;
    }
    const docRef = documentoDaClinica(PROCEDURES_COLLECTION, proc.id);
    batch.update(docRef, { order: index + 1 });
  });
  await batch.commit();
}

// ==========================================
// MÓDULO DE FICHAS DE ANAMNESE — DATABASE OPERATIONS
// ==========================================

/**
 * Seed initial anamnesis data (general questions, templates, sample patients and records) if empty.
 */
/**
 * Marca, no navegador, que a sincronização única das fichas de laser já rodou. Ela precisa ler a
 * coleção inteira de fichas-modelo para comparar com o padrão, e reler tudo isso a cada abertura
 * do app era o maior desperdício de leituras do sistema. A marca é por navegador: no pior caso a
 * sincronização roda uma vez em cada máquina, em vez de sempre.
 */
// v4: o questionário de laser foi trocado pelo protocolo de 27 perguntas.
// v3: a regra de ocultar passou a olhar o conteúdo da ficha (é de laser? é de uma área só?) em
// vez dos 13 IDs do seed — fichas criadas pela equipe nascem com outro ID e escapavam.
// v2: a sincronização deixou de recriar as 13 fichas por área e passou a ocultá-las, promovendo a
// ficha única. Trocar a chave faz o ajuste rodar uma vez em cada máquina que já tinha a marca v1 —
// sem isso, quem já abriu o app antes nunca veria a consolidação acontecer.
const LASER_SYNC_DONE_KEY = 'lavie:laser-templates-sync:v4';

function laserSyncJaRodou(): boolean {
  try {
    return lerLocal(LASER_SYNC_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

function marcarLaserSyncComoFeito(): void {
  try {
    gravarLocal(LASER_SYNC_DONE_KEY, '1');
  } catch {
    // Navegador sem localStorage (aba anônima com storage bloqueado): a sincronização volta a
    // rodar, que é o comportamento antigo — correto, só mais caro.
  }
}

export async function seedAnamnesisInitialDataIfEmpty(): Promise<void> {
  if (quotaExhaustedSession) return;
  try {
    // 1. Seed General Questions if empty — a resposta precisa vir do servidor, senão um cache
    //    frio faz o app regravar as perguntas padrão por cima das que a clínica editou.
    const perguntasVazias = await colecaoVaziaNoServidor(ANAMNESIS_GENERAL_QUESTIONS_COLLECTION);
    if (perguntasVazias === null) return;
    if (perguntasVazias) {
      console.log('Seeding initial general questions for anamnesis...');
      const batch = writeBatch(db);
      DEFAULT_GENERAL_QUESTIONS.forEach((q) => {
        const ref = documentoDaClinica(ANAMNESIS_GENERAL_QUESTIONS_COLLECTION, q.id);
        batch.set(ref, cleanForFirestore(q));
      });
      await batch.commit();
    }

    // 2. Seed Procedure Templates if empty, or sync laser templates if missing
    const templatesVazios = await colecaoVaziaNoServidor(ANAMNESIS_TEMPLATES_COLLECTION);
    if (templatesVazios === null) return;
    if (templatesVazios) {
      console.log('Seeding initial procedure templates for anamnesis...');
      const batch = writeBatch(db);
      DEFAULT_PROCEDURE_TEMPLATES.forEach((tpl) => {
        const ref = documentoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION, tpl.id);
        batch.set(ref, cleanForFirestore({
          ...tpl,
          updatedAt: new Date().toISOString(),
        }));
      });
      await batch.commit();
    } else if (!laserSyncJaRodou()) {
      // Sincroniza fichas das categorias Depilação a Laser (Facial, Íntima e Corporal) e suas 13
      // perguntas. Só aqui a coleção inteira é lida — e só na primeira vez em cada navegador.
      const tplSnap = await getDocsFromServer(colecaoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION));
      await syncLaserAnamnesisTemplates(tplSnap);
      marcarLaserSyncComoFeito();
    }

    // 2b. Fichas de avaliação — o que a profissional responde depois do atendimento.
    //
    // A migração vem ANTES do seed e **não** depende desta sondagem. Ela lê fichas de anamnese,
    // procedimentos e perguntas gerais — coleções que já existiam. Amarrá-la a uma leitura da
    // coleção nova significava que, enquanto `firestore.rules` não fosse publicado, a sondagem
    // era negada, devolvia `null`, e a migração dos dados antigos nunca acontecia sem dizer nada.
    if (!templatesVazios) {
      await migrarPerguntasProfissionalParaAvaliacao();
    }

    // 2b'. A ficha de avaliação deixou de existir: as fichas-modelo e as avaliações preenchidas
    // viram fichas e relatórios do procedimento fixo Avaliação. Depois da migração de cima, que
    // ainda pode produzir fichas de avaliação na clínica que nunca a rodou. A clínica nova não
    // ganha mais fichas de avaliação padrão — não há mais onde usá-las.
    //
    // Sem `await`: ela lê os atendimentos da clínica inteira uma vez, e o painel não precisa
    // esperar por isso para abrir. Nenhuma tela lê mais as avaliações antigas; os relatórios
    // aparecem pelas assinaturas assim que são gravados.
    void migrarAvaliacoesParaRelatorios();

    // 3 e 4. Pacientes e fichas de exemplo: só no modo legado. Clínica da Zulia começa sem
    // cadastro nenhum.
    if (ehZulia) return;

    // 3. Seed Patients if empty
    const pacientesVazios = await colecaoVaziaNoServidor(PATIENTS_COLLECTION);
    if (pacientesVazios === null) return;
    if (pacientesVazios) {
      console.log('Seeding initial sample patients...');
      const batch = writeBatch(db);
      SAMPLE_PATIENTS.forEach((p) => {
        const ref = documentoDaClinica(PATIENTS_COLLECTION, p.id);
        batch.set(ref, cleanForFirestore(p));
      });
      await batch.commit();
    }

    // 4. Seed Anamnesis Records if empty
    const fichasVazias = await colecaoVaziaNoServidor(ANAMNESIS_RECORDS_COLLECTION);
    if (fichasVazias === null) return;
    if (fichasVazias) {
      console.log('Seeding initial sample anamnesis records...');
      const batch = writeBatch(db);
      SAMPLE_ANAMNESIS_RECORDS.forEach((r) => {
        const ref = documentoDaClinica(ANAMNESIS_RECORDS_COLLECTION, r.id);
        batch.set(ref, cleanForFirestore(r));
      });
      await batch.commit();
    }
  } catch (err) {
    if (isQuotaOrOfflineError(err)) {
      console.warn('Firestore offline/cota diária atingida durante checagem de anamnese inicial.');
    } else {
      console.error('Error seeding initial anamnesis data:', err);
    }
  }
}


/**
 * ID da ficha única de Depilação a Laser.
 *
 * Reaproveita a `tpl-epilacao-laser`, que já existe no seed com as 19 perguntas de segurança, em
 * vez de criar uma décima quinta ficha de laser: fichas de anamnese já preenchidas que apontem
 * para ela continuam resolvendo normalmente.
 */
export const LASER_TEMPLATE_UNICO_ID = 'tpl-epilacao-laser';

/**
 * Marca da revisão do questionário de laser (27 perguntas, protocolo de setembro/2026).
 *
 * Fica gravada em `migracoesAplicadas`, no próprio documento da ficha, e não no `localStorage`:
 * uma marca local faria a troca rodar de novo em cada aparelho novo e desfazer, toda vez, o que a
 * clínica tivesse ajustado depois. Mesma decisão da migração da Harmonização Glútea.
 */
const LASER_PERGUNTAS_MIGRACAO = 'laser-perguntas-2026-09';

/**
 * Uma ficha de laser que cobre **uma área só** — e portanto foi aposentada pela ficha única.
 *
 * A regra olha o conteúdo, não o ID. A primeira versão desta migração listava os 13 IDs do seed
 * (`tpl-laser-*`), o que só funcionava num banco semeado por ela: fichas criadas pela própria
 * equipe nascem com `tpl-<timestamp>`, escapavam da lista e continuavam aparecendo no seletor,
 * exatamente o que esta função existe para impedir.
 *
 * O que caracteriza uma ficha por área: ser de laser e estar amarrada a um procedimento
 * específico, ou trazer a região no próprio nome ("Depilação a Laser - ½ Perna"). A ficha única
 * nunca é escondida.
 */
const ehFichaDeLaserPorArea = (tpl: AnamnesisTemplate): boolean => {
  if (tpl.id === LASER_TEMPLATE_UNICO_ID) return false;
  const nome = tpl.procedimentoNome || '';
  const ehDeLaser = isLaserCategory(tpl.categoria) || nome.toLowerCase().includes('laser');
  if (!ehDeLaser) return false;
  // "Depilação a Laser" sozinho é o guarda-chuva; com sufixo, é uma região.
  const temRegiaoNoNome = /laser\s*[-–—:]/i.test(nome);
  return Boolean(tpl.procedimentoId) || temRegiaoNoNome;
};

/**
 * Consolida a anamnese de laser numa ficha só e aposenta as treze por área.
 *
 * O que havia antes: uma ficha para Buço, outra para Queixo, outra para Axilas — treze ao todo,
 * **todas repetindo as mesmas 19 perguntas de segurança**, e todas recriadas a cada abertura do
 * app. Na prática, uma cliente que queria axilas, virilha e meia perna recebia três links e
 * respondia três vezes se tinha diabetes. Agora a área é escolhida no mapa corporal, dentro de uma
 * ficha única.
 *
 * As treze ficam **ocultas, não apagadas**: fichas já preenchidas apontam para elas por
 * `templateId`, e apagar faria uma anamnese assinada deixar de renderizar. E a ocultação é por ID
 * exato do seed, não por categoria — uma ficha de laser que a própria clínica tenha criado à mão
 * não é nossa para esconder.
 */
async function syncLaserAnamnesisTemplates(tplSnap: QuerySnapshot): Promise<void> {
  try {
    const existentes: AnamnesisTemplate[] = [];
    tplSnap.forEach((docSnap) => {
      existentes.push({ ...(docSnap.data() as AnamnesisTemplate), id: docSnap.id });
    });

    const batch = writeBatch(db);
    let mudou = false;

    // 1. A ficha única. A categoria precisa ser "Depilação a Laser" — é ela que faz
    //    `isLaserCategory` reconhecer a ficha e liberar a etapa do mapa corporal no formulário.
    const modeloUnico = DEFAULT_PROCEDURE_TEMPLATES.find((t) => t.id === LASER_TEMPLATE_UNICO_ID);
    const unicaExistente = existentes.find((t) => t.id === LASER_TEMPLATE_UNICO_ID);
    const perguntasDoModelo = modeloUnico?.perguntasEspecificas || [];

    if (!unicaExistente && modeloUnico) {
      batch.set(
        documentoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION, LASER_TEMPLATE_UNICO_ID),
        cleanForFirestore({
          ...modeloUnico,
          procedimentoNome: 'Depilação a Laser',
          categoria: 'Depilação a Laser',
          oculta: false,
          updatedAt: new Date().toISOString(),
        })
      );
      mudou = true;
    } else if (unicaExistente) {
      const ajustes: Partial<AnamnesisTemplate> = {};
      if (unicaExistente.categoria !== 'Depilação a Laser') {
        ajustes.categoria = 'Depilação a Laser';
      }
      if (unicaExistente.procedimentoNome !== 'Depilação a Laser') {
        ajustes.procedimentoNome = 'Depilação a Laser';
      }
      if (unicaExistente.oculta) ajustes.oculta = false;

      const atuais = unicaExistente.perguntasEspecificas || [];
      const jaAplicadas = unicaExistente.migracoesAplicadas || [];

      if (!jaAplicadas.includes(LASER_PERGUNTAS_MIGRACAO)) {
        /**
         * Troca o questionário inteiro pelo protocolo novo — **substitui, não acrescenta**.
         *
         * Acrescentar não serve aqui: a revisão da clínica tirou uma pergunta ("tatuagem no local"),
         * mudou o fototipo de paciente para profissional e reordenou tudo. Uma fusão deixaria a
         * pergunta removida viva, o fototipo duplicado em dois públicos e a ordem embaralhada.
         *
         * O que se perde: ajustes que a equipe tenha feito à mão nessas perguntas. É o preço de
         * "trocar", e vale porque é uma vez só — a marca em `migracoesAplicadas` vive no próprio
         * documento, não no navegador, então uma máquina nova não repete a troca e não ressuscita o
         * que a clínica editar depois.
         *
         * O histórico não é afetado: cada ficha preenchida guarda seu próprio `perguntasSnapshot`,
         * com as perguntas como estavam no dia.
         */
        ajustes.perguntasEspecificas = perguntasDoModelo.map((q, i) => ({ ...q, ordem: i + 1 }));
        ajustes.migracoesAplicadas = [...jaAplicadas, LASER_PERGUNTAS_MIGRACAO];
      } else {
        // Depois da troca, o comportamento de sempre: uma pergunta de segurança que suma volta ao
        // fim da lista. Comparar por texto além do ID cobre fichas mexidas à mão pela equipe.
        const faltando = perguntasDoModelo.filter(
          (req) =>
            !atuais.some(
              (q) =>
                q.id === req.id || q.texto.trim().toLowerCase() === req.texto.trim().toLowerCase()
            )
        );
        if (faltando.length > 0) {
          ajustes.perguntasEspecificas = [...atuais, ...faltando].map((q, i) => ({
            ...q,
            ordem: i + 1,
          }));
        }
      }

      if (Object.keys(ajustes).length > 0) {
        batch.update(documentoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION, LASER_TEMPLATE_UNICO_ID), {
          ...cleanForFirestore(ajustes),
          updatedAt: new Date().toISOString(),
        });
        mudou = true;
      }
    }

    // 2. As fichas por área: ocultar as que existem, e **não recriar** as que não existem.
    for (const existente of existentes) {
      if (existente.oculta || !ehFichaDeLaserPorArea(existente)) continue;
      batch.update(documentoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION, existente.id), {
        oculta: true,
        updatedAt: new Date().toISOString(),
      });
      mudou = true;
    }

    if (mudou) {
      await batch.commit();
      console.log('Anamnese de laser consolidada numa ficha única; fichas por área ocultadas.');
    }
  } catch (err) {
    console.warn('Sincronização de fichas de laser no Firestore:', err);
  }
}

/**
 * Subscribe to General Questions
 */
function subscribeToGeneralQuestionsDireto(
  onUpdate: (questions: AnamnesisQuestion[]) => void,
  onError?: (err: Error) => void
) {
  const q = query(colecaoDaClinica(ANAMNESIS_GENERAL_QUESTIONS_COLLECTION), orderBy('ordem', 'asc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: AnamnesisQuestion[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ ...(docSnap.data() as AnamnesisQuestion), id: docSnap.id });
      });
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('General questions subscription offline/cota diária atingida.');
      } else {
        console.error('General questions subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

/**
 * Assinatura compartilhada de `anamnesis_general_questions`: uma única por sessão, viva entre idas e vindas de aba.
 * Ver `sharedSubscription.ts` — antes, cada montagem do módulo pagava um snapshot inteiro.
 */
export function subscribeToGeneralQuestions(
  onUpdate: (data: AnamnesisQuestion[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<AnamnesisQuestion[]>('anamnesis_general_questions', subscribeToGeneralQuestionsDireto, onUpdate, onError);
}

/**
 * Save a single General Question
 */
export async function saveGeneralQuestion(question: AnamnesisQuestion): Promise<void> {
  const docRef = documentoDaClinica(ANAMNESIS_GENERAL_QUESTIONS_COLLECTION, question.id);
  await setDoc(docRef, cleanForFirestore(question), { merge: true });
}

/**
 * Save/reorder all General Questions in batch
 */
export async function saveAllGeneralQuestions(questions: AnamnesisQuestion[]): Promise<void> {
  const batch = writeBatch(db);
  questions.forEach((q, index) => {
    const docRef = documentoDaClinica(ANAMNESIS_GENERAL_QUESTIONS_COLLECTION, q.id);
    batch.set(docRef, cleanForFirestore({ ...q, ordem: index + 1 }), { merge: true });
  });
  await batch.commit();
}

/**
 * Delete a General Question
 */
export async function deleteGeneralQuestion(questionId: string): Promise<void> {
  const docRef = documentoDaClinica(ANAMNESIS_GENERAL_QUESTIONS_COLLECTION, questionId);
  await deleteDoc(docRef);
}

/**
 * Subscribe to Procedure Templates
 */
export function subscribeToAnamnesisTemplates(
  onUpdate: (templates: AnamnesisTemplate[]) => void,
  onError?: (err: Error) => void
) {
  const colRef = colecaoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items: AnamnesisTemplate[] = [];
      snapshot.forEach((docSnap) => {
        // Normalização só para exibição — mesma decisão de `subscribeToProcedures`.
        items.push(
          normalizarTemplateLido({ ...(docSnap.data() as AnamnesisTemplate), id: docSnap.id })
        );
      });
      // Ordem alfabética. O `|| ''` sobrevive a uma ficha sem nome: sem ele, `localeCompare`
      // lançava aqui dentro e derrubava a assinatura inteira, deixando o app sem ficha nenhuma.
      items.sort((a, b) => (a.procedimentoNome || '').localeCompare(b.procedimentoNome || ''));
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Anamnesis templates subscription offline/cota diária atingida.');
      } else {
        console.error('Anamnesis templates subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

/**
 * Save or update a Procedure Template
 *
 * Uma ficha-modelo pode carregar três imagens em base64 dentro do próprio documento (referência
 * feminina, referência masculina e a imagem orientativa do paciente). Juntas elas chegam perto do
 * teto de 1MB do Firestore, e um `setDoc` que estoura esse limite falha *depois* de o cache local
 * já ter aplicado a alteração — a tela mostra a imagem nova e ela some quando o listener
 * ressincroniza. Barrar aqui troca esse "salvou e desfez sozinho" por um erro imediato.
 */
export async function saveAnamnesisTemplate(template: AnamnesisTemplate): Promise<void> {
  const docRef = documentoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION, template.id);
  const dataToSave = cleanForFirestore({
    ...template,
    updatedAt: new Date().toISOString(),
  });

  const bytes = estimateFirestoreDocBytes(dataToSave);
  if (bytes > FIRESTORE_DOC_SAFE_BYTES) {
    throw new Error(
      `As imagens desta ficha-modelo somam ${(bytes / 1024 / 1024).toFixed(2)} MB e ultrapassam o ` +
        `limite de 1 MB por ficha. Remova uma das imagens (ou use um link de imagem em vez do ` +
        `upload) e salve novamente.`
    );
  }

  await comConfirmacaoDoServidor(setDoc(docRef, dataToSave, { merge: true }), 'da ficha-modelo');
}

/**
 * Delete a Procedure Template
 */
export async function deleteAnamnesisTemplate(templateId: string): Promise<void> {
  const docRef = documentoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION, templateId);
  await deleteDoc(docRef);
}

/** A coleção das fotos de antes e depois, para quem a alcança. `null`: não há o que juntar. */
const fotosDasPacientesAParte = (): string | null =>
  baseComFuncoes() && posso('saude') ? PATIENT_PHOTOS_COLLECTION : null;

/** As fotos como estão no banco: a gravação do cadastro só toca nelas quando mudaram. */
let fotosNoBanco: DocumentosPorId = SEM_COMPLEMENTO;

const pacienteComFotos = (paciente: Patient, fotos: DocumentosPorId): Patient => {
  const angulos = fotos.get(paciente.id)?.angulosAntesDepois as Patient['angulosAntesDepois'];
  return angulos ? { ...paciente, angulosAntesDepois: angulos } : paciente;
};

/**
 * O cadastro como ele vai para `patients` e, se mudaram, os ângulos que vão para `patient_photos`.
 * Na base antiga, tudo continua junto no cadastro.
 */
function separarFotos(patient: Patient): { cadastro: Patient; angulos?: Patient['angulosAntesDepois'] } {
  if (!baseComFuncoes()) return { cadastro: patient };
  const { angulosAntesDepois, ...cadastro } = patient;
  if (!posso('saude') || !angulosAntesDepois) return { cadastro };
  const guardados = fotosNoBanco.get(patient.id)?.angulosAntesDepois;
  return mesmoConteudo(angulosAntesDepois, guardados ?? []) ? { cadastro } : { cadastro, angulos: angulosAntesDepois };
}

const fotosRef = (pacienteId: string) => documentoDaClinica(PATIENT_PHOTOS_COLLECTION, pacienteId);

const gravarFotos = (lote: WriteBatch, pacienteId: string, angulos: NonNullable<Patient['angulosAntesDepois']>) => {
  if (angulos.length === 0) lote.delete(fotosRef(pacienteId));
  else {
    lote.set(
      fotosRef(pacienteId),
      cleanForFirestore({ angulosAntesDepois: angulos, updatedAt: new Date().toISOString() })
    );
  }
};

/**
 * Subscribe to Patients collection
 */
function subscribeToPatientsDireto(
  onUpdate: (patients: Patient[]) => void,
  onError?: (err: Error) => void
) {
  return assinarComComplemento(
    colecaoDaClinica(PATIENTS_COLLECTION),
    fotosDasPacientesAParte(),
    (snapshot, fotos) => {
      if (baseComFuncoes()) fotosNoBanco = fotos;
      const items: Patient[] = [];
      snapshot.forEach((docSnap) => {
        const patient = pacienteComFotos({ ...(docSnap.data() as Patient), id: docSnap.id }, fotos);
        // O cadastro juntado a outro é só um redirecionamento — ver `Patient.juntadoA`. O
        // arquivado só aparece no filtro Arquivo, por `subscribeToPacientesArquivadas`.
        if (!patient.juntadoA && !patient.arquivadoEm) items.push(patient);
      });
      items.sort((a, b) => a.nome.localeCompare(b.nome));
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Patients subscription offline/cota diária atingida.');
      } else {
        console.error('Patients subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

/**
 * Assinatura compartilhada de `patients`: uma única por sessão, viva entre idas e vindas de aba.
 * Ver `sharedSubscription.ts` — antes, cada montagem do módulo pagava um snapshot inteiro.
 */
export function subscribeToPatients(
  onUpdate: (data: Patient[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<Patient[]>('patients', subscribeToPatientsDireto, onUpdate, onError);
}

export interface OpcoesDoCadastro {
  /**
   * O id acabou de ser criado por quem chama (`pat-<agora>`), então o cadastro não existe no
   * servidor e não é preciso perguntar — uma ida a menos antes de gravar.
   */
  novo?: boolean;
}

/**
 * Grava (cria ou atualiza) o cadastro de uma paciente.
 *
 * Com prazo: sem ele, uma internet que cai no meio deixava "Cadastrando…" girando para sempre, com
 * o painel travado, e só recarregar a página tirava a recepção dali. O prazo vale para a operação
 * inteira — as leituras de antes também esperam o servidor. Se ele vencer, a gravação continua na
 * fila do aparelho e sobe sozinha quando a conexão voltar; quem chama deve repetir com o mesmo id,
 * para a nova tentativa cair no mesmo cadastro em vez de criar outro.
 */
export async function savePatient(patient: Patient, { novo = false }: OpcoesDoCadastro = {}): Promise<void> {
  const { cadastro, angulos } = separarFotos(patient);
  const dataToSave = cleanForFirestore({
    ...cadastro,
    updatedAt: new Date().toISOString(),
  });
  const antes = await comoEstava<Patient>(documentoDaClinica(PATIENTS_COLLECTION, patient.id));
  // Cadastro novo sobe o contador de clientes da clínica (limite do plano gratuito): ver
  // `gravarCadastroContado`. Lança `ErroDeLimiteDoPlano` quando não cabe.
  await comConfirmacaoDoServidor(
    gravarCadastroContado('patients', patient.id, dataToSave, {
      novo,
      acompanhar: (lote, nasceu) => {
        if (angulos) gravarFotos(lote, patient.id, angulos);
        registrarNoHistorico(lote, entradaDoCadastro(antes, patient, { nasceu, fotos: !!angulos }));
      },
    }),
    'do cadastro'
  );
}

/**
 * Delete a Patient
 */
export async function deletePatient(patientId: string): Promise<void> {
  const antes = await comoEstava<Patient>(documentoDaClinica(PATIENTS_COLLECTION, patientId));
  await excluirCadastroContado('patients', patientId, undefined, (lote) => {
    if (baseComFuncoes()) lote.delete(fotosRef(patientId));
    registrarNoHistorico(lote, {
      area: 'cadastro',
      acao: 'excluiu',
      alvoId: patientId,
      alvoNome: antes?.nome,
      pacienteId: patientId,
      resumo: `Excluiu o cadastro de ${antes?.nome || 'uma cliente'}`,
    });
  });
}

// ==========================================
// JUNÇÃO DE CADASTROS REPETIDOS
// ==========================================

/** Onde mora cada tipo de documento de uma paciente. Ver `utils/juncaoDePacientes.ts`. */
const COLECOES_DA_PACIENTE: Record<ColecaoDaPaciente, string> = {
  fichas: ANAMNESIS_RECORDS_COLLECTION,
  orcamentos: QUOTES_COLLECTION,
  recibos: RECEIPTS_COLLECTION,
  atendimentos: ATTENDANCES_COLLECTION,
  planos: SESSION_PLANS_COLLECTION,
  avaliacoes: EVALUATION_RECORDS_COLLECTION,
  acompanhamentos: FOLLOWUP_RECORDS_COLLECTION,
  materiais: ATTENDANCE_MATERIALS_COLLECTION,
  documentos: DOCUMENTS_COLLECTION,
};

/**
 * Pares que a equipe disse que **não** são a mesma pessoa — as duas Larissas que são mesmo duas.
 * Um documento só, com a lista de `chavePar`: vale para qualquer linha da lista, inclusive as
 * "sem cadastro", que não têm documento próprio onde guardar a marca.
 */
const PACIENTES_DISTINTAS_DOC_ID = 'pacientes_distintas';

/**
 * A coleção de documentos nasce com as regras dela. Onde ainda não foram publicadas, o banco recusa a
 * leitura, e a resposta certa é "nenhum": o arquivo e a junção não podem parar por isso.
 */
const semDocumentosAinda =
  (colecao: ColecaoDaPaciente) =>
  (erro: unknown): never[] => {
    if (colecao === 'documentos' && codigoDoErro(erro) === 'permission-denied') return [];
    throw erro;
  };

/** Folga sob o teto de 500 gravações por lote do Firestore. */
const GRAVACOES_POR_LOTE = 400;

/**
 * Avaliações, acompanhamentos, materiais e documentos (contratos, termos) destas pacientes, lidos
 * do servidor.
 *
 * Os outros documentos da junção já estão em memória — fichas, orçamentos, recibos, atendimentos e
 * planos são assinados inteiros —, mas estes só são lidos por paciente, e a junção precisa de todos.
 */
export async function getDocumentosInternosDaPaciente(
  pacienteIds: string[]
): Promise<DocumentoInterno[]> {
  const colecoes: DocumentoInterno['colecao'][] = ['avaliacoes', 'acompanhamentos', 'materiais'];
  if (ehZulia) colecoes.push('documentos');
  const leituras = colecoes.flatMap((colecao) =>
    pacienteIds.map(async (pacienteId) => {
      const consulta = query(colecaoDaClinica(COLECOES_DA_PACIENTE[colecao]), where('pacienteId', '==', pacienteId));
      const lidos = await getDocs(consulta).then((snap) => snap.docs, semDocumentosAinda(colecao));
      return lidos.map((d): DocumentoInterno => {
        const dados = d.data() as { pacienteId?: string; pacienteNome?: string };
        return { colecao, id: d.id, pacienteId: dados.pacienteId, pacienteNome: dados.pacienteNome };
      });
    })
  );
  return (await Promise.all(leituras)).flat();
}

/**
 * Grava a junção de dois cadastros: os documentos reapontados, o cadastro que fica e o
 * redirecionamento no lugar do que sai.
 *
 * A ordem é o que permite tentar de novo. Os documentos vão primeiro, em lotes; o cadastro e o
 * redirecionamento vão juntos, no último. Se a gravação cair no meio, o que já foi movido não
 * aparece de novo na próxima tentativa, e juntar outra vez termina o serviço — nenhum documento
 * fica apontando para um cadastro que sumiu.
 */
export async function gravarJuncaoDePacientes({
  atualizacoes,
  final,
  saiu,
}: {
  atualizacoes: AtualizacaoDaJuncao[];
  /** O cadastro que fica, já com os dados juntados. */
  final: Patient;
  /** O cadastro que sai, quando ele existe em `patients` — quem só tinha o nome não deixa rastro. */
  saiu?: Patient;
}): Promise<void> {
  const agora = new Date().toISOString();
  const lotes: AtualizacaoDaJuncao[][] = [];
  for (let i = 0; i < atualizacoes.length; i += GRAVACOES_POR_LOTE) {
    lotes.push(atualizacoes.slice(i, i + GRAVACOES_POR_LOTE));
  }
  // O último lote leva o cadastro, o redirecionamento, as fotos e o histórico: cinco vagas a mais.
  if (lotes.length === 0 || lotes[lotes.length - 1].length > GRAVACOES_POR_LOTE - 5) lotes.push([]);

  for (let i = 0; i < lotes.length; i++) {
    const batch = writeBatch(db);
    lotes[i].forEach((a) => batch.update(documentoDaClinica(COLECOES_DA_PACIENTE[a.colecao], a.id), a.dados));
    if (i === lotes.length - 1) {
      const { cadastro, angulos } = separarFotos(final);
      batch.set(
        documentoDaClinica(PATIENTS_COLLECTION, final.id),
        cleanForFirestore({ ...cadastro, updatedAt: agora }),
        { merge: true }
      );
      if (angulos) gravarFotos(batch, final.id, angulos);
      if (saiu && baseComFuncoes()) batch.delete(fotosRef(saiu.id));
      registrarNoHistorico(batch, {
        area: 'cadastro',
        acao: 'juntou',
        alvoId: final.id,
        alvoNome: final.nome,
        pacienteId: final.id,
        resumo: `Juntou os cadastros repetidos de ${final.nome} (${atualizacoes.length} documento${atualizacoes.length === 1 ? '' : 's'} passaram para um só)`,
      });
      if (saiu) {
        // Sem `merge`: os dados pessoais do que saiu não ficam para trás num documento público.
        batch.set(documentoDaClinica(PATIENTS_COLLECTION, saiu.id), {
          id: saiu.id,
          nome: saiu.nome,
          createdAt: saiu.createdAt,
          juntadoA: final.id,
          juntadoEm: agora,
        });
      }
    }
    await comConfirmacaoDoServidor(batch.commit(), 'da junção dos cadastros');
  }
}

// ==========================================
// ARQUIVO DE PACIENTES
// ==========================================
//
// Excluir uma paciente com documentos a manda para o arquivo, junto com eles. A decisão do que vai
// mora em `utils/arquivoDePacientes.ts`; aqui, as gravações. Arquivar é marcar (`arquivadoEm` e
// `arquivoDe`), e não mover: cada documento fica na coleção dele, com o mesmo id.

function subscribeToPacientesArquivadasDireto(
  onUpdate: (patients: Patient[]) => void,
  onError?: (err: Error) => void
) {
  // `> ''` acha toda paciente com a data gravada — e só elas: a consulta não lê a coleção inteira.
  return assinarComComplemento(
    query(colecaoDaClinica(PATIENTS_COLLECTION), where('arquivadoEm', '>', '')),
    fotosDasPacientesAParte(),
    (snapshot, fotos) => {
      const items: Patient[] = [];
      snapshot.forEach((docSnap) => {
        items.push(pacienteComFotos({ ...(docSnap.data() as Patient), id: docSnap.id }, fotos));
      });
      // A arquivada mais recente primeiro: quem acabou de sair é quem se procura.
      items.sort((a, b) => (b.arquivadoEm || '').localeCompare(a.arquivadoEm || ''));
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Pacientes arquivadas: offline/cota diária atingida.');
      } else {
        console.error('Pacientes arquivadas subscription error:', error);
      }
      onError?.(error);
    }
  );
}

/** As pacientes do arquivo — o filtro "📁 Arquivo" da lista. */
export function subscribeToPacientesArquivadas(
  onUpdate: (data: Patient[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<Patient[]>(
    'patients:arquivadas',
    subscribeToPacientesArquivadasDireto,
    onUpdate,
    onError
  );
}

/** Os documentos que estão no arquivo com ela, um grupo por coleção. */
export interface DocumentosDoArquivo {
  fichas: AnamnesisRecord[];
  orcamentos: Quote[];
  recibos: Recibo[];
  atendimentos: Attendance[];
  planos: SessionPlan[];
  avaliacoes: EvaluationRecord[];
  acompanhamentos: EvaluationRecord[];
  materiais: { id: string }[];
  documentos: DocumentoDaClinica[];
}

const COLECOES_DO_ARQUIVO = (Object.keys(COLECOES_DA_PACIENTE) as ColecaoDaPaciente[]).filter(
  (c) => ehZulia || c !== 'documentos'
);

type DocumentosBrutos = Record<ColecaoDaPaciente, { id: string; dados: Record<string, unknown> }[]>;

const consultaDoArquivo = (colecao: ColecaoDaPaciente, pacienteId: string) =>
  query(colecaoDaClinica(COLECOES_DA_PACIENTE[colecao]), where('arquivoDe', '==', pacienteId));

const documentosLidos = (brutos: DocumentosBrutos): DocumentosDoArquivo => ({
  fichas: brutos.fichas.map(({ id, dados }) => ({ ...(dados as unknown as AnamnesisRecord), id })),
  orcamentos: brutos.orcamentos.map(({ id, dados }) =>
    normalizarQuote({ ...(dados as unknown as Quote), id })
  ),
  recibos: brutos.recibos.map(({ id, dados }) =>
    normalizarRecibo({ ...(dados as unknown as Recibo), id })
  ),
  atendimentos: brutos.atendimentos.map(({ id, dados }) => ({ ...(dados as unknown as Attendance), id })),
  planos: brutos.planos.map(({ id, dados }) => ({ ...(dados as unknown as SessionPlan), id })),
  avaliacoes: brutos.avaliacoes.map(({ id, dados }) => normalizarRegistroDeFichaLido(id, dados)),
  acompanhamentos: brutos.acompanhamentos.map(({ id, dados }) =>
    normalizarRegistroDeFichaLido(id, dados)
  ),
  materiais: brutos.materiais.map(({ id }) => ({ id })),
  documentos: (brutos.documentos || []).map(({ id, dados }) => ({ ...(dados as unknown as DocumentoDaClinica), id })),
});

/**
 * Os documentos dela no arquivo, ao vivo — a página da paciente arquivada. Uma consulta por
 * coleção, todas pelo `arquivoDe`, e só enquanto a página está aberta. Responde `null` até todas
 * as coleções terem chegado, para a página não mostrar "nenhuma anamnese" no meio da leitura.
 */
export function subscribeToDocumentosDoArquivo(
  pacienteId: string,
  onUpdate: (docs: DocumentosDoArquivo | null) => void,
  onError?: (err: Error) => void
): () => void {
  const brutos: Partial<DocumentosBrutos> = {};
  const chegou = (colecao: ColecaoDaPaciente, docs: DocumentosBrutos[ColecaoDaPaciente]) => {
    brutos[colecao] = docs;
    const prontas = COLECOES_DO_ARQUIVO.every((c) => brutos[c]);
    onUpdate(prontas ? documentosLidos(brutos as DocumentosBrutos) : null);
  };
  const paradas = COLECOES_DO_ARQUIVO.map((colecao) =>
    onSnapshot(
      consultaDoArquivo(colecao, pacienteId),
      (snapshot) => chegou(colecao, snapshot.docs.map((d) => ({ id: d.id, dados: d.data() }))),
      (error) => {
        if (colecao === 'documentos' && codigoDoErro(error) === 'permission-denied') return chegou(colecao, []);
        console.error(`Arquivo (${colecao}) subscription error:`, error);
        onError?.(error);
      }
    )
  );
  onUpdate(null);
  return () => paradas.forEach((parar) => parar());
}

/** Os documentos dela no arquivo, numa leitura só — para tirar do arquivo ou apagar de vez. */
async function lerDocumentosDoArquivo(pacienteId: string): Promise<DocumentosBrutos> {
  const lidos = await Promise.all(
    COLECOES_DO_ARQUIVO.map(async (colecao) => {
      const lidos = await getDocsFromServer(consultaDoArquivo(colecao, pacienteId)).then(
        (snap) => snap.docs,
        semDocumentosAinda(colecao)
      );
      return [colecao, lidos.map((d) => ({ id: d.id, dados: d.data() }))] as const;
    })
  );
  return Object.fromEntries(lidos) as DocumentosBrutos;
}

const refDoArquivo = (d: DocumentoDoArquivo) => documentoDaClinica(COLECOES_DA_PACIENTE[d.colecao], d.id);

const emLotes = <T,>(itens: T[], tamanho: number): T[][] => {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes.length > 0 ? lotes : [[]];
};

/**
 * Manda a paciente e os documentos dela para o arquivo.
 *
 * Quase sempre é um lote só, e então tudo ou nada. Com mais de 400 documentos, o cadastro vai no
 * **primeiro** lote: se a rede cair no meio, ela já está no arquivo e o que sobrou aparece na lista
 * como "sem cadastro" com o mesmo nome — excluir de novo junta o resto a ela
 * (`cadastroDoArquivo`), em vez de deixar documentos marcados sem dona.
 *
 * O atendimento perde a marca do Google Agenda (o evento sai de lá em seguida, por quem chama):
 * tirado do arquivo, a sincronização o envia de novo se ainda for agendamento futuro.
 */
export async function gravarArquivamento({
  paciente,
  documentos,
}: {
  /** O cadastro já com `arquivadoEm` e `arquivoTotais`. Pode ser um cadastro novo. */
  paciente: Patient;
  documentos: DocumentoDoArquivo[];
}): Promise<void> {
  const agora = new Date().toISOString();
  const marca = { arquivadoEm: agora, arquivoDe: paciente.id, updatedAt: agora };
  const lotes = emLotes(documentos, GRAVACOES_POR_LOTE - 2);
  const refDoCadastro = documentoDaClinica(PATIENTS_COLLECTION, paciente.id);
  // Um cadastro que nasce no arquivo conta como cliente (o limite do plano vale para ele também).
  const cadastroNovo = (await cadastroJaExiste(refDoCadastro)) === false;

  for (let i = 0; i < lotes.length; i++) {
    const batch = writeBatch(db);
    if (i === 0) {
      const dados = cleanForFirestore({ ...separarFotos(paciente).cadastro, updatedAt: agora });
      if (cadastroNovo) await criarContado(batch, 'patients', paciente.id, dados);
      else batch.set(refDoCadastro, dados, { merge: true });
      registrarNoHistorico(batch, {
        area: 'cadastro',
        acao: 'arquivou',
        alvoId: paciente.id,
        alvoNome: paciente.nome,
        pacienteId: paciente.id,
        resumo: `Mandou ${paciente.nome} para o arquivo, com ${documentos.length} documento${documentos.length === 1 ? '' : 's'}`,
      });
    }
    lotes[i].forEach((d) =>
      batch.update(
        refDoArquivo(d),
        d.colecao === 'atendimentos' ? { ...marca, googleAgenda: deleteField() } : marca
      )
    );
    await comConfirmacaoDoServidor(batch.commit(), 'do arquivo');
  }
}

const documentosDosBrutos = (brutos: DocumentosBrutos): DocumentoDoArquivo[] =>
  COLECOES_DO_ARQUIVO.flatMap((colecao) => (brutos[colecao] || []).map(({ id }) => ({ colecao, id })));

/**
 * Tira do arquivo: apaga as duas marcas de cada documento e a do cadastro. Quem só existia como
 * nome perde o cadastro que nasceu no arquivo e volta a ser "sem cadastro", como era.
 *
 * O cadastro vai no **último** lote: se cair no meio, ela continua no arquivo com o que faltou, e
 * tirar de novo termina o serviço.
 */
export async function tirarDoArquivo(paciente: Patient): Promise<void> {
  const agora = new Date().toISOString();
  const desmarca = { arquivadoEm: deleteField(), arquivoDe: deleteField(), updatedAt: agora };
  const documentos = documentosDosBrutos(await lerDocumentosDoArquivo(paciente.id));
  const lotes = emLotes(documentos, GRAVACOES_POR_LOTE - 4);

  for (let i = 0; i < lotes.length; i++) {
    const batch = writeBatch(db);
    lotes[i].forEach((d) => batch.update(refDoArquivo(d), desmarca));
    if (i === lotes.length - 1) {
      const ref = documentoDaClinica(PATIENTS_COLLECTION, paciente.id);
      registrarNoHistorico(batch, {
        area: 'cadastro',
        acao: 'desarquivou',
        alvoId: paciente.id,
        alvoNome: paciente.nome,
        pacienteId: paciente.id,
        resumo: `Tirou ${paciente.nome} do arquivo`,
      });
      if (paciente.cadastroCriadoNoArquivo) excluirContado(batch, 'patients', paciente.id);
      else {
        batch.update(ref, {
          arquivadoEm: deleteField(),
          arquivoTotais: deleteField(),
          updatedAt: agora,
        });
      }
    }
    await comConfirmacaoDoServidor(batch.commit(), 'da saída do arquivo');
  }
}

/**
 * Apaga de vez a paciente arquivada e tudo o que foi com ela — o caso da paciente de teste.
 *
 * O cadastro sai no **último** lote, pela mesma razão de `tirarDoArquivo`: interrompido, ela
 * continua no arquivo com o que sobrou, e excluir de novo termina. De cada atendimento saem também
 * o relatório e os materiais (o id deles é o do atendimento; apagar o que não existe não é erro).
 * O custo dos orçamentos e o link dos agendamentos saem depois, fora dos lotes, como nas exclusões
 * avulsas: um documento auxiliar que não saiu não pode impedir a exclusão.
 */
export async function excluirDoArquivo(paciente: Patient): Promise<void> {
  const lidos = await lerDocumentosDoArquivo(paciente.id);
  // Os contratos e termos enviados e as provas dos aceites só o servidor apaga. Vão antes: se ele
  // não responder, nada foi apagado e ela continua no arquivo.
  if (ehZulia) await excluirDocumentosDaPaciente(paciente.id);
  const brutos: DocumentosBrutos = { ...lidos, documentos: [] };
  // O que os atendimentos dela usaram volta ao estoque antes de tudo sair.
  for (const { id } of brutos.atendimentos) await devolverAoEstoqueAntesDeApagar(id);
  const refs = documentosDosBrutos(brutos).map(refDoArquivo);
  brutos.atendimentos.forEach(({ id }) => {
    refs.push(documentoDaClinica(FOLLOWUP_RECORDS_COLLECTION, id), documentoDaClinica(ATTENDANCE_MATERIALS_COLLECTION, id));
    if (baseComFuncoes()) refs.push(documentoDaClinica(ATTENDANCE_COSTS_COLLECTION, id));
  });
  if (baseComFuncoes()) refs.push(fotosRef(paciente.id));
  const unicos = refs.filter((r, i) => refs.findIndex((o) => o.path === r.path) === i);
  const lotes = emLotes(unicos, GRAVACOES_POR_LOTE - 4);

  for (let i = 0; i < lotes.length; i++) {
    const batch = writeBatch(db);
    lotes[i].forEach((ref) => batch.delete(ref));
    // Excluir de vez libera a vaga de cliente: o contador desce junto com o cadastro.
    if (i === lotes.length - 1) {
      excluirContado(batch, 'patients', paciente.id);
      registrarNoHistorico(batch, {
        area: 'cadastro',
        acao: 'excluiu',
        alvoId: paciente.id,
        alvoNome: paciente.nome,
        pacienteId: paciente.id,
        resumo: `Excluiu de vez ${paciente.nome} e ${documentosDosBrutos(lidos).length} documentos do arquivo`,
      });
    }
    await comConfirmacaoDoServidor(batch.commit(), 'da exclusão');
  }

  const auxiliares = [
    ...brutos.orcamentos.map(({ id }) => documentoDaClinica(QUOTE_COSTS_COLLECTION, id)),
    ...brutos.atendimentos
      .map(({ dados }) => dados.linkToken)
      .filter((token): token is string => typeof token === 'string' && !!token)
      .map((token) => documentoDaClinica(APPOINTMENT_LINKS_COLLECTION, token)),
  ];
  await Promise.all(
    auxiliares.map((ref) =>
      deleteDoc(ref).catch((e) => console.warn(`Ficou para trás ao excluir do arquivo: ${ref.path}`, e))
    )
  );
}

function subscribeToParesDistintosDireto(
  onUpdate: (pares: string[]) => void,
  onError?: (err: Error) => void
) {
  return onSnapshot(
    documentoDaClinica(CLINIC_SETTINGS_COLLECTION, PACIENTES_DISTINTAS_DOC_ID),
    (snap) => onUpdate(paraArray<string>(snap.data()?.pares)),
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Pacientes distintas: offline/cota diária atingida.');
      } else {
        console.error('Pacientes distintas subscription error:', error);
      }
      onError?.(error);
    }
  );
}

/** Os pares marcados como pessoas diferentes, por `chavePar`. */
export function subscribeToParesDistintos(
  onUpdate: (pares: string[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<string[]>(
    'pacientes_distintas',
    subscribeToParesDistintosDireto,
    onUpdate,
    onError
  );
}

/** "Não são a mesma pessoa": o par sai do quadro de repetidos e não volta. */
export async function marcarComoDistintos(chave: string): Promise<void> {
  await comConfirmacaoDoServidor(
    setDoc(
      documentoDaClinica(CLINIC_SETTINGS_COLLECTION, PACIENTES_DISTINTAS_DOC_ID),
      { pares: arrayUnion(chave) },
      { merge: true }
    ),
    'da marcação'
  );
}

/**
 * Subscribe to Anamnesis Records (Consultations)
 */
function subscribeToAnamnesisRecordsDireto(
  onUpdate: (records: AnamnesisRecord[]) => void,
  onError?: (err: Error) => void
) {
  const colRef = colecaoDaClinica(ANAMNESIS_RECORDS_COLLECTION);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items: AnamnesisRecord[] = [];
      snapshot.forEach((docSnap) => {
        if (estaNoArquivo(docSnap)) return;
        items.push({ ...(docSnap.data() as AnamnesisRecord), id: docSnap.id });
      });
      // Sort newest first by dataAtendimento or createdAt
      items.sort((a, b) => new Date(b.dataAtendimento || b.createdAt).getTime() - new Date(a.dataAtendimento || a.createdAt).getTime());
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Anamnesis records subscription offline/cota diária atingida.');
      } else {
        console.error('Anamnesis records subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

/**
 * Assinatura compartilhada de `anamnesis_records`: uma única por sessão, viva entre idas e vindas de aba.
 * Ver `sharedSubscription.ts` — antes, cada montagem do módulo pagava um snapshot inteiro.
 */
export function subscribeToAnamnesisRecords(
  onUpdate: (data: AnamnesisRecord[]) => void,
  onError?: (err: Error) => void
) {
  const fechado = semAcesso('saude', onUpdate);
  if (fechado) return fechado;
  return subscribeShared<AnamnesisRecord[]>('anamnesis_records', subscribeToAnamnesisRecordsDireto, onUpdate, onError);
}

/**
 * As anamneses a partir de uma data — a linha do tempo da tela Hoje.
 *
 * Não é a coleção inteira de propósito: a tela Hoje é a primeira depois do login, e a linha dela
 * mostra no máximo 30 dias. Assinar tudo faria todo mundo pagar a história inteira da clínica
 * todo dia, inclusive quem só abriu o app para ver a agenda.
 *
 * `dataAtendimento` fica em "YYYY-MM-DD" ou em ISO completo, conforme a origem da ficha — os dois
 * começam pela data e ordenam como texto, então a comparação vale para ambos.
 */
export function subscribeToAnamnesisRecordsDesde(
  desde: string,
  onUpdate: (data: AnamnesisRecord[]) => void,
  onError?: (err: Error) => void
) {
  const fechado = semAcesso('saude', onUpdate);
  if (fechado) return fechado;
  return subscribeShared<AnamnesisRecord[]>(
    `anamnesis_records:desde:${desde}`,
    (dados, erro) =>
      onSnapshot(
        query(colecaoDaClinica(ANAMNESIS_RECORDS_COLLECTION), where('dataAtendimento', '>=', desde)),
        (snapshot) => {
          const items: AnamnesisRecord[] = [];
          snapshot.forEach((docSnap) => {
            if (estaNoArquivo(docSnap)) return;
            items.push({ ...(docSnap.data() as AnamnesisRecord), id: docSnap.id });
          });
          dados(items);
        },
        (error) => {
          if (isQuotaOrOfflineError(error)) {
            console.warn('Anamnesis records (desde) offline/cota diária atingida.');
          } else {
            console.error('Anamnesis records (desde) subscription error:', error);
          }
          erro(error);
        }
      ),
    onUpdate,
    onError
  );
}

/**
 * Save or update an Anamnesis Record
 */
export async function saveAnamnesisRecord(record: AnamnesisRecord): Promise<void> {
  const docRef = documentoDaClinica(ANAMNESIS_RECORDS_COLLECTION, record.id);
  const dataToSave: Record<string, any> = cleanForFirestore({
    ...record,
    updatedAt: new Date().toISOString(),
  });
  // `fotoUrl` is a legacy mirror of `fotoPacienteUrl` kept only for records saved before that field
  // existed. Once `fotoPacienteUrl` is set we don't need a second copy of the same base64 photo —
  // every read site already falls back to `fotoUrl` — and keeping both wastes precious room inside
  // Firestore's 1MB per-document limit, which photos (and their annotated versions) can hit fast.
  // `merge: true` only adds/overwrites keys present in the payload, so omitting the key would leave
  // any previously-stored `fotoUrl` in place; `deleteField()` is required to actually reclaim it.
  if (record.fotoPacienteUrl) {
    dataToSave.fotoUrl = deleteField();
  }
  await comConfirmacaoDoServidor(setDoc(docRef, dataToSave, { merge: true }), 'da ficha');
}

/**
 * Delete an Anamnesis Record
 */
export async function deleteAnamnesisRecord(recordId: string): Promise<void> {
  const docRef = documentoDaClinica(ANAMNESIS_RECORDS_COLLECTION, recordId);
  const antes = await comoEstava<AnamnesisRecord>(docRef);
  const lote = writeBatch(db);
  lote.delete(docRef);
  registrarNoHistorico(lote, entradaDaExclusaoDaFicha('a anamnese', recordId, antes));
  await lote.commit();
}

// ==========================================
// ONE-TIME FETCHES — usados pela página pública de preenchimento (sem login),
// que não deve assinar coleções inteiras em tempo real.
// ==========================================

/**
 * Fetch a single Anamnesis Template by ID (one-time).
 */
export async function getAnamnesisTemplateById(templateId: string): Promise<AnamnesisTemplate | null> {
  const docRef = documentoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION, templateId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return null;
  // Mesma normalização de exibição da assinatura em tempo real: agora que ninguém reescreve a
  // categoria no banco, quem lê avulso precisa normalizar por conta própria — é por aqui que a
  // página pública da paciente carrega a ficha, e é lá que uma tela branca é mais cara.
  return normalizarTemplateLido({ ...(snap.data() as AnamnesisTemplate), id: snap.id });
}

/**
 * Fetch all Anamnesis Records for a given patient (one-time, unordered — sort client-side).
 * Used to find/prefill a patient's most recent record and to detect an existing record
 * for a given template so the same public link can be reopened to keep editing.
 */
export async function getRecordsForPatient(patientId: string): Promise<AnamnesisRecord[]> {
  if (!posso('saude')) return [];
  const q = query(colecaoDaClinica(ANAMNESIS_RECORDS_COLLECTION), where('pacienteId', '==', patientId));
  const snap = await getDocs(q);
  const items: AnamnesisRecord[] = [];
  snap.forEach((docSnap) => {
    items.push({ ...(docSnap.data() as AnamnesisRecord), id: docSnap.id });
  });
  items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return items;
}

/**
 * Fetch General Questions once (no live subscription) — used by the public form page.
 */
export async function getGeneralQuestionsOnce(): Promise<AnamnesisQuestion[]> {
  const q = query(colecaoDaClinica(ANAMNESIS_GENERAL_QUESTIONS_COLLECTION), orderBy('ordem', 'asc'));
  const snap = await getDocs(q);
  const items: AnamnesisQuestion[] = [];
  snap.forEach((docSnap) => {
    items.push({ ...(docSnap.data() as AnamnesisQuestion), id: docSnap.id });
  });
  return items;
}

/**
 * Fetch the Clinic Profile once (no live subscription) — used by the public form page.
 *
 * Tenta primeiro o espelho público (legível sem login) e só então o documento principal, que
 * funciona quando quem chama é a equipe autenticada. Nunca lança: a marca da clínica é enfeite
 * na página da paciente, e uma leitura negada pelas regras não pode impedir a ficha de abrir —
 * era justamente isso que deixava o link público preso em "Carregando...".
 */
export async function getClinicProfileOnce(): Promise<ClinicProfile | null> {
  try {
    const publicSnap = await getDoc(documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_PUBLIC_PROFILE_DOC_ID));
    if (publicSnap.exists()) return publicSnap.data() as ClinicProfile;
  } catch (err) {
    console.warn('Espelho público do perfil da clínica indisponível:', err);
  }

  try {
    const snap = await getDoc(documentoDaClinica(CLINIC_SETTINGS_COLLECTION, CLINIC_SETTINGS_DOC_ID));
    if (snap.exists()) return snap.data() as ClinicProfile;
  } catch (err) {
    console.warn('Perfil da clínica não pôde ser lido (esperado sem login):', err);
  }

  return null;
}

// ==========================================
// ORÇAMENTOS
// ==========================================

/**
 * Subscribe to Quotes collection (mais recentes primeiro).
 */
function subscribeToQuotesDireto(
  onUpdate: (quotes: Quote[]) => void,
  onError?: (err: Error) => void
) {
  const colRef = colecaoDaClinica(QUOTES_COLLECTION);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items: Quote[] = [];
      snapshot.forEach((docSnap) => {
        if (estaNoArquivo(docSnap)) return;
        items.push(normalizarQuote({ ...(docSnap.data() as Quote), id: docSnap.id }));
      });
      items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Quotes subscription offline/cota diária atingida.');
      } else {
        console.error('Quotes subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

/**
 * Assinatura compartilhada de `quotes`: uma única por sessão, viva entre idas e vindas de aba.
 * Ver `sharedSubscription.ts` — a lista de orçamentos é lida tanto pelo painel de Orçamentos
 * quanto pela página do paciente, e sem isto alternar entre as duas pagava um snapshot inteiro
 * da coleção a cada troca.
 */
export function subscribeToQuotes(
  onUpdate: (data: Quote[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<Quote[]>('quotes', subscribeToQuotesDireto, onUpdate, onError);
}

/**
 * Cria o orçamento e reserva o número na mesma transação: se a gravação falhar,
 * a sequência não avança e nenhum número fica queimado. A sequência reinicia a
 * cada ano, e o ID é aleatório porque é ele que torna o link público secreto.
 */
export async function createQuote(draft: QuoteDraft): Promise<Quote> {
  const emissao = new Date(draft.dataEmissao);
  const ano = isNaN(emissao.getTime()) ? new Date().getFullYear() : emissao.getFullYear();
  const counterRef = documentoDaClinica(COUNTERS_COLLECTION, `quotes_${ano}`);
  const id = crypto.randomUUID();
  const quoteRef = documentoDaClinica(QUOTES_COLLECTION, id);

  return await runTransaction(db, async (tx) => {
    const counterSnap = await tx.get(counterRef);
    const ultimo = counterSnap.exists() ? Number(counterSnap.data().ultimo) || 0 : 0;
    const sequencia = ultimo + 1;

    const quote: Quote = {
      ...draft,
      id,
      numero: formatQuoteNumber(ano, sequencia),
      ano,
      sequencia,
      status: 'rascunho',
      createdAt: new Date().toISOString(),
    };

    tx.set(counterRef, { ultimo: sequencia }, { merge: true });
    tx.set(quoteRef, cleanForFirestore(quote));
    registrarNoHistorico(tx, entradaDoOrcamento('criou', quote));
    return quote;
  });
}

/**
 * Atualiza um orçamento existente. Só faz sentido em rascunho — depois de enviado
 * a interface bloqueia a edição e o caminho passa a ser a substituição.
 */
export async function updateQuote(quote: Quote, draft: QuoteDraft): Promise<Quote> {
  const atualizado: Quote = { ...quote, ...draft, updatedAt: new Date().toISOString() };
  const lote = writeBatch(db);
  // Sem merge: campos removidos (desconto desmarcado, item excluído) precisam sumir
  lote.set(documentoDaClinica(QUOTES_COLLECTION, quote.id), cleanForFirestore(atualizado));
  registrarNoHistorico(lote, entradaDaEdicaoDoOrcamento(quote, atualizado));
  await lote.commit();
  return atualizado;
}

/**
 * Muda campos de um orçamento com o registro no histórico, no mesmo lote. `entrada` recebe o
 * orçamento como estava no aparelho; sem ele no cache, muda sem registro — nada é bloqueado por isso.
 */
async function atualizarOrcamento(
  quoteId: string,
  campos: Record<string, unknown>,
  entrada: (antes: Quote) => Parameters<typeof registrarNoHistorico>[1]
): Promise<void> {
  const ref = documentoDaClinica(QUOTES_COLLECTION, quoteId);
  const antes = await comoEstava<Quote>(ref);
  const lote = writeBatch(db);
  lote.update(ref, campos);
  if (antes) registrarNoHistorico(lote, entrada(normalizarQuote(antes)));
  await lote.commit();
}

/** Marca o orçamento como enviado na primeira vez que o link é compartilhado. */
export async function markQuoteAsSent(quoteId: string): Promise<void> {
  await atualizarOrcamento(
    quoteId,
    {
      status: 'enviado' as QuoteStoredStatus,
      enviadoEm: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    (q) => entradaDoOrcamento('enviou', q)
  );
}

/**
 * A cliente pagou. `pagoEm` é a data informada pela profissional — é ela que o faturamento do mês
 * soma. O comprovante é opcional aqui e pode chegar depois, por `anexarComprovanteAoQuote`.
 *
 * `aceitoEm` sai junto: é o campo do status antigo, e deixá-lo no documento faria o orçamento
 * ter duas datas de entrada de dinheiro.
 */
export async function marcarQuoteComoPago(
  quoteId: string,
  pagoEm: string,
  comprovante?: QuoteComprovante
): Promise<void> {
  await atualizarOrcamento(
    quoteId,
    {
      status: 'pago' as QuoteStoredStatus,
      pagoEm,
      comprovante: comprovante ? cleanForFirestore(comprovante) : deleteField(),
      recusadoEm: deleteField(),
      aceitoEm: deleteField(),
      updatedAt: new Date().toISOString(),
    },
    (q) => entradaDoDesfechoDoOrcamento(q, 'pago', 'Marcou como pago')
  );
}

/** A cliente recusou. O link dela continua mostrando o orçamento como estava. */
export async function marcarQuoteComoRecusado(quoteId: string): Promise<void> {
  const agora = new Date().toISOString();
  await atualizarOrcamento(
    quoteId,
    {
      status: 'recusado' as QuoteStoredStatus,
      recusadoEm: agora,
      pagoEm: deleteField(),
      comprovante: deleteField(),
      aceitoEm: deleteField(),
      updatedAt: agora,
    },
    (q) => entradaDoDesfechoDoOrcamento(q, 'recusado', 'Marcou como recusado')
  );
}

/**
 * Desfaz o pagamento ou a recusa marcados por engano: o orçamento volta para enviado (ou para
 * rascunho, se nunca foi compartilhado). As datas saem junto — um `pagoEm` sobrevivente num
 * orçamento reaberto faria o mês fechar com dinheiro que ninguém recebeu. O arquivo do
 * comprovante, se havia, quem apaga é quem chama (`apagarComprovante`).
 */
export async function desfazerDesfechoDoQuote(quote: Quote): Promise<void> {
  await atualizarOrcamento(
    quote.id,
    {
      status: statusAntesDoDesfecho(quote),
      pagoEm: deleteField(),
      comprovante: deleteField(),
      recusadoEm: deleteField(),
      aceitoEm: deleteField(),
      // Desfazer o pagamento leva os recibos junto (quem chama os exclui), e com eles os recebimentos
      recebimentos: deleteField(),
      updatedAt: new Date().toISOString(),
    },
    (q) => entradaDoDesfechoDoOrcamento(q, statusAntesDoDesfecho(quote), 'Desfez a situação de')
  );
}

/**
 * Refaz, a partir das notas de recibo, o quanto já entrou de um orçamento **parcelado sem cartão**
 * — e o status dele, que acompanha a soma:
 *
 * - alcançou o total: **pago**, com `pagoEm` no dia do último pagamento;
 * - entrou alguma coisa, mas não tudo: **enviado** (um rascunho que recebe a entrada sai do
 *   rascunho e trava a edição; um pago que perdeu um recibo volta a enviado);
 * - não entrou nada (o único recibo foi excluído): volta para onde estava antes do desfecho.
 *
 * `recibos` são os recibos do orçamento como estão agora — quem chama já trocou o recém-salvo ou
 * tirou o recém-excluído, porque a assinatura ainda não os trouxe. Orçamento que não é parcelado
 * não muda: nele quem marca o pago é a profissional.
 */
export async function sincronizarRecebimentosDoOrcamento(
  quoteId: string,
  recibos: Recibo[]
): Promise<void> {
  const ref = documentoDaClinica(QUOTES_COLLECTION, quoteId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const quote = normalizarQuote({ ...(snap.data() as Quote), id: snap.id });
  if (!ehParcelado(quote)) return;

  const recebimentos: QuoteRecebimento[] = recibos
    .filter((r) => r.quoteId === quoteId && r.valor > 0)
    .sort((a, b) => (a.dataPagamento + a.createdAt).localeCompare(b.dataPagamento + b.createdAt))
    .map((r) => ({ reciboId: r.id, numero: r.numero, data: r.dataPagamento, valor: r.valor }));
  const progresso = progressoDoParcelamento(quote, recebimentos);
  const agora = new Date().toISOString();
  const gravar = async (campos: Record<string, unknown> & { status?: QuoteStoredStatus }) => {
    const lote = writeBatch(db);
    lote.update(ref, campos);
    // O recibo já tem o registro dele; aqui só entra a mudança de situação que ele causou.
    if (campos.status && campos.status !== quote.status) {
      registrarNoHistorico(
        lote,
        entradaDoDesfechoDoOrcamento(quote, campos.status, 'Os recibos mudaram a situação de')
      );
    }
    await lote.commit();
  };

  if (recebimentos.length === 0) {
    await gravar({
      recebimentos: deleteField(),
      ...(quote.status === 'pago' || (quote.status === 'enviado' && !quote.enviadoEm)
        ? { status: statusAntesDoDesfecho(quote), pagoEm: deleteField() }
        : {}),
      updatedAt: agora,
    });
    return;
  }

  if (progresso?.completo) {
    const ultimo = recebimentos[recebimentos.length - 1].data;
    await gravar({
      recebimentos,
      status: 'pago' as QuoteStoredStatus,
      pagoEm: new Date(`${ultimo}T12:00:00`).toISOString(),
      recusadoEm: deleteField(),
      aceitoEm: deleteField(),
      updatedAt: agora,
    });
    return;
  }

  await gravar({
    recebimentos,
    status: 'enviado' as QuoteStoredStatus,
    pagoEm: deleteField(),
    recusadoEm: deleteField(),
    updatedAt: agora,
  });
}

/** Anexa, troca ou (com `null`) remove o comprovante de um orçamento já pago. */
export async function anexarComprovanteAoQuote(
  quoteId: string,
  comprovante: QuoteComprovante | null
): Promise<void> {
  await atualizarOrcamento(
    quoteId,
    {
      comprovante: comprovante ? cleanForFirestore(comprovante) : deleteField(),
      updatedAt: new Date().toISOString(),
    },
    (q) => entradaDoComprovante(q, !!comprovante)
  );
}

/** Cancela um orçamento já enviado — o "excluir" de quem já saiu da clínica. */
export async function cancelarQuote(quoteId: string): Promise<void> {
  await atualizarOrcamento(
    quoteId,
    { status: 'cancelado' as QuoteStoredStatus, updatedAt: new Date().toISOString() },
    (q) => entradaDoOrcamento('cancelou', q)
  );
}

/**
 * Exclusão de rascunho ou orçamento cancelado — e do custo estimado dele.
 *
 * O custo sai depois, e fora do mesmo lote: se a regra de `quote_costs` ainda não tiver sido
 * publicada, a exclusão do orçamento não pode falhar por causa dele. Um custo órfão só ocupa
 * espaço; um orçamento que não sai da lista é um problema na frente da equipe.
 */
export async function deleteQuote(quoteId: string): Promise<void> {
  const ref = documentoDaClinica(QUOTES_COLLECTION, quoteId);
  const antes = await comoEstava<Quote>(ref);
  const lote = writeBatch(db);
  lote.delete(ref);
  if (antes) registrarNoHistorico(lote, entradaDoOrcamento('excluiu', normalizarQuote(antes)));
  await lote.commit();
  // Quem não alcança o custo deixa-o para trás: ninguém o vê sem o orçamento.
  if (!posso('custos')) return;
  await deleteDoc(documentoDaClinica(QUOTE_COSTS_COLLECTION, quoteId)).catch((e) =>
    console.warn('O orçamento saiu, mas o custo estimado dele não:', e)
  );
}

/** O custo estimado de um orçamento, ou `null`. Leitura direta: o id é o do orçamento. */
export async function getCustoDoOrcamento(quoteId: string): Promise<CustoDoOrcamento | null> {
  if (!posso('custos')) return null;
  const snap = await getDoc(documentoDaClinica(QUOTE_COSTS_COLLECTION, quoteId));
  if (!snap.exists()) return null;
  const bruto = snap.data() as Record<string, unknown>;
  return {
    id: snap.id,
    quoteId: String(bruto.quoteId || snap.id),
    itens: paraArray<CustoDoOrcamento['itens'][number]>(bruto.itens).map((i) => ({
      quoteItemId: i.quoteItemId,
      materiais: paraArray<CustoDoOrcamento['itens'][number]['materiais'][number]>(i.materiais),
    })),
    custoTotal: Number(bruto.custoTotal) || 0,
    valorClienteTotal: Number(bruto.valorClienteTotal) || 0,
    updatedAt: bruto.updatedAt as string | undefined,
  };
}

/** Grava o custo estimado. Sem linha nenhuma, apaga: custo vazio é a ausência dele. */
export async function saveCustoDoOrcamento(custo: CustoDoOrcamento): Promise<void> {
  if (!posso('custos')) return;
  const ref = documentoDaClinica(QUOTE_COSTS_COLLECTION, custo.quoteId);
  if (custo.itens.length === 0) {
    await deleteDoc(ref);
    return;
  }
  await setDoc(ref, cleanForFirestore({ ...custo, id: custo.quoteId, updatedAt: new Date().toISOString() }));
}

/**
 * Substitui um orçamento: cria um novo com número próprio e liga os dois. O antigo
 * continua existindo — o link que a paciente já tem passa a apontar para o novo.
 */
export async function replaceQuote(
  anterior: Quote,
  draft: QuoteDraft
): Promise<Quote> {
  const novo = await createQuote({ ...draft, itens: clonarItens(draft.itens) });

  const novoComVinculo: Quote = {
    ...novo,
    substituiu: { id: anterior.id, numero: anterior.numero },
  };

  const batch = writeBatch(db);
  batch.update(documentoDaClinica(QUOTES_COLLECTION, novo.id), {
    substituiu: { id: anterior.id, numero: anterior.numero },
  });
  batch.update(documentoDaClinica(QUOTES_COLLECTION, anterior.id), {
    substituidoPor: { id: novo.id, numero: novo.numero },
    updatedAt: new Date().toISOString(),
  });
  registrarNoHistorico(batch, entradaDaSubstituicao(anterior, novo));
  await batch.commit();

  return novoComVinculo;
}

/** Busca um orçamento pelo ID — usado pela página pública do link. */
export async function getQuoteById(quoteId: string): Promise<Quote | null> {
  const snap = await getDoc(documentoDaClinica(QUOTES_COLLECTION, quoteId));
  if (!snap.exists()) return null;
  return normalizarQuote({ ...(snap.data() as Quote), id: snap.id });
}


// ==========================================
// NOTAS DE RECIBO
// ==========================================

function subscribeToRecibosDireto(
  onUpdate: (recibos: Recibo[]) => void,
  onError?: (err: Error) => void
) {
  return onSnapshot(
    colecaoDaClinica(RECEIPTS_COLLECTION),
    (snapshot) => {
      const items: Recibo[] = [];
      snapshot.forEach((docSnap) => {
        if (estaNoArquivo(docSnap)) return;
        items.push(normalizarRecibo({ ...(docSnap.data() as Recibo), id: docSnap.id }));
      });
      // Mais recentes primeiro: pelo dia do pagamento, e no mesmo dia pela emissão
      items.sort((a, b) =>
        (b.dataPagamento + b.createdAt).localeCompare(a.dataPagamento + a.createdAt)
      );
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Recibos: offline/cota diária atingida.');
      } else {
        console.error('Recibos subscription error:', error);
      }
      onError?.(error);
    }
  );
}

/** Assinatura compartilhada de `receipts` — a tela de Orçamentos e a página da paciente leem a mesma. */
export function subscribeToRecibos(
  onUpdate: (data: Recibo[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<Recibo[]>('receipts', subscribeToRecibosDireto, onUpdate, onError);
}

/**
 * Emite o recibo e reserva o número na mesma transação, como o orçamento: falhou a gravação, a
 * sequência não anda. Numeração própria (`counters/receipts_<ano>`), reiniciando a cada ano.
 *
 * O id vem de quem chama porque o comprovante sobe **antes**, para a pasta do recibo — e o
 * recibo só é gravado se o arquivo tiver chegado.
 */
export async function criarRecibo(id: string, draft: ReciboDraft): Promise<Recibo> {
  const ano = new Date().getFullYear();
  const counterRef = documentoDaClinica(COUNTERS_COLLECTION, `receipts_${ano}`);
  const reciboRef = documentoDaClinica(RECEIPTS_COLLECTION, id);

  return await comConfirmacaoDoServidor(
    runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const ultimo = counterSnap.exists() ? Number(counterSnap.data().ultimo) || 0 : 0;
      const sequencia = ultimo + 1;

      const recibo: Recibo = {
        ...draft,
        id,
        numero: formatQuoteNumber(ano, sequencia),
        ano,
        sequencia,
        createdAt: new Date().toISOString(),
      };

      tx.set(counterRef, { ultimo: sequencia }, { merge: true });
      tx.set(reciboRef, cleanForFirestore(recibo));
      registrarNoHistorico(tx, entradaDoRecibo('criou', recibo));
      return recibo;
    }),
    'do recibo'
  );
}

/** Corrige um recibo já emitido. Número e emissão ficam; o resto é o que o formulário mandou. */
export async function atualizarRecibo(recibo: Recibo, draft: ReciboDraft): Promise<Recibo> {
  const atualizado: Recibo = {
    ...draft,
    id: recibo.id,
    numero: recibo.numero,
    ano: recibo.ano,
    sequencia: recibo.sequencia,
    createdAt: recibo.createdAt,
    updatedAt: new Date().toISOString(),
  };
  const lote = writeBatch(db);
  // Sem merge: o comprovante removido e a observação apagada precisam sumir do documento
  lote.set(documentoDaClinica(RECEIPTS_COLLECTION, recibo.id), cleanForFirestore(atualizado));
  registrarNoHistorico(lote, entradaDaEdicaoDoRecibo(recibo, atualizado));
  await comConfirmacaoDoServidor(lote.commit(), 'do recibo');
  return atualizado;
}

/** Exclui o recibo. O arquivo do comprovante, se havia, quem apaga é quem chama. */
export async function excluirRecibo(reciboId: string): Promise<void> {
  const ref = documentoDaClinica(RECEIPTS_COLLECTION, reciboId);
  const antes = await comoEstava<Recibo>(ref);
  const lote = writeBatch(db);
  lote.delete(ref);
  if (antes) registrarNoHistorico(lote, entradaDoRecibo('excluiu', normalizarRecibo(antes)));
  await lote.commit();
}


// ==========================================
// ATENDIMENTOS E PLANOS DE SESSÃO
// ==========================================

/**
 * Atendimentos da clínica inteira, numa assinatura compartilhada como as demais.
 *
 * Coleção raiz e não subcoleção de `patients` por duas razões: a lista de clientes precisa saber
 * a última interação de todo mundo de uma vez (uma subcoleção exigiria uma leitura por paciente),
 * e a agenda que vem depois consulta por data atravessando pacientes.
 */
function subscribeToAttendancesDireto(
  onUpdate: (data: Attendance[]) => void,
  onError?: (err: Error) => void
) {
  return assinarComComplemento(
    colecaoDaClinica(ATTENDANCES_COLLECTION),
    baseComFuncoes() && posso('custos') ? ATTENDANCE_COSTS_COLLECTION : null,
    (snapshot, custos) => {
      const items: Attendance[] = [];
      snapshot.forEach((docSnap) => {
        if (estaNoArquivo(docSnap)) return;
        const atendimento = { ...(docSnap.data() as Attendance), id: docSnap.id };
        const custo = custos.get(docSnap.id)?.custoMateriais;
        items.push(custo === undefined ? atendimento : { ...atendimento, custoMateriais: numeroLido(custo) });
      });
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Attendances subscription offline/cota diária atingida.');
      } else {
        console.error('Attendances subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

export function subscribeToAttendances(
  onUpdate: (data: Attendance[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<Attendance[]>(
    'attendances',
    subscribeToAttendancesDireto,
    onUpdate,
    onError
  );
}

/**
 * O documento de um atendimento como ele vai para o banco, com os campos que precisam ser
 * apagados de propósito (a gravação é `merge: true`, onde um campo ausente fica como estava).
 */
function dadosDoAtendimento(
  attendance: Attendance,
  opcoes?: { limparConfirmacao?: boolean }
): Record<string, unknown> {
  const dataToSave: Record<string, unknown> = cleanForFirestore({
    ...attendance,
    updatedAt: new Date().toISOString(),
  });
  /**
   * Mudar a data ou a hora de um agendamento derruba tudo o que a paciente respondeu: ela disse
   * que vinha (ou não vinha, ou pediu outro dia) para **aquele** horário.
   *
   * Precisa ser explícito porque a gravação é `merge: true` e `cleanForFirestore` descarta
   * `undefined` — sem o sentinela, o campo simplesmente sobreviveria. E o sentinela entra depois
   * da limpeza: ele é um objeto, e passar por lá o transformaria num `{}` que o Firestore recusa.
   */
  if (opcoes?.limparConfirmacao) {
    dataToSave.confirmadoEm = deleteField();
    dataToSave.avisoAusenciaEm = deleteField();
    dataToSave.pedidoRemarcacao = deleteField();
  }
  // `remarcado` é estado final: o link passa para o agendamento que nasce ao lado. Se este
  // registro continuasse com o token, qualquer gravação futura dele puxaria o link de volta.
  if (attendance.status === 'remarcado') dataToSave.linkToken = deleteField();
  // O custo do material tem o documento dele: não volta para cá por uma edição do atendimento.
  if (baseComFuncoes()) delete dataToSave.custoMateriais;
  // Tirar o último procedimento a mais precisa apagar a lista: pelo mesmo `merge: true` acima, uma
  // lista ausente deixaria a antiga intacta e o procedimento removido voltaria na agenda.
  if (!attendance.procedimentosAdicionais?.length) {
    dataToSave.procedimentosAdicionais = deleteField();
  }
  // Pelo mesmo motivo, o "Desvincular" do plano no formulário só vale se o campo for apagado.
  if (!attendance.planoId) dataToSave.planoId = deleteField();
  // Os focos vão sempre como lista (o `foco` único de antes vira lista na primeira gravação), e
  // tirar o último apaga o campo.
  const focos = focosDe(attendance);
  dataToSave.focos = focos.length > 0 ? focos : deleteField();
  dataToSave.foco = deleteField();
  return dataToSave;
}

export async function saveAttendance(
  attendance: Attendance,
  opcoes?: { limparConfirmacao?: boolean }
): Promise<void> {
  const docRef = documentoDaClinica(ATTENDANCES_COLLECTION, attendance.id);
  // Com confirmação do servidor por causa da agenda: uma gravação barrada pela cota fica na fila
  // local e a promise nunca resolve, então a tela mostraria o horário reservado sem que nada
  // tivesse chegado ao banco — e a recepção marcaria outra paciente em cima.
  const antes = await comoEstava<Attendance>(docRef);
  const lote = writeBatch(db);
  lote.set(docRef, dadosDoAtendimento(attendance, opcoes), { merge: true });
  registrarNoHistorico(lote, entradaDoAtendimento(antes, attendance));
  await comConfirmacaoDoServidor(lote.commit(), 'do atendimento');
  await sincronizarLinkDoAtendimento(
    attendance,
    opcoes?.limparConfirmacao ? apagarRespostaDoLink() : {}
  );
}

/**
 * Grava a visita inteira — um atendimento por procedimento (`utils/visitas.ts`) — num lote só, e o
 * link da cliente uma vez, com todos. `removidos` são os atendimentos da visita que saíram no
 * formulário (o procedimento tirado da lista): saem com o relatório e os materiais deles.
 */
export async function salvarVisita(
  registros: Attendance[],
  opcoes?: { limparConfirmacao?: boolean; removidos?: Attendance[] }
): Promise<void> {
  if (registros.length === 0) return;
  const refs = registros.map((r) => documentoDaClinica(ATTENDANCES_COLLECTION, r.id));
  const antes = await Promise.all(refs.map((ref) => comoEstava<Attendance>(ref)));
  const batch = writeBatch(db);
  registros.forEach((r, i) => {
    batch.set(refs[i], dadosDoAtendimento(r, { limparConfirmacao: opcoes?.limparConfirmacao }), { merge: true });
    registrarNoHistorico(batch, entradaDoAtendimento(antes[i], r));
  });
  await comConfirmacaoDoServidor(batch.commit(), 'do atendimento');
  for (const removido of opcoes?.removidos || []) {
    await deleteAttendance(removido, { semLink: true });
  }
  await sincronizarLinkDoAtendimento(
    registros[0],
    opcoes?.limparConfirmacao ? apagarRespostaDoLink() : {},
    registros
  );
}

/**
 * Os atendimentos da visita de `a`, lidos do banco (os vivos, ou os remarcados, como ele), na
 * ordem da visita. Sem grupo, é ele só. É o que deixa o link, a remarcação e a exclusão tratarem a
 * visita inteira sem quem chama precisar ter a lista à mão.
 */
async function membrosDaVisitaNoBanco(a: Attendance): Promise<Attendance[]> {
  if (!a.grupoId) return [a];
  try {
    const snap = await getDocs(
      query(colecaoDaClinica(ATTENDANCES_COLLECTION), where('grupoId', '==', a.grupoId))
    );
    const lista: Attendance[] = [];
    snap.forEach((d) => lista.push(d.id === a.id ? a : { ...(d.data() as Attendance), id: d.id }));
    return membrosDaVisita(a, lista);
  } catch (e) {
    console.warn('Não foi possível ler os outros atendimentos da visita:', e);
    return [a];
  }
}

/** A visita de `a` como um atendimento só — o que a mensagem do WhatsApp mostra à cliente. */
export async function visitaDoAtendimento(a: Attendance): Promise<Attendance> {
  return visitaComoUmAtendimento(await membrosDaVisitaNoBanco(a));
}

/**
 * Apaga a visita e o que só existe por causa dela: o acompanhamento e os materiais usados.
 *
 * Recebe o atendimento inteiro, e não só o id, por causa das marcas: o documento dependente só
 * entra no lote quando a marca diz que ele existe. Apagar às cegas um documento de uma coleção
 * cuja regra ainda não foi publicada derrubaria o lote inteiro — e a visita junto.
 */
export async function deleteAttendance(
  atendimento: Attendance,
  opcoes?: { semLink?: boolean }
): Promise<void> {
  if (atendimento.materiaisRegistradosEm) await devolverAoEstoqueAntesDeApagar(atendimento.id);
  const batch = writeBatch(db);
  batch.delete(documentoDaClinica(ATTENDANCES_COLLECTION, atendimento.id));
  if (atendimento.acompanhamentoPreenchidoEm) {
    batch.delete(documentoDaClinica(FOLLOWUP_RECORDS_COLLECTION, atendimento.id));
  }
  if (atendimento.materiaisRegistradosEm) {
    batch.delete(documentoDaClinica(ATTENDANCE_MATERIALS_COLLECTION, atendimento.id));
    if (baseComFuncoes()) batch.delete(documentoDaClinica(ATTENDANCE_COSTS_COLLECTION, atendimento.id));
  }
  registrarNoHistorico(batch, entradaDaExclusaoDoAtendimento(atendimento));
  await batch.commit();

  // O evento do Google Agenda também fica de fora: é um espelho, e o Google fora do ar não pode
  // impedir a exclusão. Sem esperar — a tela não precisa aguardar o Google responder.
  void removerDoGoogleAgenda(atendimento);

  // O link fica de fora do lote: o token só existe em quem já o compartilhou, e um documento
  // ausente ou uma regra ainda não publicada não podem impedir a exclusão da visita.
  if (atendimento.linkToken && !opcoes?.semLink) {
    // Da visita com mais de um procedimento, o link continua com os que ficaram.
    const restantes = (await membrosDaVisitaNoBanco(atendimento)).filter(
      (m) => m.id !== atendimento.id && m.linkToken === atendimento.linkToken
    );
    if (restantes.length > 0) {
      await sincronizarLinkDoAtendimento(restantes[0], {}, restantes);
      return;
    }
    try {
      await comConfirmacaoDoServidor(
        deleteDoc(documentoDaClinica(APPOINTMENT_LINKS_COLLECTION, atendimento.linkToken)),
        'da exclusão do link'
      );
    } catch (e) {
      console.warn('Não foi possível apagar o link do agendamento excluído:', e);
    }
  }
}

/**
 * Liga e desliga o "confirmado" de um agendamento.
 *
 * Escreve dois campos e nada mais — não passa por `saveAttendance` porque não há motivo para
 * reenviar o documento inteiro (observações, plano, duração) só para marcar uma promessa. A
 * recepção faz isto dezenas de vezes por dia, muitas com a paciente na linha.
 *
 * `deleteField()` e não string vazia: a ausência é o que significa "ninguém confirmou", e um
 * `confirmadoEm: ''` gravado passaria por confirmado em qualquer checagem por presença.
 */
export async function marcarConfirmacao(
  attendanceId: string,
  confirmado: boolean
): Promise<void> {
  const ref = documentoDaClinica(ATTENDANCES_COLLECTION, attendanceId);
  const antes = await comoEstava<Attendance>(ref);
  const lote = writeBatch(db);
  lote.update(ref, {
    confirmadoEm: confirmado ? new Date().toISOString() : deleteField(),
    updatedAt: new Date().toISOString(),
  });
  if (antes) registrarNoHistorico(lote, entradaDaConfirmacao(antes, confirmado));
  await comConfirmacaoDoServidor(lote.commit(), 'da confirmação');
}

function subscribeToSessionPlansDireto(
  onUpdate: (data: SessionPlan[]) => void,
  onError?: (err: Error) => void
) {
  const colRef = colecaoDaClinica(SESSION_PLANS_COLLECTION);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items: SessionPlan[] = [];
      snapshot.forEach((docSnap) => {
        if (estaNoArquivo(docSnap)) return;
        items.push({ ...(docSnap.data() as SessionPlan), id: docSnap.id });
      });
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Session plans subscription offline/cota diária atingida.');
      } else {
        console.error('Session plans subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

export function subscribeToSessionPlans(
  onUpdate: (data: SessionPlan[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<SessionPlan[]>(
    'session_plans',
    subscribeToSessionPlansDireto,
    onUpdate,
    onError
  );
}

/**
 * Remarca um agendamento.
 *
 * O antigo **morre como `remarcado`** e um agendamento novo nasce ao lado, como manda a regra em
 * `types.ts` — mudar a data no mesmo documento apagaria o rastro de que houve remarcação.
 *
 * Num `writeBatch` só: meio caminho deixaria a paciente sem horário nenhum (antigo remarcado, novo
 * não criado) ou com dois ao mesmo tempo.
 *
 * O link da paciente, se existir, passa para o agendamento novo: o token é o mesmo e ela continua
 * abrindo o mesmo endereço, agora com o horário certo. Essa parte vem **depois** do lote e não
 * dentro dele, porque o link é um espelho — um documento ausente não pode desfazer a remarcação.
 *
 * `aprovacaoDePedido` marca a remarcação que a própria paciente pediu pelo link. O horário foi
 * escolha dela e a equipe o aceitou, então o agendamento novo já nasce confirmado — mandar
 * confirmar de novo o que ela acabou de propor seria pedir a mesma resposta duas vezes.
 */
export async function remarcarAtendimento(
  original: Attendance,
  destino: { data: string; hora: string },
  opcoes?: {
    aprovacaoDePedido?: boolean;
    /** O destino é o do começo da visita (o pedido da cliente), e não o deste atendimento. */
    doInicioDaVisita?: boolean;
  }
): Promise<Attendance> {
  const agora = new Date().toISOString();

  // A visita inteira muda de horário, mantendo um procedimento depois do outro: o destino vale
  // para este atendimento (ou para o começo da visita), e os outros andam o mesmo tanto.
  const membros = (await membrosDaVisitaNoBanco(original)).filter((m) => m.status === original.status);
  const base = opcoes?.doInicioDaVisita ? membros[0] : membros.find((m) => m.id === original.id) || original;
  const inicioBase = minutosDoHHMM(base.hora);
  const inicioDestino = minutosDoHHMM(destino.hora);
  const desloca = inicioBase !== null && inicioDestino !== null ? inicioDestino - inicioBase : null;
  const grupoNovo = membros.length > 1 ? novoGrupoId() : undefined;
  const carimbo = Date.now();

  const novos: Attendance[] = membros.map((m, i) => ({
    ...m,
    id: membros.length > 1 ? `atd-${carimbo}-${i}` : `atd-${carimbo}`,
    grupoId: grupoNovo,
    data: destino.data,
    hora: desloca !== null ? deslocarHora(m.hora, desloca) : destino.hora,
    status: 'agendado',
    // O desfecho, o acompanhamento, os materiais e a confirmação pertencem à visita que não
    // aconteceu. A paciente confirmou o horário antigo; o novo nasce a confirmar, como qualquer
    // agendamento.
    agendadoPara: undefined,
    avaliacaoPreenchidaEm: undefined,
    acompanhamentoPreenchidoEm: undefined,
    materiaisRegistradosEm: undefined,
    custoMateriais: undefined,
    materiaisSemValor: undefined,
    confirmadoEm: opcoes?.aprovacaoDePedido ? agora : undefined,
    // O aviso de ausência e o pedido de outro horário eram sobre a visita que caiu.
    avisoAusenciaEm: undefined,
    pedidoRemarcacao: undefined,
    // O evento do Google é do agendamento antigo, que sai do Google por ter virado `remarcado`.
    // O novo ganha o seu na próxima sincronização.
    googleAgenda: undefined,
    createdAt: agora,
    updatedAt: agora,
  }));

  const batch = writeBatch(db);
  membros.forEach((m) => {
    batch.update(documentoDaClinica(ATTENDANCES_COLLECTION, m.id), {
      status: 'remarcado',
      updatedAt: agora,
      // Estado final: o token e as respostas da paciente seguem com o agendamento novo.
      linkToken: deleteField(),
      avisoAusenciaEm: deleteField(),
      pedidoRemarcacao: deleteField(),
    });
  });
  novos.forEach((n, i) => {
    batch.set(documentoDaClinica(ATTENDANCES_COLLECTION, n.id), cleanForFirestore(n), { merge: true });
    registrarNoHistorico(batch, entradaDaRemarcacao(membros[i], n, opcoes?.aprovacaoDePedido));
  });
  await comConfirmacaoDoServidor(batch.commit(), 'da remarcação');

  await sincronizarLinkDoAtendimento(
    novos[0],
    {
      ...apagarRespostaDoLink(),
      ...(opcoes?.aprovacaoDePedido
        ? { decisaoRemarcacao: 'aprovada', decisaoEm: agora }
        : {}),
    },
    novos
  );

  return novos[Math.max(0, membros.findIndex((m) => m.id === original.id))];
}

// ==========================================
// LINK DO AGENDAMENTO (página pública da paciente)
// ==========================================

/**
 * Os campos do link que dependem só do atendimento e por isso acompanham cada gravação dele.
 *
 * Não refaz a cópia inteira: foto, descrição e dados da clínica exigem o catálogo e o perfil, que
 * a gravação de um atendimento não tem à mão — esses são renovados quando a equipe toca no
 * WhatsApp ou em "Copiar link de confirmação" (`garantirLinkDoAgendamento`). Aqui vão o horário,
 * a profissional, o nome do procedimento e a situação: o que, se ficasse velho, faria a paciente
 * confirmar um horário que já não existe.
 */
function camposDoLinkDoAtendimento(a: Attendance): Record<string, unknown> {
  const campos: Record<string, unknown> = {
    attendanceId: a.id,
    clientePrimeiroNome: primeiroNomeDe(a.pacienteNome),
    data: a.data,
    hora: a.hora || deleteField(),
    profissionalNome: a.profissionalNome || deleteField(),
    situacao: situacaoDoLink(a.status),
    updatedAt: new Date().toISOString(),
  };
  // Caminho com ponto: troca só o título e preserva foto e orientações copiadas do catálogo.
  const titulo = nomeDosProcedimentos(a);
  if (titulo) campos['procedimento.titulo'] = titulo;
  if (a.duracaoMin) campos.duracaoMin = a.duracaoMin;
  return campos;
}

/** Zera o que a paciente respondeu e o que a equipe decidiu — a resposta era para outro horário. */
function apagarRespostaDoLink(): Record<string, unknown> {
  return {
    resposta: deleteField(),
    respondidoEm: deleteField(),
    respostaPendente: false,
    decisaoRemarcacao: deleteField(),
    decisaoEm: deleteField(),
  };
}

/**
 * Mantém o link em dia com o atendimento. Não faz nada para quem nunca compartilhou.
 *
 * **Nunca lança.** O link é um espelho, e o atendimento já foi gravado quando isto roda: se a
 * regra ainda não foi publicada, se o documento sumiu ou se a cota acabou, o pior resultado é uma
 * página desatualizada — e derrubar o salvamento da agenda por isso seria trocar o essencial pelo
 * acessório. A falha vai para o console.
 */
async function sincronizarLinkDoAtendimento(
  atendimento: Attendance,
  extra: Record<string, unknown> = {},
  /** Os atendimentos da visita, quando quem chama já os tem. Ausente: lidos do banco. */
  membrosConhecidos?: Attendance[]
): Promise<void> {
  if (!atendimento.linkToken) return;
  try {
    // A visita inteira no link: "Harmonização Glútea + Botox", a hora do primeiro e a duração
    // somada — e os ids de todos, para a resposta da cliente valer para cada um.
    const membros = (membrosConhecidos || (await membrosDaVisitaNoBanco(atendimento))).filter(
      (m) => m.id === atendimento.id || m.linkToken === atendimento.linkToken
    );
    const visita = visitaComoUmAtendimento(membros.length > 0 ? membros : [atendimento]);
    await comConfirmacaoDoServidor(
      updateDoc(documentoDaClinica(APPOINTMENT_LINKS_COLLECTION, atendimento.linkToken), {
        ...camposDoLinkDoAtendimento(visita),
        attendanceIds: membros.length > 1 ? membros.map((m) => m.id) : deleteField(),
        ...extra,
      }),
      'do link do agendamento'
    );
  } catch (e) {
    console.warn('Não foi possível atualizar o link do agendamento:', e);
  }
}

/**
 * Cria o link do agendamento — ou renova a cópia dele — e devolve o token.
 *
 * Chamado quando a equipe toca no WhatsApp ou em "Copiar link de confirmação", isto é, por uma ação explícita e nunca por um
 * `onSnapshot`: cada chamada custa uma leitura e uma gravação da cota diária.
 *
 * No primeiro uso o token nasce aqui (`crypto.randomUUID()`, o mesmo segredo dos orçamentos) e vai
 * para o atendimento junto com o documento público, num lote — um sem o outro deixaria um link
 * órfão ou um atendimento apontando para o nada. Nas demais vezes só a cópia é renovada, sem tocar
 * na resposta que a paciente já deu. Diferente da sincronização, **aqui os erros sobem**: quem
 * tocou para enviar precisa saber que o link não funciona.
 */
export async function garantirLinkDoAgendamento(
  atendimentoTocado: Attendance,
  clinic: ClinicProfile,
  catalogo: Procedure[]
): Promise<string> {
  const agora = new Date().toISOString();
  // Da visita com mais de um procedimento, um link só para todos: a cópia é da visita inteira, e
  // todo atendimento dela passa a apontar para o mesmo token.
  const membros = await membrosDaVisitaNoBanco(atendimentoTocado);
  const visita = visitaComoUmAtendimento(membros);
  const atendimento: Attendance = {
    ...visita,
    linkToken: atendimentoTocado.linkToken || membros.find((m) => m.linkToken)?.linkToken,
  };
  const snapshot = {
    ...montarSnapshotDoLink(atendimento, clinic, catalogo),
    attendanceIds: membros.length > 1 ? membros.map((m) => m.id) : undefined,
  };

  const token = atendimento.linkToken || crypto.randomUUID();
  const linkRef = documentoDaClinica(APPOINTMENT_LINKS_COLLECTION, token);

  if (atendimento.linkToken) {
    const existente = await getDoc(linkRef);
    if (existente.exists()) {
      // Campo que deixou de existir (a hora, a foto) precisa ser apagado no link, e o merge por
      // caminho não apaga sozinho.
      const renovacao: Record<string, unknown> = {};
      (Object.keys(snapshot) as (keyof typeof snapshot)[]).forEach((chave) => {
        renovacao[chave] = snapshot[chave] === undefined ? deleteField() : snapshot[chave];
      });
      renovacao.procedimento = cleanForFirestore(snapshot.procedimento);
      renovacao.clinica = cleanForFirestore(snapshot.clinica);
      await comConfirmacaoDoServidor(
        updateDoc(linkRef, { ...renovacao, updatedAt: agora }),
        'do link do agendamento'
      );
      // O procedimento que entrou na visita depois de o link existir passa a apontar para ele.
      const semToken = membros.filter((m) => m.linkToken !== token);
      if (semToken.length > 0) {
        const lote = writeBatch(db);
        semToken.forEach((m) =>
          lote.update(documentoDaClinica(ATTENDANCES_COLLECTION, m.id), { linkToken: token })
        );
        await comConfirmacaoDoServidor(lote.commit(), 'do link do agendamento');
      }
      return token;
    }
  }

  const batch = writeBatch(db);
  batch.set(
    linkRef,
    cleanForFirestore({
      ...snapshot,
      respostaPendente: false,
      createdAt: agora,
      updatedAt: agora,
    })
  );
  membros.forEach((m) => {
    if (m.linkToken !== token) {
      batch.update(documentoDaClinica(ATTENDANCES_COLLECTION, m.id), { linkToken: token });
    }
  });
  await comConfirmacaoDoServidor(batch.commit(), 'do link do agendamento');
  return token;
}

/** Lê o link pelo token — é o que a página pública da paciente faz, sem login. */
export async function getLinkDoAgendamento(token: string): Promise<AppointmentLink | null> {
  const snap = await getDoc(documentoDaClinica(APPOINTMENT_LINKS_COLLECTION, token));
  if (!snap.exists()) return null;
  return { ...(snap.data() as AppointmentLink), id: snap.id };
}

/**
 * Grava a resposta da paciente — a **única** escrita que a página pública faz.
 *
 * Só três campos, e as regras do Firestore conferem isso: quem tem o token pode responder, mas não
 * consegue mexer no horário, no nome nem em nada que a equipe gravou. Cada resposta substitui a
 * anterior por inteiro (`resposta` é um mapa gravado de uma vez, então uma data pedida antes não
 * sobrevive a uma confirmação depois).
 */
export async function responderAoLink(
  token: string,
  resposta: AppointmentLinkResposta
): Promise<void> {
  await comConfirmacaoDoServidor(
    updateDoc(documentoDaClinica(APPOINTMENT_LINKS_COLLECTION, token), {
      resposta: respostaParaGravar(resposta),
      respostaPendente: true,
      respondidoEm: new Date().toISOString(),
    }),
    'da sua resposta'
  );
}

/**
 * As respostas que a equipe ainda não aplicou. Filtra no servidor por `respostaPendente`, então a
 * assinatura lê só o que é novo — normalmente nenhum documento — e não a coleção inteira.
 */
function subscribeToRespostasPendentesDireto(
  onUpdate: (data: AppointmentLink[]) => void,
  onError?: (err: Error) => void
) {
  const consulta = query(
    colecaoDaClinica(APPOINTMENT_LINKS_COLLECTION),
    where('respostaPendente', '==', true)
  );
  return onSnapshot(
    consulta,
    (snapshot) => {
      const items: AppointmentLink[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ ...(docSnap.data() as AppointmentLink), id: docSnap.id });
      });
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Appointment links subscription offline/cota diária atingida.');
      } else {
        // `permission-denied` aqui costuma ser só a regra ainda não publicada.
        console.warn('Appointment links subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

export function subscribeToRespostasPendentes(
  onUpdate: (data: AppointmentLink[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<AppointmentLink[]>(
    'appointment_links_pendentes',
    subscribeToRespostasPendentesDireto,
    onUpdate,
    onError
  );
}

/**
 * Passa a resposta da paciente do link para o atendimento, que é onde a agenda a enxerga.
 *
 * A página pública não pode escrever em `attendances`, então quem faz a cópia é o painel da
 * equipe, quando abre. Roda uma vez por resposta e é idempotente: dois painéis abertos gravam os
 * mesmos valores. O `em` gravado é o instante em que **ela** respondeu, não o de agora.
 *
 * Só toca o atendimento se ele ainda for o que o link aponta e ainda estiver `agendado` — resposta
 * a uma visita já resolvida ou excluída apenas encerra a pendência.
 */
export async function aplicarRespostaDoLink(link: AppointmentLink): Promise<void> {
  const agora = new Date().toISOString();
  const linkRef = documentoDaClinica(APPOINTMENT_LINKS_COLLECTION, link.id);
  const batch = writeBatch(db);

  if (link.resposta && link.respondidoEm) {
    // A resposta vale para a visita inteira: todos os atendimentos do link.
    const ids = link.attendanceIds && link.attendanceIds.length > 0 ? link.attendanceIds : [link.attendanceId];
    const efeito = efeitoDaResposta(link.resposta, link.respondidoEm);
    for (const id of ids) {
      const atendimentoRef = documentoDaClinica(ATTENDANCES_COLLECTION, id);
      const atual = await getDoc(atendimentoRef);
      const dados = atual.exists() ? (atual.data() as Attendance) : null;

      if (dados && dados.status === 'agendado' && dados.linkToken === link.id) {
        const campos: Record<string, unknown> = { ...efeito.gravar, updatedAt: agora };
        efeito.apagar.forEach((campo) => {
          campos[campo] = deleteField();
        });
        batch.update(atendimentoRef, campos);
        registrarNoHistorico(batch, entradaDaRespostaDaCliente({ ...dados, id }, link.resposta.tipo));
      }
    }
  }

  batch.update(linkRef, { respostaPendente: false, respostaAplicadaEm: agora });
  await comConfirmacaoDoServidor(batch.commit(), 'da resposta da paciente');
}

/**
 * Recusa o pedido de outro horário: o agendamento fica onde estava e a página da paciente passa a
 * dizer que a clínica não conseguiu, com o convite para propor outro.
 */
export async function recusarPedidoDeRemarcacao(atendimento: Attendance): Promise<void> {
  const agora = new Date().toISOString();
  // O pedido é da visita: sai de todos os atendimentos dela.
  const membros = (await membrosDaVisitaNoBanco(atendimento)).filter((m) => m.status === atendimento.status);
  const lote = writeBatch(db);
  membros.forEach((m) =>
    lote.update(documentoDaClinica(ATTENDANCES_COLLECTION, m.id), {
      pedidoRemarcacao: deleteField(),
      updatedAt: agora,
    })
  );
  registrarNoHistorico(lote, {
    area: 'agenda',
    acao: 'recusou-pedido',
    alvoId: atendimento.id,
    alvoNome: atendimento.pacienteNome,
    pacienteId: atendimento.pacienteId || undefined,
    resumo: `Recusou o outro horário pedido por ${atendimento.pacienteNome}`,
  });
  await comConfirmacaoDoServidor(lote.commit(), 'da recusa');
  await sincronizarLinkDoAtendimento(atendimento, {
    resposta: deleteField(),
    respondidoEm: deleteField(),
    respostaPendente: false,
    decisaoRemarcacao: 'recusada',
    decisaoEm: agora,
  });
}

/**
 * Aprova o pedido de outro horário: é uma remarcação como qualquer outra, com o horário que a
 * paciente escolheu.
 */
export async function aprovarPedidoDeRemarcacao(atendimento: Attendance): Promise<Attendance> {
  const pedido = atendimento.pedidoRemarcacao;
  if (!pedido) throw new Error('Este agendamento não tem pedido de alteração em aberto.');
  // O horário que a cliente pediu é o do começo da visita — é o que o link mostrou a ela.
  return remarcarAtendimento(
    atendimento,
    { data: pedido.data, hora: pedido.hora },
    { aprovacaoDePedido: true, doInicioDaVisita: true }
  );
}

export async function saveSessionPlan(plan: SessionPlan): Promise<void> {
  const docRef = documentoDaClinica(SESSION_PLANS_COLLECTION, plan.id);
  const dataToSave = cleanForFirestore({
    ...plan,
    updatedAt: new Date().toISOString(),
  });
  await setDoc(docRef, dataToSave, { merge: true });
}

/**
 * Apaga o plano e solta os atendimentos dele, que viram avulsos.
 *
 * Nunca apaga os atendimentos junto: sumir com seis registros de visita por causa de um clique
 * num agrupador é perda que não se recupera. O que o plano guarda de verdade é o total e o
 * agrupamento — e é só isso que se perde aqui.
 */
export async function deleteSessionPlan(
  planId: string,
  atendimentosDoPlano: Attendance[]
): Promise<void> {
  const batch = writeBatch(db);
  atendimentosDoPlano.forEach((a) => {
    const campos: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (a.planoId === planId) campos.planoId = deleteField();
    // O vínculo de um procedimento a mais mora dentro da lista: ela é regravada sem ele.
    if (a.procedimentosAdicionais?.some((p) => p.planoId === planId)) {
      campos.procedimentosAdicionais = a.procedimentosAdicionais.map((p) =>
        cleanForFirestore(p.planoId === planId ? { ...p, planoId: undefined } : p)
      );
    }
    batch.update(documentoDaClinica(ATTENDANCES_COLLECTION, a.id), campos);
  });
  batch.delete(documentoDaClinica(SESSION_PLANS_COLLECTION, planId));
  registrarNoHistorico(batch, {
    area: 'agenda',
    acao: 'excluiu',
    alvoId: planId,
    alvoNome: atendimentosDoPlano[0]?.pacienteNome,
    pacienteId: atendimentosDoPlano[0]?.pacienteId || undefined,
    resumo: `Excluiu um plano de sessões${atendimentosDoPlano[0] ? ` de ${atendimentosDoPlano[0].pacienteNome}` : ''}; os atendimentos ficaram como avulsos`,
  });
  await batch.commit();
}

// ==========================================
// FICHAS CLÍNICAS: AVALIAÇÃO E ACOMPANHAMENTO
// ==========================================
//
// As duas fichas usam os mesmos formatos e as mesmas funções, cada uma nas suas coleções
// (`COLECOES_DA_FICHA`). As funções com "Evaluation" no nome continuam existindo como atalho da
// avaliação, porque é por elas que a instalação das fichas padrão e a migração antiga chegam aqui.

/**
 * Põe uma ficha-modelo lida do banco numa forma em que as telas possam confiar.
 *
 * Mesmo cuidado de `normalizarTemplateLido`, e pela mesma razão: campo que deveria ser array
 * volta como mapa de chaves numéricas em backup reimportado e em gravação antiga, e o TypeScript
 * continua jurando que é array até alguém chamar `.map` e apagar a tela.
 */
function normalizarFichaAvaliacaoLida(f: EvaluationTemplate): EvaluationTemplate {
  const bruto = f as unknown as Record<string, unknown>;
  return {
    ...f,
    nome: f.nome || 'Ficha sem nome',
    procedureIds: paraArray<string>(bruto.procedureIds),
    categorias: paraArray<string>(bruto.categorias),
    focosPorProcedimento: focosPorProcedimentoLidos(bruto.focosPorProcedimento),
    perguntas: paraArray<AnamnesisQuestion>(bruto.perguntas),
    temFotoSessao: !!f.temFotoSessao,
  };
}

/** O mapa procedimento → focos da ficha-modelo, só com listas de texto não vazias. */
function focosPorProcedimentoLidos(bruto: unknown): Record<string, string[]> | undefined {
  if (!bruto || typeof bruto !== 'object') return undefined;
  const saida: Record<string, string[]> = {};
  Object.entries(bruto as Record<string, unknown>).forEach(([procId, lista]) => {
    const focos = paraArray<string>(lista).filter((f) => typeof f === 'string' && !!f.trim());
    if (focos.length > 0) saida[procId] = focos;
  });
  return Object.keys(saida).length > 0 ? saida : undefined;
}

/** Mesmo cuidado, para a ficha preenchida. */
function normalizarRegistroDeFichaLido(id: string, dados: unknown): EvaluationRecord {
  const bruto = (dados || {}) as Record<string, unknown>;
  return {
    ...(bruto as unknown as EvaluationRecord),
    id,
    perguntasSnapshot: paraArray<AnamnesisQuestion>(bruto.perguntasSnapshot),
    respostas: (bruto.respostas as Record<string, any>) || {},
    // Ausente continua ausente: é o que diz a `fotosDaSessao()` que a ficha é de antes da lista.
    fotosSessao:
      bruto.fotosSessao === undefined || bruto.fotosSessao === null
        ? undefined
        : paraArray<FotoDaSessao>(bruto.fotosSessao),
    consumoEstimado:
      bruto.consumoEstimado === undefined ? undefined : paraArray<MaterialUsado>(bruto.consumoEstimado),
    gruposExtras:
      bruto.gruposExtras === undefined || bruto.gruposExtras === null
        ? undefined
        : paraArray<GrupoDePerguntasExtra>(bruto.gruposExtras).map((g) => ({
            ...g,
            perguntas: paraArray<AnamnesisQuestion>((g as unknown as Record<string, unknown>).perguntas),
          })),
  };
}

function subscribeToFichasModeloDireto(
  tipo: TipoDeFicha,
  onUpdate: (data: EvaluationTemplate[]) => void,
  onError?: (err: Error) => void
) {
  const colRef = colecaoDaClinica(COLECOES_DA_FICHA[tipo].modelos);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items: EvaluationTemplate[] = [];
      snapshot.forEach((docSnap) => {
        items.push(
          normalizarFichaAvaliacaoLida({
            ...(docSnap.data() as EvaluationTemplate),
            id: docSnap.id,
          })
        );
      });
      items.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn(`Fichas-modelo (${tipo}) offline/cota diária atingida.`);
      } else {
        console.error(`Fichas-modelo (${tipo}) subscription error:`, error);
      }
      if (onError) onError(error);
    }
  );
}

/** As fichas-modelo de um tipo, numa assinatura compartilhada. */
export function subscribeToFichasModelo(
  tipo: TipoDeFicha,
  onUpdate: (data: EvaluationTemplate[]) => void,
  onError?: (err: Error) => void
) {
  const fechado = semAcesso('saude', onUpdate);
  if (fechado) return fechado;
  return subscribeShared<EvaluationTemplate[]>(
    COLECOES_DA_FICHA[tipo].modelos,
    (dados, erro) => subscribeToFichasModeloDireto(tipo, dados, erro),
    onUpdate,
    onError
  );
}

export function subscribeToEvaluationTemplates(
  onUpdate: (data: EvaluationTemplate[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeToFichasModelo('avaliacao', onUpdate, onError);
}

/**
 * Grava a ficha-modelo, subindo ao Storage qualquer imagem que tenha chegado como data URL.
 *
 * Imagem nunca vai para dentro do documento: o teto é 1 MB e a cota do Firestore é por KB
 * gravado, então um mapa anatômico em base64 estoura os dois de uma vez. `subirImagemOuManter`
 * devolve intacta a URL que já é do Storage, o que torna salvar de novo sem mexer nas fotos uma
 * operação sem upload nenhum.
 */
export async function saveFichaModelo(tipo: TipoDeFicha, ficha: EvaluationTemplate): Promise<void> {
  const pasta = `${ROTULOS_DA_FICHA[tipo].pastaDoStorage}/${ficha.id}`;
  const [modelo, feminino, masculino] = await Promise.all([
    subirImagemOuManter(ficha.fotoModeloUrl || '', pasta),
    subirImagemOuManter(ficha.fotoModeloFemininoUrl || '', pasta),
    subirImagemOuManter(ficha.fotoModeloMasculinoUrl || '', pasta),
  ]);

  const docRef = documentoDaClinica(COLECOES_DA_FICHA[tipo].modelos, ficha.id);
  const focos = focosPorProcedimentoLidos(ficha.focosPorProcedimento);
  const dados = {
    ...cleanForFirestore({
      ...ficha,
      focosPorProcedimento: undefined,
      fotoModeloUrl: modelo || undefined,
      fotoModeloFemininoUrl: feminino || undefined,
      fotoModeloMasculinoUrl: masculino || undefined,
      updatedAt: new Date().toISOString(),
    }),
    // O mapa vai inteiro, e ausente apaga: com `merge`, o mapa se mesclaria com o gravado e o
    // foco desmarcado continuaria valendo.
    focosPorProcedimento: focos || deleteField(),
  };
  // `mergeFields` com todos os campos da ficha: cada um é substituído por inteiro (o mapa de
  // focos inclusive), e o que a ficha não traz continua como estava, como no `merge` de antes.
  await setDoc(docRef, dados, { mergeFields: Object.keys(dados) });
}

export async function saveEvaluationTemplate(ficha: EvaluationTemplate): Promise<void> {
  await saveFichaModelo('avaliacao', ficha);
}

export async function deleteFichaModelo(tipo: TipoDeFicha, fichaId: string): Promise<void> {
  await deleteDoc(documentoDaClinica(COLECOES_DA_FICHA[tipo].modelos, fichaId));
}

export async function deleteEvaluationTemplate(fichaId: string): Promise<void> {
  await deleteFichaModelo('avaliacao', fichaId);
}

// ---- Perguntas gerais (valem para todo procedimento) ----

function subscribeToPerguntasGeraisDaFichaDireto(
  tipo: TipoDeFicha,
  onUpdate: (data: AnamnesisQuestion[]) => void,
  onError?: (err: Error) => void
) {
  const q = query(colecaoDaClinica(COLECOES_DA_FICHA[tipo].gerais), orderBy('ordem', 'asc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: AnamnesisQuestion[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ ...(docSnap.data() as AnamnesisQuestion), id: docSnap.id });
      });
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn(`Perguntas gerais (${tipo}) offline/cota diária atingida.`);
      } else {
        console.error(`Perguntas gerais (${tipo}) subscription error:`, error);
      }
      if (onError) onError(error);
    }
  );
}

export function subscribeToPerguntasGeraisDaFicha(
  tipo: TipoDeFicha,
  onUpdate: (data: AnamnesisQuestion[]) => void,
  onError?: (err: Error) => void
) {
  const fechado = semAcesso('saude', onUpdate);
  if (fechado) return fechado;
  return subscribeShared<AnamnesisQuestion[]>(
    COLECOES_DA_FICHA[tipo].gerais,
    (dados, erro) => subscribeToPerguntasGeraisDaFichaDireto(tipo, dados, erro),
    onUpdate,
    onError
  );
}

export function subscribeToEvaluationGeneralQuestions(
  onUpdate: (data: AnamnesisQuestion[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeToPerguntasGeraisDaFicha('avaliacao', onUpdate, onError);
}

export async function savePerguntaGeralDaFicha(
  tipo: TipoDeFicha,
  question: AnamnesisQuestion
): Promise<void> {
  const docRef = documentoDaClinica(COLECOES_DA_FICHA[tipo].gerais, question.id);
  await setDoc(docRef, cleanForFirestore(question), { merge: true });
}

export async function saveTodasPerguntasGeraisDaFicha(
  tipo: TipoDeFicha,
  questions: AnamnesisQuestion[]
): Promise<void> {
  const batch = writeBatch(db);
  questions.forEach((q) => {
    batch.set(documentoDaClinica(COLECOES_DA_FICHA[tipo].gerais, q.id), cleanForFirestore(q), {
      merge: true,
    });
  });
  await batch.commit();
}

export async function deletePerguntaGeralDaFicha(
  tipo: TipoDeFicha,
  questionId: string
): Promise<void> {
  await deleteDoc(documentoDaClinica(COLECOES_DA_FICHA[tipo].gerais, questionId));
}

// ---- Fichas preenchidas ----

/**
 * Uma ficha preenchida, ou `null`.
 *
 * Leitura direta por id — no acompanhamento o id **é** o do atendimento (ver `EvaluationRecord`),
 * então não há query nem índice envolvido. É o que permite carregar a ficha só quando alguém a
 * abre, mantendo o peso dela fora de `subscribeToAttendances`, que baixa a coleção inteira em
 * toda sessão.
 */
export async function getRegistroDeFicha(
  tipo: TipoDeFicha,
  registroId: string
): Promise<EvaluationRecord | null> {
  if (!posso('saude')) return null;
  const snap = await getDoc(documentoDaClinica(COLECOES_DA_FICHA[tipo].registros, registroId));
  if (!snap.exists()) return null;
  return normalizarRegistroDeFichaLido(snap.id, snap.data());
}

/**
 * Grava a ficha preenchida.
 *
 * No acompanhamento, a marca no atendimento acende no mesmo lote. O lote existe para as duas
 * coisas não divergirem: a ficha gravada com o atendimento sem marca apareceria como não
 * preenchida para sempre, e a marca sem a ficha seria um ícone verde que abre vazio.
 *
 * A avaliação não tem atendimento — nem as antigas, que tinham, voltam a mexer nele: a marca
 * antiga (`avaliacaoPreenchidaEm`) não é mais lida por ninguém.
 */
export async function saveRegistroDeFicha(
  tipo: TipoDeFicha,
  registro: EvaluationRecord
): Promise<void> {
  if (tipo === 'acompanhamento' && !registro.atendimentoId) {
    throw new Error('Relatório sem atendimento não pode ser gravado.');
  }

  const pasta = `${ROTULOS_DA_FICHA[tipo].pastaDoStorage}/registros/${registro.id}`;
  const [[modelo, modeloAnotada], fotosSessao] = await Promise.all([
    Promise.all([
      subirImagemOuManter(registro.fotoModeloUrl || '', pasta),
      subirImagemOuManter(registro.fotoModeloAnotadaUrl || '', pasta),
    ]),
    Promise.all(
      fotosDaSessao(registro).map(async (foto): Promise<FotoDaSessao> => {
        const [url, anotadaUrl] = await Promise.all([
          subirImagemOuManter(foto.url, pasta),
          subirImagemOuManter(foto.anotadaUrl || '', pasta),
        ]);
        return {
          url,
          anotadaUrl: anotadaUrl || undefined,
          anotacoesJson: foto.anotacoesJson,
          legenda: (foto.legenda || '').trim() || undefined,
        };
      })
    ),
  ]);

  const agora = new Date().toISOString();
  const primeira = fotosSessao[0];
  const consumoEstimado = registro.consumoEstimado || [];
  const gruposExtras = (registro.gruposExtras || []).filter((g) => (g.perguntas || []).length > 0);

  const dados = {
    ...cleanForFirestore({
      ...registro,
      fotoModeloUrl: modelo || undefined,
      fotoModeloAnotadaUrl: modeloAnotada || undefined,
      // A lista vai sempre, inclusive vazia: é o que registra que a última foto foi removida.
      fotosSessao,
      preenchidoEm: registro.preenchidoEm || agora,
      updatedAt: agora,
    }),
    /*
      A gravação é `merge: true`, onde um campo omitido **fica como estava**. Por isso o que pode
      sumir vai como `deleteField()` — sem isso, "Remover" a foto (ou desmarcar o consumo) só
      mudava a tela: reabrir a ficha trazia tudo de volta. O `deleteField()` entra depois do
      `cleanForFirestore`, que desmontaria o sentinela.

      Os campos legados espelham a primeira foto, para uma aba antiga do app ainda aberta.
    */
    fotoSessaoUrl: primeira?.url || deleteField(),
    fotoSessaoAnotadaUrl: primeira?.anotadaUrl || deleteField(),
    fotoSessaoAnotacoesJson: primeira?.anotacoesJson || deleteField(),
    consumoEstimado:
      consumoEstimado.length > 0 ? consumoEstimado.map((m) => cleanForFirestore(m)) : deleteField(),
    // Desmarcar o consumo desfaz o elo com o orçamento (que continua salvo em Orçamentos).
    orcamentoId: registro.orcamentoId || deleteField(),
    // Os focos acompanham os do atendimento: tirados de lá, saem daqui também. O `foco` único de
    // antes sai sempre — quem lê é `focosDe()`, e a lista passa a ser a verdade.
    focos: focosDe(registro).length > 0 ? focosDe(registro) : deleteField(),
    foco: deleteField(),
    blocosDeFoco:
      registro.blocosDeFoco && registro.blocosDeFoco.length > 0
        ? registro.blocosDeFoco.map((b) => cleanForFirestore(b))
        : deleteField(),
    // Mesma razão: tirar o último grupo extra precisa apagar o campo, não deixá-lo como estava.
    gruposExtras:
      gruposExtras.length > 0 ? gruposExtras.map((g) => cleanForFirestore(g)) : deleteField(),
  };

  // As fotos vão para o Storage; se ele falhar, cada uma volta em base64 para dentro do documento
  // — e dez fotos assim estouram o teto de 1 MB. Melhor dizer isso do que deixar o Firestore
  // recusar com uma mensagem que ninguém entende.
  const bytes = estimateFirestoreDocBytes(dados);
  if (bytes > FIRESTORE_DOC_SAFE_BYTES) {
    throw new Error(
      `As fotos desta ficha somam ${(bytes / 1024 / 1024).toFixed(2)} MB e ultrapassam o limite ` +
        `de 1 MB por ficha — o envio ao Firebase Storage não funcionou. Remova alguma foto e salve de novo.`
    );
  }

  const batch = writeBatch(db);

  batch.set(documentoDaClinica(COLECOES_DA_FICHA[tipo].registros, registro.id), dados, { merge: true });

  if (tipo === 'acompanhamento' && registro.atendimentoId) {
    batch.update(documentoDaClinica(ATTENDANCES_COLLECTION, registro.atendimentoId), {
      acompanhamentoPreenchidoEm: registro.preenchidoEm || agora,
      updatedAt: agora,
    });
  }

  await batch.commit();
}

/** Apaga a ficha — e, no acompanhamento, a marca no atendimento. O inverso de `saveRegistroDeFicha`. */
export async function deleteRegistroDeFicha(
  tipo: TipoDeFicha,
  registro: Pick<EvaluationRecord, 'id' | 'atendimentoId'>
): Promise<void> {
  const ref = documentoDaClinica(COLECOES_DA_FICHA[tipo].registros, registro.id);
  const antes = await comoEstava<EvaluationRecord>(ref);
  const batch = writeBatch(db);
  batch.delete(ref);
  registrarNoHistorico(batch, entradaDaExclusaoDaFicha('o relatório', registro.id, antes));
  if (tipo === 'acompanhamento' && registro.atendimentoId) {
    batch.update(documentoDaClinica(ATTENDANCES_COLLECTION, registro.atendimentoId), {
      acompanhamentoPreenchidoEm: deleteField(),
      updatedAt: new Date().toISOString(),
    });
  }
  await batch.commit();
}

/**
 * Filtro das fichas preenchidas: por paciente (a página dela), a partir de uma data (a lista da
 * seção e a linha do tempo da tela Hoje), ou tudo.
 */
export interface FiltroDeFichas {
  pacienteId?: string;
  /** YYYY-MM-DD. Compara com `dataAtendimento`, que fica em texto e ordena como texto. */
  desde?: string;
}

function subscribeToRegistrosDeFichaDireto(
  tipo: TipoDeFicha,
  filtro: FiltroDeFichas,
  onUpdate: (data: EvaluationRecord[]) => void,
  onError?: (err: Error) => void
) {
  const colRef = colecaoDaClinica(COLECOES_DA_FICHA[tipo].registros);
  // Um filtro por vez: paciente e data juntos pediriam índice composto, e nenhuma tela precisa
  // dos dois — a página da paciente quer a história inteira dela.
  const alvo = filtro.pacienteId
    ? query(colRef, where('pacienteId', '==', filtro.pacienteId))
    : filtro.desde
      ? query(colRef, where('dataAtendimento', '>=', filtro.desde))
      : colRef;

  return onSnapshot(
    alvo,
    (snapshot) => {
      const items: EvaluationRecord[] = [];
      snapshot.forEach((docSnap) => {
        if (estaNoArquivo(docSnap)) return;
        items.push(normalizarRegistroDeFichaLido(docSnap.id, docSnap.data()));
      });
      items.sort(
        (a, b) =>
          (b.dataAtendimento || '').localeCompare(a.dataAtendimento || '') ||
          (b.createdAt || '').localeCompare(a.createdAt || '')
      );
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn(`Fichas preenchidas (${tipo}) offline/cota diária atingida.`);
      } else {
        console.error(`Fichas preenchidas (${tipo}) subscription error:`, error);
      }
      if (onError) onError(error);
    }
  );
}

/**
 * As fichas preenchidas de um tipo, numa assinatura compartilhada por filtro.
 *
 * Nunca a coleção inteira sem pedir: a ficha carrega respostas, snapshot das perguntas e o JSON
 * das anotações, e quem abre a lista quer quase sempre só a história recente. "Tudo" existe, mas
 * é escolha explícita de quem está na tela.
 */
export function subscribeToRegistrosDeFicha(
  tipo: TipoDeFicha,
  filtro: FiltroDeFichas,
  onUpdate: (data: EvaluationRecord[]) => void,
  onError?: (err: Error) => void
) {
  const fechado = semAcesso('saude', onUpdate);
  if (fechado) return fechado;
  const chave = filtro.pacienteId
    ? `paciente:${filtro.pacienteId}`
    : filtro.desde
      ? `desde:${filtro.desde}`
      : 'tudo';
  return subscribeShared<EvaluationRecord[]>(
    `${COLECOES_DA_FICHA[tipo].registros}:${chave}`,
    (dados, erro) => subscribeToRegistrosDeFichaDireto(tipo, filtro, dados, erro),
    onUpdate,
    onError
  );
}

// ==========================================
// ESTOQUE
// ==========================================

/** Número de documento antigo ou digitado pela metade: o que não for número vira zero. */
const numeroLido = (valor: unknown): number => {
  const n = typeof valor === 'number' ? valor : Number(valor);
  return Number.isFinite(n) ? n : 0;
};

/** O produto como veio do banco, com o custo de `stock_costs` no lugar de sempre. */
const comCustoDoProduto = (
  bruto: Record<string, unknown>,
  custo?: Record<string, unknown>
): Record<string, unknown> =>
  custo
    ? {
        ...bruto,
        custoUnitario: custo.custoUnitario,
        ...(bruto.caixa ? { caixa: { ...(bruto.caixa as object), custo: custo.custoDaCaixa } } : {}),
      }
    : bruto;

/** Os dados do produto sem o custo, e o custo para `stock_costs`. Na base antiga, tudo junto. */
function separarCustoDoProduto(dados: Record<string, unknown>): {
  produto: Record<string, unknown>;
  custo: Record<string, unknown> | null;
} {
  if (!baseComFuncoes()) return { produto: dados, custo: null };
  const { custoUnitario, ...produto } = dados;
  const caixa = produto.caixa as { custo?: number } | undefined;
  if (caixa) {
    const { custo: _custoDaCaixa, ...caixaSemCusto } = caixa;
    produto.caixa = caixaSemCusto;
  }
  return {
    produto,
    custo: {
      custoUnitario: numeroLido(custoUnitario),
      ...(caixa ? { custoDaCaixa: numeroLido(caixa.custo) } : {}),
      updatedAt: dados.updatedAt,
    },
  };
}

const custoDoProdutoRef = (id: string) => documentoDaClinica(STOCK_COSTS_COLLECTION, id);

function subscribeToProdutosDeEstoqueDireto(
  onUpdate: (data: ProdutoDeEstoque[]) => void,
  onError?: (err: Error) => void
) {
  return assinarComComplemento(
    colecaoDaClinica(STOCK_PRODUCTS_COLLECTION),
    baseComFuncoes() && posso('custos') ? STOCK_COSTS_COLLECTION : null,
    (snapshot, custos) => {
      const items: ProdutoDeEstoque[] = [];
      snapshot.forEach((docSnap) => {
        const bruto = comCustoDoProduto(docSnap.data() as Record<string, unknown>, custos.get(docSnap.id));
        items.push({
          ...(bruto as unknown as ProdutoDeEstoque),
          id: docSnap.id,
          nome: String(bruto.nome || 'Produto sem nome'),
          unidade: String(bruto.unidade || 'un'),
          custoUnitario: numeroLido(bruto.custoUnitario),
          valorCliente: numeroLido(bruto.valorCliente),
          caixa: caixaLida(bruto.caixa),
        });
      });
      items.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Estoque offline/cota diária atingida.');
      } else {
        console.error('Stock products subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

/** Os produtos do estoque, arquivados inclusive — quem lista decide se os mostra. */
export function subscribeToProdutosDeEstoque(
  onUpdate: (data: ProdutoDeEstoque[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<ProdutoDeEstoque[]>(
    STOCK_PRODUCTS_COLLECTION,
    subscribeToProdutosDeEstoqueDireto,
    onUpdate,
    onError
  );
}

export async function saveProdutoDeEstoque(produto: ProdutoDeEstoque): Promise<void> {
  const { produto: dataToSave, custo } = separarCustoDoProduto(
    cleanForFirestore({ ...produto, updatedAt: new Date().toISOString() }) as unknown as Record<string, unknown>
  );
  /**
   * Os opcionais que o cadastro pode apagar — desmarcar "caixa com unidades", limpar a marca.
   * A gravação é `merge: true`, onde campo ausente é campo preservado: sem o sentinela, a caixa
   * antiga continuaria no banco e voltaria marcada na próxima edição. Entra depois da limpeza,
   * que transformaria o sentinela num `{}`.
   */
  (['caixa', 'marca', 'tipo', 'observacoes'] as const).forEach((campo) => {
    if (produto[campo] === undefined) dataToSave[campo] = deleteField();
  });
  const lote = writeBatch(db);
  lote.set(documentoDaClinica(STOCK_PRODUCTS_COLLECTION, produto.id), dataToSave, { merge: true });
  // Sem merge: desmarcar a caixa leva o custo dela junto.
  if (custo) lote.set(custoDoProdutoRef(produto.id), custo);
  await lote.commit();
}

/**
 * Exclusão de verdade — só para produto que nenhum consumo padrão usa (a tela confere). O
 * histórico dos atendimentos não depende do produto: cada linha guardou nome e preço do dia.
 */
export async function deleteProdutoDeEstoque(produtoId: string): Promise<void> {
  const lote = writeBatch(db);
  lote.delete(documentoDaClinica(STOCK_PRODUCTS_COLLECTION, produtoId));
  if (baseComFuncoes()) lote.delete(custoDoProdutoRef(produtoId));
  await lote.commit();
}

function subscribeToConsumosPadraoDireto(
  onUpdate: (data: ConsumoPadrao[]) => void,
  onError?: (err: Error) => void
) {
  return onSnapshot(
    colecaoDaClinica(PROCEDURE_CONSUMPTION_COLLECTION),
    (snapshot) => {
      const items: ConsumoPadrao[] = [];
      snapshot.forEach((docSnap) => {
        const bruto = docSnap.data() as Record<string, unknown>;
        items.push({
          id: docSnap.id,
          procedureId: String(bruto.procedureId || docSnap.id),
          itens: paraArray<{ produtoId: string; quantidade: unknown }>(bruto.itens)
            .filter((i) => i && i.produtoId)
            .map((i) => ({ produtoId: i.produtoId, quantidade: numeroLido(i.quantidade) })),
          updatedAt: bruto.updatedAt as string | undefined,
        });
      });
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Consumo por procedimento offline/cota diária atingida.');
      } else {
        console.error('Procedure consumption subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

export function subscribeToConsumosPadrao(
  onUpdate: (data: ConsumoPadrao[]) => void,
  onError?: (err: Error) => void
) {
  return subscribeShared<ConsumoPadrao[]>(
    PROCEDURE_CONSUMPTION_COLLECTION,
    subscribeToConsumosPadraoDireto,
    onUpdate,
    onError
  );
}

/**
 * Grava o consumo padrão de um ou mais procedimentos, num lote só — "aplicar a toda a
 * categoria" grava as treze áreas do laser de uma vez, ou nenhuma.
 *
 * Consumo vazio apaga o documento: um procedimento sem material configurado é a ausência dele,
 * e um documento com lista vazia seria só mais uma leitura cobrada em toda abertura.
 */
export async function saveConsumosPadrao(consumos: ConsumoPadrao[]): Promise<void> {
  const batch = writeBatch(db);
  const agora = new Date().toISOString();
  consumos.forEach((c) => {
    const ref = documentoDaClinica(PROCEDURE_CONSUMPTION_COLLECTION, c.procedureId);
    if (c.itens.length === 0) {
      batch.delete(ref);
    } else {
      batch.set(
        ref,
        cleanForFirestore({ id: c.procedureId, procedureId: c.procedureId, itens: c.itens, updatedAt: agora })
      );
    }
  });
  await batch.commit();
}

/** Os materiais registrados num atendimento, ou `null`. Leitura direta: o id é o do atendimento. */
export async function getMateriaisDoAtendimento(
  atendimentoId: string
): Promise<MateriaisDoAtendimento | null> {
  if (!posso('custos')) return null;
  const snap = await getDoc(documentoDaClinica(ATTENDANCE_MATERIALS_COLLECTION, atendimentoId));
  if (!snap.exists()) return null;
  const bruto = snap.data() as Record<string, unknown>;
  return {
    ...(bruto as unknown as MateriaisDoAtendimento),
    id: snap.id,
    itens: paraArray<MateriaisDoAtendimento['itens'][number]>(bruto.itens),
    custoTotal: numeroLido(bruto.custoTotal),
    valorClienteTotal: numeroLido(bruto.valorClienteTotal),
  };
}

const custoDoAtendimentoRef = (id: string) => documentoDaClinica(ATTENDANCE_COSTS_COLLECTION, id);

/** O total dos materiais no documento dele — o que o Financeiro soma. Na base antiga, não há. */
const gravarCustoDoAtendimento = (
  gravacao: WriteBatch | Transaction,
  registro: MateriaisDoAtendimento,
  agora: string
) => {
  if (!baseComFuncoes()) return;
  // As duas têm o mesmo `set`, mas a união dos tipos não deixa chamar direto.
  (gravacao as WriteBatch).set(custoDoAtendimentoRef(registro.atendimentoId), {
    custoMateriais: registro.custoTotal,
    updatedAt: agora,
  });
};

/** As marcas dos materiais no atendimento (na base antiga, com o total junto). */
const marcasDosMateriais = (registro: MateriaisDoAtendimento, agora: string) => {
  const semValor = linhasSemValor(registro.itens);
  return {
    materiaisRegistradosEm: registro.createdAt || agora,
    ...(baseComFuncoes() ? {} : { custoMateriais: registro.custoTotal }),
    // Some quando a última linha ganha valor — é o "falta valor" do Financeiro que se apaga.
    materiaisSemValor: semValor > 0 ? semValor : deleteField(),
    updatedAt: agora,
  };
};

/** Os ids dos lotes de uma lista de produtos — em pedaços de 30, o limite do `in`. */
async function idsDosLotesDosProdutos(produtoIds: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < produtoIds.length; i += 30) {
    const snap = await getDocs(
      query(colecaoDaClinica(STOCK_LOTS_COLLECTION), where('produtoId', 'in', produtoIds.slice(i, i + 30)))
    );
    snap.forEach((d) => ids.push(d.id));
  }
  return ids;
}

const loteRef = (id: string) => documentoDaClinica(STOCK_LOTS_COLLECTION, id);

/**
 * Grava os materiais e, junto, a marca e o total no atendimento — e a **baixa no estoque**.
 *
 * Numa transação: lê o registro anterior e os lotes dos produtos, devolve aos lotes o que o
 * registro anterior tinha tirado e tira de novo (`planejarBaixa` — o lote que vence primeiro sai
 * primeiro, e o lote que a linha já tinha, ou que alguém escolheu, vem antes). Cada linha grava de
 * que lote saiu. Feito numa transação para duas gravações ao mesmo tempo não tirarem do mesmo
 * saldo sem se ver.
 *
 * Só registro novo, ou que já deu baixa antes (`baixaNoEstoque`), mexe no estoque: corrigir um
 * registro de antes do controle de lotes não tira do estoque de hoje. E se o estoque não puder
 * ser lido (regras ainda não publicadas), os materiais são gravados como antes, sem baixa — o
 * relatório do atendimento não pode falhar por causa do estoque.
 */
export async function saveMateriaisDoAtendimento(registro: MateriaisDoAtendimento): Promise<void> {
  const agora = new Date().toISOString();
  const ref = documentoDaClinica(ATTENDANCE_MATERIALS_COLLECTION, registro.atendimentoId);
  const refDoAtendimento = documentoDaClinica(ATTENDANCES_COLLECTION, registro.atendimentoId);

  let candidatos: string[] | null = null;
  try {
    const anterior = await getDoc(ref);
    const dados = anterior.exists() ? (anterior.data() as Record<string, unknown>) : null;
    if (!dados || dados.baixaNoEstoque) {
      const ids = new Set<string>();
      paraArray<MateriaisDoAtendimento['itens'][number]>(dados?.itens).forEach((m) =>
        paraArray<{ loteId: string }>(m.lotes).forEach((s) => s.loteId && ids.add(s.loteId))
      );
      const produtoIds = [...new Set(registro.itens.map((i) => i.produtoId).filter((id): id is string => !!id))];
      (await idsDosLotesDosProdutos(produtoIds)).forEach((id) => ids.add(id));
      candidatos = [...ids];
    }
  } catch (e) {
    console.warn('O estoque não pôde ser lido — os materiais são gravados sem baixa:', e);
    candidatos = null;
  }

  if (candidatos === null) {
    const batch = writeBatch(db);
    batch.set(ref, cleanForFirestore({ ...registro, id: registro.atendimentoId, updatedAt: agora }));
    batch.update(refDoAtendimento, marcasDosMateriais(registro, agora));
    gravarCustoDoAtendimento(batch, registro, agora);
    await comConfirmacaoDoServidor(batch.commit(), 'dos materiais');
    return;
  }

  const ids = candidatos;
  await comConfirmacaoDoServidor(
    runTransaction(db, async (tx) => {
      const anterior = await tx.get(ref);
      const lotesLidos = await Promise.all(ids.map((id) => tx.get(loteRef(id))));
      const dados = anterior.exists() ? (anterior.data() as Record<string, unknown>) : null;
      const comBaixa = !dados || !!dados.baixaNoEstoque;
      let itens = registro.itens;
      let saldos: Record<string, number> = {};
      if (comBaixa) {
        const lotes = lotesLidos
          .filter((l) => l.exists())
          .map((l) => normalizarLote({ ...(l.data() as Record<string, unknown>), id: l.id }));
        const plano = planejarBaixa({
          anteriores: paraArray<MateriaisDoAtendimento['itens'][number]>(dados?.itens),
          novas: registro.itens,
          lotes,
        });
        itens = plano.linhas;
        saldos = plano.saldos;
      }
      tx.set(
        ref,
        cleanForFirestore({
          ...registro,
          itens,
          id: registro.atendimentoId,
          ...(comBaixa ? { baixaNoEstoque: true } : {}),
          updatedAt: agora,
        })
      );
      tx.update(refDoAtendimento, marcasDosMateriais(registro, agora));
      gravarCustoDoAtendimento(tx, registro, agora);
      Object.entries(saldos).forEach(([id, saldo]) => tx.update(loteRef(id), { saldo, updatedAt: agora }));
    }),
    'dos materiais'
  );
}

/**
 * Devolve ao estoque o que um registro de materiais tirou e apaga o registro, numa transação. Não
 * faz nada se o registro não deu baixa — quem chama apaga do jeito de sempre. Devolve se agiu.
 */
async function devolverAoEstoqueEApagar(atendimentoId: string, apagarMarcas: boolean): Promise<boolean> {
  const ref = documentoDaClinica(ATTENDANCE_MATERIALS_COLLECTION, atendimentoId);
  const anterior = await getDoc(ref);
  const dados = anterior.exists() ? (anterior.data() as Record<string, unknown>) : null;
  if (!dados?.baixaNoEstoque) return false;
  const ids = [
    ...new Set(
      paraArray<MateriaisDoAtendimento['itens'][number]>(dados.itens).flatMap((m) =>
        paraArray<{ loteId: string }>(m.lotes).map((s) => s.loteId).filter(Boolean)
      )
    ),
  ];
  const agora = new Date().toISOString();
  await comConfirmacaoDoServidor(
    runTransaction(db, async (tx) => {
      const atual = await tx.get(ref);
      const lotesLidos = await Promise.all(ids.map((id) => tx.get(loteRef(id))));
      if (atual.exists()) {
        const lotes = lotesLidos
          .filter((l) => l.exists())
          .map((l) => normalizarLote({ ...(l.data() as Record<string, unknown>), id: l.id }));
        const { saldos } = planejarBaixa({
          anteriores: paraArray<MateriaisDoAtendimento['itens'][number]>((atual.data() as Record<string, unknown>).itens),
          novas: [],
          lotes,
        });
        Object.entries(saldos).forEach(([id, saldo]) => tx.update(loteRef(id), { saldo, updatedAt: agora }));
        tx.delete(ref);
      }
      if (baseComFuncoes()) tx.delete(custoDoAtendimentoRef(atendimentoId));
      if (apagarMarcas) {
        tx.update(documentoDaClinica(ATTENDANCES_COLLECTION, atendimentoId), {
          materiaisRegistradosEm: deleteField(),
          custoMateriais: deleteField(),
          materiaisSemValor: deleteField(),
          updatedAt: agora,
        });
      }
    }),
    'da devolução ao estoque'
  );
  return true;
}

/** O inverso de `saveMateriaisDoAtendimento`: devolve ao estoque, apaga as linhas, a marca e o total. */
export async function deleteMateriaisDoAtendimento(atendimentoId: string): Promise<void> {
  if (await devolverAoEstoqueEApagar(atendimentoId, true)) return;
  const batch = writeBatch(db);
  batch.delete(documentoDaClinica(ATTENDANCE_MATERIALS_COLLECTION, atendimentoId));
  if (baseComFuncoes()) batch.delete(custoDoAtendimentoRef(atendimentoId));
  batch.update(documentoDaClinica(ATTENDANCES_COLLECTION, atendimentoId), {
    materiaisRegistradosEm: deleteField(),
    custoMateriais: deleteField(),
    materiaisSemValor: deleteField(),
    updatedAt: new Date().toISOString(),
  });
  await comConfirmacaoDoServidor(batch.commit(), 'dos materiais');
}

/**
 * Antes de apagar um atendimento (ou a paciente inteira): o que os materiais dele tiraram volta
 * ao estoque. Sem esperar sucesso — a exclusão não pode falhar por causa do estoque.
 */
async function devolverAoEstoqueAntesDeApagar(atendimentoId: string): Promise<void> {
  try {
    await devolverAoEstoqueEApagar(atendimentoId, false);
  } catch (e) {
    console.warn('O atendimento sai, mas o que ele usou não voltou ao estoque:', e);
  }
}

// ==========================================
// LOTES, TIPOS E PEDIDOS DE COMPRA
// ==========================================

/** Os lotes do estoque, zerados inclusive — a lista do tipo mostra o histórico. */
export function subscribeToLotesDeEstoque(
  onUpdate: (data: LoteDeEstoque[]) => void,
  onError?: (err: Error) => void
) {
  const fechado = semAcesso('custos', onUpdate);
  if (fechado) return fechado;
  return onSnapshot(
    colecaoDaClinica(STOCK_LOTS_COLLECTION),
    (snapshot) => {
      const items: LoteDeEstoque[] = [];
      snapshot.forEach((d) => items.push(normalizarLote({ ...(d.data() as Record<string, unknown>), id: d.id })));
      onUpdate(items);
    },
    (error) => {
      if (!isQuotaOrOfflineError(error)) console.error('Stock lots subscription error:', error);
      if (onError) onError(error);
    }
  );
}

export function subscribeToTiposDeProduto(
  onUpdate: (data: TipoDeProduto[]) => void,
  onError?: (err: Error) => void
) {
  const fechado = semAcesso('custos', onUpdate);
  if (fechado) return fechado;
  return onSnapshot(
    colecaoDaClinica(STOCK_TYPES_COLLECTION),
    (snapshot) => {
      const items: TipoDeProduto[] = [];
      snapshot.forEach((d) => {
        const b = d.data() as Record<string, unknown>;
        items.push({
          id: d.id,
          nome: String(b.nome || ''),
          minimo: Number(b.minimo) > 0 ? Number(b.minimo) : undefined,
          unidade: b.unidade ? String(b.unidade) : undefined,
          updatedAt: b.updatedAt as string | undefined,
        });
      });
      onUpdate(items);
    },
    (error) => {
      if (!isQuotaOrOfflineError(error)) console.error('Stock types subscription error:', error);
      if (onError) onError(error);
    }
  );
}

/** Grava o mínimo de um tipo. Sem mínimo, o documento sai: tipo sem mínimo é a ausência dele. */
export async function saveTipoDeProduto(tipo: TipoDeProduto): Promise<void> {
  const ref = documentoDaClinica(STOCK_TYPES_COLLECTION, tipo.id);
  if (!tipo.minimo || tipo.minimo <= 0) {
    await deleteDoc(ref);
    return;
  }
  await setDoc(ref, cleanForFirestore({ ...tipo, updatedAt: new Date().toISOString() }));
}

export function subscribeToPedidosDeCompra(
  onUpdate: (data: PedidoDeCompra[]) => void,
  onError?: (err: Error) => void
) {
  const fechado = semAcesso('custos', onUpdate);
  if (fechado) return fechado;
  return onSnapshot(
    colecaoDaClinica(PURCHASE_ORDERS_COLLECTION),
    (snapshot) => {
      const items: PedidoDeCompra[] = [];
      snapshot.forEach((d) => items.push(normalizarPedido({ ...(d.data() as Record<string, unknown>), id: d.id })));
      items.sort((a, b) => (b.dataCompra + b.createdAt).localeCompare(a.dataCompra + a.createdAt));
      onUpdate(items);
    },
    (error) => {
      if (!isQuotaOrOfflineError(error)) console.error('Purchase orders subscription error:', error);
      if (onError) onError(error);
    }
  );
}

/**
 * Registra um pedido de compra num lote só: os produtos novos, o custo dos que já existiam
 * (passa a ser o desta compra), um lote por linha e o pedido. Tudo ou nada — um pedido pela
 * metade deixaria lote sem pedido ou produto sem lote.
 */
export async function registrarPedidoDeCompra(dados: {
  pedido: PedidoDeCompra;
  lotes: LoteDeEstoque[];
  produtosNovos: ProdutoDeEstoque[];
  produtosComCusto: ProdutoDeEstoque[];
}): Promise<void> {
  const agora = new Date().toISOString();
  const batch = writeBatch(db);
  dados.produtosNovos.forEach((p) => {
    const { produto, custo } = separarCustoDoProduto(
      cleanForFirestore({ ...p, updatedAt: agora }) as unknown as Record<string, unknown>
    );
    batch.set(documentoDaClinica(STOCK_PRODUCTS_COLLECTION, p.id), produto);
    if (custo) batch.set(custoDoProdutoRef(p.id), custo);
  });
  dados.produtosComCusto.forEach((p) => {
    const { produto, custo } = separarCustoDoProduto({
      custoUnitario: p.custoUnitario,
      ...(p.caixa ? { caixa: cleanForFirestore({ ...p.caixa }) } : {}),
      updatedAt: agora,
    });
    batch.update(documentoDaClinica(STOCK_PRODUCTS_COLLECTION, p.id), produto);
    if (custo) batch.set(custoDoProdutoRef(p.id), custo);
  });
  dados.lotes.forEach((l) => batch.set(loteRef(l.id), cleanForFirestore({ ...l })));
  batch.set(
    documentoDaClinica(PURCHASE_ORDERS_COLLECTION, dados.pedido.id),
    cleanForFirestore({ ...dados.pedido, itens: dados.pedido.itens.map((i) => ({ ...i })) })
  );
  await comConfirmacaoDoServidor(batch.commit(), 'do pedido de compra');
}

/** Apaga o pedido e os lotes dele. Quem chama confere antes que nenhum lote foi usado. */
export async function excluirPedidoDeCompra(pedido: PedidoDeCompra): Promise<void> {
  const batch = writeBatch(db);
  pedido.itens.forEach((i) => i.loteId && batch.delete(loteRef(i.loteId)));
  batch.delete(documentoDaClinica(PURCHASE_ORDERS_COLLECTION, pedido.id));
  await comConfirmacaoDoServidor(batch.commit(), 'da exclusão do pedido');
}

/**
 * Corrige o saldo de um lote — perda, vencido, contagem — e guarda a correção no próprio lote,
 * com o saldo de antes, o novo, o motivo e quem fez.
 */
export async function ajustarLote(loteId: string, para: number, motivo: string, porNome?: string): Promise<void> {
  const ref = loteRef(loteId);
  const agora = new Date().toISOString();
  await comConfirmacaoDoServidor(
    runTransaction(db, async (tx) => {
      const atual = await tx.get(ref);
      if (!atual.exists()) throw new Error('Este lote não existe mais.');
      const de = Number((atual.data() as Record<string, unknown>).saldo) || 0;
      tx.update(ref, {
        saldo: para,
        ajustes: arrayUnion(cleanForFirestore({ em: agora, de, para, motivo, porNome })),
        updatedAt: agora,
      });
    }),
    'do ajuste'
  );
}

/** Corrige o código do lote ou a validade — o que foi digitado errado na compra. */
export async function atualizarLote(loteId: string, campos: { lote?: string; validade?: string }): Promise<void> {
  await updateDoc(loteRef(loteId), {
    lote: campos.lote?.trim() ? campos.lote.trim() : deleteField(),
    validade: campos.validade ? campos.validade : deleteField(),
    updatedAt: new Date().toISOString(),
  });
}

// ==========================================
// SIMULAÇÃO DE CUSTO
// ==========================================

/**
 * As simulações de custo que esta pessoa pode ver: a administradora, todas; a profissional, só as
 * que ela criou.
 *
 * A profissional pede só as dela já na consulta, e não todas para filtrar na tela: na Zulia as
 * regras recusam a consulta que pudesse trazer a simulação de outra pessoa — é o que faz o
 * "cada uma vê só as suas" valer também fora do painel.
 */
export function subscribeToSimulacoesDeCusto(
  filtro: { uid: string; todas: boolean },
  onUpdate: (data: SimulacaoDeCusto[]) => void,
  onError?: (err: Error) => void
) {
  const fechado = semAcesso('custos', onUpdate);
  if (fechado) return fechado;
  const base = colecaoDaClinica(COST_SIMULATIONS_COLLECTION);
  const consulta = filtro.todas ? base : query(base, where('criadoPorUid', '==', filtro.uid));
  return onSnapshot(
    consulta,
    (snapshot) => {
      const items: SimulacaoDeCusto[] = [];
      snapshot.forEach((docSnap) => {
        items.push(normalizarSimulacao({ ...(docSnap.data() as Record<string, unknown>), id: docSnap.id }));
      });
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdate(items);
    },
    (error) => {
      if (isQuotaOrOfflineError(error)) {
        console.warn('Simulações de custo offline/cota diária atingida.');
      } else {
        console.error('Cost simulations subscription error:', error);
      }
      if (onError) onError(error);
    }
  );
}

/** Grava a simulação inteira — ela é pequena, e a tela sempre tem a versão completa. */
export async function saveSimulacaoDeCusto(simulacao: SimulacaoDeCusto): Promise<void> {
  await comConfirmacaoDoServidor(
    setDoc(documentoDaClinica(COST_SIMULATIONS_COLLECTION, simulacao.id), cleanForFirestore({ ...simulacao })),
    'da simulação'
  );
}

export async function deleteSimulacaoDeCusto(simulacaoId: string): Promise<void> {
  await deleteDoc(documentoDaClinica(COST_SIMULATIONS_COLLECTION, simulacaoId));
}

/**
 * Encerra a anamnese manualmente, fechando o link da paciente.
 *
 * A trava automática depende de haver atendimento realizado lançado no sistema; este é o caminho
 * para a clínica que não usa o módulo de atendimentos com disciplina. Ver `anamneseFechada()`.
 */
export async function encerrarAnamnese(recordId: string): Promise<void> {
  const agora = new Date().toISOString();
  await updateDoc(documentoDaClinica(ANAMNESIS_RECORDS_COLLECTION, recordId), {
    encerradaEm: agora,
    updatedAt: agora,
  });
}

/**
 * "Sem avaliação": o tratamento desta anamnese segue direto para o atendimento e o relatório.
 * `false` desfaz — a avaliação volta a ser o próximo passo.
 */
export async function marcarAvaliacaoDispensada(recordId: string, dispensada: boolean): Promise<void> {
  const agora = new Date().toISOString();
  await comConfirmacaoDoServidor(
    updateDoc(documentoDaClinica(ANAMNESIS_RECORDS_COLLECTION, recordId), {
      avaliacaoDispensadaEm: dispensada ? agora : deleteField(),
      updatedAt: agora,
    }),
    'da ficha'
  );
}

/** Reabre a ficha encerrada à mão. Não destrava o que a regra do atendimento fechou. */
export async function reabrirAnamnese(recordId: string): Promise<void> {
  await updateDoc(documentoDaClinica(ANAMNESIS_RECORDS_COLLECTION, recordId), {
    encerradaEm: deleteField(),
    updatedAt: new Date().toISOString(),
  });
}

/** Atalho local: evita a leitura de confirmação em toda abertura, depois da primeira. */
const MIGRACAO_AVALIACAO_LOCAL_KEY = 'lavie:avaliacao-separada:v1';

/** As migrações que já rodaram nesta clínica. Documento único, lido do servidor. */
async function migracoesAplicadasNaClinica(): Promise<string[] | null> {
  try {
    const snap = await getDocFromServer(documentoDaClinica(CLINIC_SETTINGS_COLLECTION, MIGRATIONS_DOC_ID));
    if (!snap.exists()) return [];
    return paraArray<string>((snap.data() as Record<string, unknown>).aplicadas);
  } catch (e) {
    console.warn('Não foi possível ler o marcador de migrações:', e);
    return null;
  }
}

/**
 * Tira as perguntas da profissional de dentro das fichas de anamnese e as instala como fichas de
 * avaliação, uma vez por clínica.
 *
 * O que ela move, por ficha de anamnese que tenha alguma pergunta `publicoAlvo: 'medico'`:
 * as perguntas em si, e a referência do mapa anatômico anotável (só a URL do Storage — nenhuma
 * imagem é reenviada). O que ela **não** faz é apagar os campos `fotoModelo*` da anamnese:
 * `BlankAnamnesisSheet` ainda os lê para imprimir ficha em branco, e apagar quebraria isso. Eles
 * ficam como legado, ignorados no preenchimento novo.
 *
 * O controle mora no banco (`clinic_settings/migrations`), e não no localStorage, porque a
 * pergunta que ele responde é sobre a clínica, não sobre o navegador: uma marca local faria tudo
 * isto rodar de novo em cada aparelho novo e ressuscitar na anamnese perguntas que a equipe
 * tivesse apagado de propósito.
 *
 * Fichas `oculta` ficam de fora. São as treze do laser por área, já aposentadas — criar treze
 * fichas de avaliação a partir delas reconstruiria exatamente a duplicação que aposentá-las
 * resolveu, e as perguntas delas não renderizam em preenchimento nenhum de qualquer forma.
 */
async function migrarPerguntasProfissionalParaAvaliacao(): Promise<void> {
  try {
    if (lerLocal(MIGRACAO_AVALIACAO_LOCAL_KEY)) return;
  } catch {
    // localStorage indisponível — segue pela leitura no servidor.
  }

  const jaAplicadas = await migracoesAplicadasNaClinica();
  if (jaAplicadas === null) return; // leitura falhou; tenta de novo no próximo boot
  if (jaAplicadas.includes(MIGRACAO_AVALIACAO)) {
    try {
      gravarLocal(MIGRACAO_AVALIACAO_LOCAL_KEY, '1');
    } catch {
      // sem atalho local; a leitura acima continua resolvendo
    }
    return;
  }

  try {
    // Do servidor nos três casos: um cache frio devolveria as fichas sem o que a equipe
    // acrescentou na tela, e as gravações abaixo apagariam esse trabalho.
    const [tplSnap, procSnap, gerSnap] = await Promise.all([
      getDocsFromServer(colecaoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION)),
      getDocsFromServer(colecaoDaClinica(PROCEDURES_COLLECTION)),
      getDocsFromServer(colecaoDaClinica(ANAMNESIS_GENERAL_QUESTIONS_COLLECTION)),
    ]);

    const catalogo: Procedure[] = [];
    procSnap.forEach((d) => catalogo.push({ ...(d.data() as Procedure), id: d.id }));

    const batch = writeBatch(db);
    let mexeu = false;

    const todas: AnamnesisTemplate[] = [];
    tplSnap.forEach((d) => todas.push({ ...(d.data() as AnamnesisTemplate), id: d.id }));

    // Todo o "o que vai para onde" mora em `planejarMigracao`, que roda sem banco e é conferido
    // por `scripts/verificar-migracao-avaliacao.ts` e ensaiado contra backup real por
    // `scripts/ensaiar-migracao-avaliacao.ts`. Aqui só se traduz o plano em gravações.
    const plano = planejarMigracao(todas, catalogo);

    plano.fichas.forEach((ficha) => {
      batch.set(
        documentoDaClinica(EVALUATION_TEMPLATES_COLLECTION, ficha.id),
        cleanForFirestore({ ...ficha, updatedAt: new Date().toISOString() }),
        { merge: true }
      );
      mexeu = true;
    });

    plano.anamneses.forEach((alvo) => {
      const original = todas.find((t) => t.id === alvo.id);
      batch.update(documentoDaClinica(ANAMNESIS_TEMPLATES_COLLECTION, alvo.id), {
        perguntasEspecificas: alvo.perguntasQueFicam.map((q) => cleanForFirestore(q)),
        migracoesAplicadas: Array.from(
          new Set([...(paraArray<string>(original?.migracoesAplicadas) || []), MIGRACAO_AVALIACAO])
        ),
        updatedAt: new Date().toISOString(),
      });
      mexeu = true;
    });

    // Perguntas gerais marcadas como da profissional viram perguntas gerais de avaliação: valem
    // para toda avaliação, venha de onde vier o procedimento.
    gerSnap.forEach((d) => {
      const q = { ...(d.data() as AnamnesisQuestion), id: d.id };
      if ((q.publicoAlvo || 'paciente') !== 'medico') return;
      batch.set(
        documentoDaClinica(EVALUATION_GENERAL_QUESTIONS_COLLECTION, q.id),
        cleanForFirestore({ ...q, publicoAlvo: undefined }),
        { merge: true }
      );
      batch.delete(documentoDaClinica(ANAMNESIS_GENERAL_QUESTIONS_COLLECTION, q.id));
      mexeu = true;
    });

    batch.set(
      documentoDaClinica(CLINIC_SETTINGS_COLLECTION, MIGRATIONS_DOC_ID),
      {
        aplicadas: Array.from(new Set([...jaAplicadas, MIGRACAO_AVALIACAO])),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    await batch.commit();
    if (mexeu) {
      console.log('Perguntas da profissional migradas para fichas de avaliação.');
    }

    try {
      gravarLocal(MIGRACAO_AVALIACAO_LOCAL_KEY, '1');
    } catch {
      // sem atalho local; a leitura do marcador continua resolvendo
    }
  } catch (e) {
    // Não derruba o boot: a migração tenta de novo na próxima abertura. O app funciona com as
    // perguntas ainda na anamnese — a tela nova simplesmente mostra menos fichas.
    //
    // `permission-denied` tem mensagem própria porque é a causa esperada logo depois de subir
    // esta versão: as coleções `evaluation_*` são novas e caem no `allow read, write: if false`
    // do catch-all até `firestore.rules` ser publicado. Sem dizer isto em voz alta, o sintoma é
    // "as perguntas do profissional continuam na anamnese" e a causa fica invisível.
    if ((e as { code?: string })?.code === 'permission-denied') {
      console.error(
        'MIGRAÇÃO DAS FICHAS DE AVALIAÇÃO BLOQUEADA: o banco recusou a escrita em ' +
          '"evaluation_templates". As regras novas ainda não foram publicadas. Rode ' +
          '`firebase deploy --only firestore:rules,storage` e recarregue a página. ' +
          'Nada foi alterado; a migração roda sozinha na próxima abertura.'
      );
    } else {
      console.warn('Migração das fichas de avaliação falhou; tentará de novo:', e);
    }
  }
}

// ==========================================
// A AVALIAÇÃO VIRA ATENDIMENTO (E A FICHA DELA, RELATÓRIO)
// ==========================================

/** Atalho local da migração, pelo mesmo motivo do atalho das anteriores. */
const MIGRACAO_AVALIACAO_VIRA_RELATORIO_LOCAL_KEY = 'lavie:avaliacao-vira-relatorio:v1';

/**
 * Converte as fichas de avaliação desta clínica em fichas e relatórios do procedimento fixo
 * Avaliação, uma vez por clínica. O que vai para onde é decidido por `planejarMigracaoDaAvaliacao`
 * (sem banco, conferido por `scripts/verificar-avaliacao-vira-relatorio.ts`); aqui só se lê do
 * servidor e se grava.
 *
 * Grava, por avaliação preenchida: o atendimento novo da Avaliação (ou a marca no atendimento que
 * já existia), o relatório e a exclusão da avaliação — no mesmo lote, para nenhuma ficar sem a
 * outra. Os ids são fixos (`atd-aval-<id da avaliação>`): dois aparelhos rodando ao mesmo tempo
 * gravam o mesmo documento, e não dois. As fichas-modelo e as perguntas gerais de avaliação
 * ficam onde estão, sem tela nenhuma que as leia: não há por que apagar o que foi copiado.
 *
 * Antes de pôr um relatório num atendimento que já existia, confere no servidor que ele ainda não
 * tem relatório; se tiver, a avaliação ganha o seu próprio atendimento da Avaliação.
 */
async function migrarAvaliacoesParaRelatorios(): Promise<void> {
  try {
    if (lerLocal(MIGRACAO_AVALIACAO_VIRA_RELATORIO_LOCAL_KEY)) return;
  } catch {
    // localStorage indisponível — segue pela leitura no servidor.
  }

  const jaAplicadas = await migracoesAplicadasNaClinica();
  if (jaAplicadas === null) return; // leitura falhou; tenta de novo no próximo boot
  const marcarLocal = () => {
    try {
      gravarLocal(MIGRACAO_AVALIACAO_VIRA_RELATORIO_LOCAL_KEY, '1');
    } catch {
      // sem atalho local; a leitura do marcador continua resolvendo
    }
  };
  if (jaAplicadas.includes(MIGRACAO_AVALIACAO_VIRA_RELATORIO)) {
    marcarLocal();
    return;
  }

  try {
    const [fichasSnap, geraisSnap, relSnap, registrosSnap, procSnap, avaliacaoSnap] = await Promise.all([
      getDocsFromServer(colecaoDaClinica(EVALUATION_TEMPLATES_COLLECTION)),
      getDocsFromServer(colecaoDaClinica(EVALUATION_GENERAL_QUESTIONS_COLLECTION)),
      getDocsFromServer(colecaoDaClinica(FOLLOWUP_TEMPLATES_COLLECTION)),
      getDocsFromServer(colecaoDaClinica(EVALUATION_RECORDS_COLLECTION)),
      getDocsFromServer(colecaoDaClinica(PROCEDURES_COLLECTION)),
      getDocFromServer(documentoDaClinica(CLINIC_SETTINGS_COLLECTION, PROCEDIMENTO_AVALIACAO_DOC_ID)),
    ]);

    const fichasDeAvaliacao: EvaluationTemplate[] = [];
    fichasSnap.forEach((d) =>
      fichasDeAvaliacao.push(normalizarFichaAvaliacaoLida({ ...(d.data() as EvaluationTemplate), id: d.id }))
    );
    const geraisDeAvaliacao: AnamnesisQuestion[] = [];
    geraisSnap.forEach((d) => geraisDeAvaliacao.push({ ...(d.data() as AnamnesisQuestion), id: d.id }));
    geraisDeAvaliacao.sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    const fichasDeRelatorio: EvaluationTemplate[] = [];
    relSnap.forEach((d) => fichasDeRelatorio.push({ ...(d.data() as EvaluationTemplate), id: d.id }));
    const registros: EvaluationRecord[] = [];
    registrosSnap.forEach((d) => registros.push(normalizarRegistroDeFichaLido(d.id, d.data())));
    const catalogo: Procedure[] = [];
    procSnap.forEach((d) => {
      if (d.id !== PROCEDIMENTO_AVALIACAO_ID) catalogo.push({ ...(d.data() as Procedure), id: d.id });
    });
    const avaliacao = avaliacaoLida(
      avaliacaoSnap.exists() ? (avaliacaoSnap.data() as Record<string, unknown>) : undefined
    );

    // Os atendimentos só fazem falta se há avaliação preenchida para pôr em algum.
    const atendimentos: Attendance[] = [];
    if (registros.length > 0) {
      const atdSnap = await getDocsFromServer(colecaoDaClinica(ATTENDANCES_COLLECTION));
      atdSnap.forEach((d) => atendimentos.push({ ...(d.data() as Attendance), id: d.id }));
    }

    const agora = new Date().toISOString();
    const plano = planejarMigracaoDaAvaliacao({
      fichasDeAvaliacao,
      geraisDeAvaliacao,
      fichasDeRelatorio,
      registros,
      atendimentos,
      catalogo,
      avaliacao,
      agora,
    });

    // ---- fichas-modelo e focos da Avaliação ----
    const lote = writeBatch(db);
    plano.fichas.forEach((ficha) => {
      lote.set(
        documentoDaClinica(FOLLOWUP_TEMPLATES_COLLECTION, ficha.id),
        cleanForFirestore({ ...ficha, updatedAt: agora })
      );
    });
    const focosAntes = focosDoProcedimento(avaliacao);
    if (plano.focosDaAvaliacao.length !== focosAntes.length) {
      lote.set(
        documentoDaClinica(CLINIC_SETTINGS_COLLECTION, PROCEDIMENTO_AVALIACAO_DOC_ID),
        { focos: plano.focosDaAvaliacao, updatedAt: agora },
        { merge: true }
      );
    }
    await lote.commit();

    // ---- as avaliações preenchidas, cada uma com o seu atendimento, no mesmo lote ----
    const porOrigem = new Map(registros.map((r) => [r.id, r]));
    const itens = await Promise.all(
      plano.relatorios.map(async (item) => {
        if (item.atendimentoNovo) return item;
        // Atendimento que já existia: confere que ninguém gravou relatório nele desde a leitura.
        const jaTem = await getDocFromServer(
          documentoDaClinica(FOLLOWUP_RECORDS_COLLECTION, item.relatorio.id)
        ).then((d) => d.exists());
        return jaTem ? paraAtendimentoNovo(item, porOrigem.get(item.origemId)!, avaliacao, agora) : item;
      })
    );

    for (const grupo of emLotes(itens, Math.floor((GRAVACOES_POR_LOTE - 2) / 3))) {
      const loteDosRegistros = writeBatch(db);
      grupo.forEach((item) => {
        if (item.atendimentoNovo) {
          loteDosRegistros.set(
            documentoDaClinica(ATTENDANCES_COLLECTION, item.atendimentoNovo.id),
            cleanForFirestore(item.atendimentoNovo),
            { merge: true }
          );
        } else {
          loteDosRegistros.update(documentoDaClinica(ATTENDANCES_COLLECTION, item.relatorio.id), {
            acompanhamentoPreenchidoEm: item.relatorio.preenchidoEm || agora,
            ...(item.focoNoAtendimentoExistente ? { focos: [item.focoNoAtendimentoExistente] } : {}),
            updatedAt: agora,
          });
        }
        loteDosRegistros.set(
          documentoDaClinica(FOLLOWUP_RECORDS_COLLECTION, item.relatorio.id),
          cleanForFirestore(item.relatorio),
          { merge: true }
        );
        loteDosRegistros.delete(documentoDaClinica(EVALUATION_RECORDS_COLLECTION, item.origemId));
      });
      await loteDosRegistros.commit();
    }

    await setDoc(
      documentoDaClinica(CLINIC_SETTINGS_COLLECTION, MIGRATIONS_DOC_ID),
      {
        aplicadas: Array.from(new Set([...jaAplicadas, MIGRACAO_AVALIACAO_VIRA_RELATORIO])),
        updatedAt: agora,
      },
      { merge: true }
    );
    if (plano.fichas.length > 0 || itens.length > 0) {
      console.log(
        `Avaliação virou atendimento: ${plano.fichas.length} ficha(s)-modelo e ${itens.length} ` +
          'avaliação(ões) preenchida(s) passaram a relatório.'
      );
    }
    marcarLocal();
  } catch (e) {
    // Não derruba o boot: tenta de novo na próxima abertura. O que já foi gravado não se repete —
    // os ids são fixos, e a avaliação migrada já saiu da coleção antiga.
    console.warn('A migração das avaliações para relatórios falhou; tentará de novo:', e);
  }
}
