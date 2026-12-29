import type { Attendance, ClinicProfile, Patient, Quote, Recibo } from '../types';
import { nomeDosProcedimentos, ROTULO_DO_STATUS } from './attendances';
import { equipeInteira } from './equipe';
import { emOrdem } from './firestoreShapes';
import { formatBRL, formatDateOnly } from './formatters';
import { NOME_FORMA_DO_RECIBO } from './recibos';
import { chaveDeNome } from './templateMatching';

/**
 * O histórico de alterações da clínica (`audit_log`): quem mudou o quê, e quando.
 *
 * Aqui mora o que cada mudança **diz**, sem banco: o serviço (`services/historico.ts`) e o servidor
 * só acrescentam a data e o nome e gravam. Duas regras do que entra:
 *
 * - do **cadastro**, só o nome do campo que mudou ("CPF, telefone"), nunca o valor: o histórico não
 *   pode virar uma segunda cópia dos dados pessoais, que sobreviveria à exclusão da paciente;
 * - de **ficha de saúde**, só que ela foi apagada ou movida — nenhuma resposta, nenhum tema.
 */

export type AreaDoHistorico =
  | 'cadastro'
  | 'agenda'
  | 'orcamento'
  | 'recibo'
  | 'documento'
  | 'ficha'
  | 'ajustes'
  /** Logins e funções — só o servidor registra. */
  | 'equipe';

export const ROTULO_DA_AREA: Record<AreaDoHistorico, string> = {
  cadastro: 'Cadastro',
  agenda: 'Agenda',
  orcamento: 'Orçamento',
  recibo: 'Recibo',
  documento: 'Documento',
  ficha: 'Ficha',
  ajustes: 'Ajustes',
  equipe: 'Equipe',
};

/** Um campo que mudou. Sem `de`/`para`, só se sabe que mudou (texto livre, dado pessoal). */
export interface MudancaDoHistorico {
  campo: string;
  de?: string;
  para?: string;
}

export interface EntradaDoHistorico {
  area: AreaDoHistorico;
  /** `criou`, `alterou`, `excluiu`, `remarcou`... — curto e estável, para filtrar. */
  acao: string;
  alvoId: string;
  /** De quem ou do que é: o nome da paciente, o número do orçamento. */
  alvoNome?: string;
  pacienteId?: string;
  /** A frase da tela. */
  resumo: string;
  mudancas?: MudancaDoHistorico[];
}

/** Um registro lido. `em` já em ISO. */
export interface RegistroDoHistorico extends EntradaDoHistorico {
  id: string;
  em: string;
  porUid: string;
  porNome: string;
}

/** Quem assina o que foi feito pela cliente, por um link, sem login. */
export const UID_DA_CLIENTE = 'cliente';

const LIMITE_DE_TEXTO = 200;
const LIMITE_DE_MUDANCAS = 20;

const curto = (texto: string, limite = LIMITE_DE_TEXTO) =>
  texto.length > limite ? `${texto.slice(0, limite - 1)}…` : texto;

/** O registro pronto para gravar, nos limites que a regra do banco confere. */
export const entradaParaGravar = (e: EntradaDoHistorico): Record<string, unknown> => ({
  area: e.area,
  acao: curto(e.acao, 40),
  alvoId: curto(e.alvoId),
  ...(e.alvoNome ? { alvoNome: curto(e.alvoNome) } : {}),
  ...(e.pacienteId ? { pacienteId: curto(e.pacienteId) } : {}),
  resumo: curto(e.resumo, 500),
  ...(e.mudancas && e.mudancas.length > 0
    ? {
        mudancas: e.mudancas.slice(0, LIMITE_DE_MUDANCAS).map((m) => ({
          campo: curto(m.campo, 80),
          ...(m.de !== undefined ? { de: curto(m.de) } : {}),
          ...(m.para !== undefined ? { para: curto(m.para) } : {}),
        })),
      }
    : {}),
});

// ==========================================
// O QUE MUDOU
// ==========================================

interface CampoComparado<T> {
  rotulo: string;
  ler: (dado: T) => unknown;
  /** Como mostrar o valor. Sem isto, só se diz que o campo mudou. */
  mostrar?: (dado: T) => string;
}

/** Vazio é vazio: ausente, nulo, texto em branco e lista vazia são a mesma coisa para o histórico. */
const chave = (valor: unknown): string => {
  if (valor === undefined || valor === null || valor === false) return '';
  if (typeof valor === 'string') return valor.trim();
  if (Array.isArray(valor)) return valor.length === 0 ? '' : JSON.stringify(emOrdem(valor));
  if (typeof valor === 'object') return JSON.stringify(emOrdem(valor));
  return String(valor);
};

function comparar<T>(antes: T, depois: T, campos: CampoComparado<T>[]): MudancaDoHistorico[] {
  return campos
    .filter((c) => chave(c.ler(antes)) !== chave(c.ler(depois)))
    .map((c) =>
      c.mostrar
        ? { campo: c.rotulo, de: c.mostrar(antes) || '—', para: c.mostrar(depois) || '—' }
        : { campo: c.rotulo }
    );
}

const listar = (mudancas: MudancaDoHistorico[]) => mudancas.map((m) => m.campo).join(', ');

// ==========================================
// CADASTRO
// ==========================================

/** O cadastro antigo guardava com ponto e traço; salvar só tira a pontuação, e isso não é mudança. */
const soDigitos = (texto?: string) => (texto || '').replace(/\D/g, '');

const CAMPOS_DO_CADASTRO: CampoComparado<Partial<Patient>>[] = [
  { rotulo: 'Nome', ler: (p) => p.nome },
  { rotulo: 'Telefone', ler: (p) => soDigitos(p.contato) },
  { rotulo: 'CPF', ler: (p) => soDigitos(p.cpf) },
  { rotulo: 'Data de nascimento', ler: (p) => p.dataNascimento },
  { rotulo: 'E-mail', ler: (p) => p.email },
  { rotulo: 'Gênero', ler: (p) => p.genero },
  { rotulo: 'Endereço', ler: (p) => p.endereco },
  { rotulo: 'Observações', ler: (p) => p.observacoes },
];

/** A gravação do cadastro. `null` quando nada do cadastro mudou (só uma foto do antes e depois). */
export function entradaDoCadastro(
  antes: Partial<Patient> | null,
  depois: Patient,
  { nasceu, fotos }: { nasceu: boolean; fotos?: boolean }
): EntradaDoHistorico | null {
  const base = { area: 'cadastro' as const, alvoId: depois.id, alvoNome: depois.nome, pacienteId: depois.id };
  if (nasceu) return { ...base, acao: 'criou', resumo: `Cadastrou ${depois.nome}` };
  // Fora do cache: sabe-se que gravou, não o que mudou.
  if (!antes) return { ...base, acao: 'alterou', resumo: `Alterou o cadastro de ${depois.nome}` };
  const mudancas = comparar<Partial<Patient>>(antes, depois, CAMPOS_DO_CADASTRO);
  if (fotos) mudancas.push({ campo: 'Fotos do antes e depois' });
  if (mudancas.length === 0) return null;
  return { ...base, acao: 'alterou', resumo: `Alterou o cadastro de ${depois.nome}: ${listar(mudancas)}`, mudancas };
}

// ==========================================
// AGENDA
// ==========================================

const quando = (a: Pick<Attendance, 'data' | 'hora'>) =>
  [formatDateOnly(a.data), a.hora].filter(Boolean).join(' às ');

const CAMPOS_DO_ATENDIMENTO: CampoComparado<Attendance>[] = [
  { rotulo: 'Data', ler: (a) => a.data, mostrar: (a) => formatDateOnly(a.data) },
  { rotulo: 'Hora', ler: (a) => a.hora, mostrar: (a) => a.hora || '' },
  { rotulo: 'Situação', ler: (a) => a.status, mostrar: (a) => (a.status ? ROTULO_DO_STATUS[a.status] : 'Realizado') },
  { rotulo: 'Paciente', ler: (a) => a.pacienteId, mostrar: (a) => a.pacienteNome },
  { rotulo: 'Procedimento', ler: (a) => nomeDosProcedimentos(a), mostrar: (a) => nomeDosProcedimentos(a) },
  { rotulo: 'Profissional', ler: (a) => a.professionalId, mostrar: (a) => a.profissionalNome || '' },
  { rotulo: 'Duração', ler: (a) => a.duracaoMin, mostrar: (a) => (a.duracaoMin ? `${a.duracaoMin} min` : '') },
  { rotulo: 'Sala', ler: (a) => a.salaId },
  { rotulo: 'Plano de sessões', ler: (a) => a.planoId },
  { rotulo: 'Observações', ler: (a) => a.observacoes },
];

const doAtendimento = (a: Attendance) => ({
  area: 'agenda' as const,
  alvoId: a.id,
  alvoNome: a.pacienteNome,
  pacienteId: a.pacienteId || undefined,
});

const descricaoDaVisita = (a: Attendance) => `${nomeDosProcedimentos(a) || 'Atendimento'} de ${a.pacienteNome}`;

/** A gravação de um atendimento, novo ou editado. `null` quando nada que importa mudou. */
export function entradaDoAtendimento(antes: Attendance | null, depois: Attendance): EntradaDoHistorico | null {
  const base = doAtendimento(depois);
  if (!antes) {
    return {
      ...base,
      acao: 'criou',
      resumo: `${depois.status === 'agendado' ? 'Agendou' : 'Registrou'} ${descricaoDaVisita(depois)}, ${quando(depois)}`,
    };
  }
  const mudancas = comparar(antes, depois, CAMPOS_DO_ATENDIMENTO);
  if (mudancas.length === 0) return null;
  const soSituacao = mudancas.length === 1 && antes.status !== depois.status && depois.status;
  return {
    ...base,
    acao: 'alterou',
    resumo: soSituacao
      ? `Marcou ${descricaoDaVisita(depois)}, ${quando(depois)}, como ${ROTULO_DO_STATUS[depois.status!].toLowerCase()}`
      : `Alterou ${descricaoDaVisita(depois)}: ${listar(mudancas)}`,
    mudancas,
  };
}

export const entradaDaExclusaoDoAtendimento = (a: Attendance): EntradaDoHistorico => ({
  ...doAtendimento(a),
  acao: 'excluiu',
  resumo: `Excluiu ${descricaoDaVisita(a)}, ${quando(a)}`,
});

export const entradaDaRemarcacao = (de: Attendance, para: Attendance, aprovada?: boolean): EntradaDoHistorico => ({
  ...doAtendimento(para),
  acao: 'remarcou',
  resumo: `${aprovada ? 'Aprovou o horário pedido pela cliente e remarcou' : 'Remarcou'} ${descricaoDaVisita(para)}`,
  mudancas: [{ campo: 'Horário', de: quando(de), para: quando(para) }],
});

export const entradaDaConfirmacao = (a: Attendance, confirmado: boolean): EntradaDoHistorico => ({
  ...doAtendimento(a),
  acao: confirmado ? 'confirmou' : 'desmarcou',
  resumo: `${confirmado ? 'Marcou como confirmado' : 'Desmarcou a confirmação de'} ${descricaoDaVisita(a)}, ${quando(a)}`,
});

const RESPOSTA_DA_CLIENTE = {
  confirmar: 'confirmou que vem',
  nao_vai: 'avisou que não vai poder ir',
  remarcar: 'pediu outro horário',
} as const;

/** A resposta que a cliente deu pelo link — é dela, embora quem a grave seja o painel aberto. */
export const entradaDaRespostaDaCliente = (
  a: Attendance,
  tipo: keyof typeof RESPOSTA_DA_CLIENTE
): EntradaDoHistorico => ({
  ...doAtendimento(a),
  acao: ACAO_DA_CLIENTE,
  resumo: `${a.pacienteNome} ${RESPOSTA_DA_CLIENTE[tipo] || 'respondeu'} pelo link: ${nomeDosProcedimentos(a) || 'atendimento'}, ${quando(a)}`,
});

export const ACAO_DA_CLIENTE = 'resposta-da-cliente';

// ==========================================
// ORÇAMENTO
// ==========================================

const STATUS_DO_ORCAMENTO: Record<string, string> = {
  rascunho: 'Rascunho',
  enviado: 'Enviado',
  pago: 'Pago',
  recusado: 'Recusado',
  cancelado: 'Cancelado',
};

export const nomeDoStatusDoOrcamento = (status: unknown): string => STATUS_DO_ORCAMENTO[String(status)] || String(status || '');

const CAMPOS_DO_ORCAMENTO: CampoComparado<Quote>[] = [
  { rotulo: 'Paciente', ler: (q) => q.pacienteNome, mostrar: (q) => q.pacienteNome },
  { rotulo: 'Total', ler: (q) => q.total, mostrar: (q) => formatBRL(q.total) },
  { rotulo: 'Validade', ler: (q) => (q.dataValidade || '').slice(0, 10), mostrar: (q) => formatDateOnly((q.dataValidade || '').slice(0, 10)) },
  { rotulo: 'Procedimentos', ler: (q) => q.itens },
  { rotulo: 'Desconto do plano', ler: (q) => (q.temDescontoCombinado ? q.descontoCombinadoPercentual || 0 : null) },
  { rotulo: 'Pagamento', ler: (q) => q.pagamento },
  { rotulo: 'Observações', ler: (q) => q.observacoes },
  { rotulo: 'Texto de apresentação', ler: (q) => q.textoApresentacao },
];

const doOrcamento = (q: Quote) => ({
  area: 'orcamento' as const,
  alvoId: q.id,
  alvoNome: `Orçamento ${q.numero} · ${q.pacienteNome}`,
  pacienteId: q.pacienteId || undefined,
});

const nomeDoOrcamento = (q: Quote) => `o orçamento ${q.numero}, de ${q.pacienteNome}`;

export const entradaDoOrcamento = (
  acao: 'criou' | 'enviou' | 'excluiu' | 'cancelou',
  q: Quote
): EntradaDoHistorico => ({
  ...doOrcamento(q),
  acao,
  resumo: `${{ criou: 'Criou', enviou: 'Compartilhou', excluiu: 'Excluiu', cancelou: 'Cancelou' }[acao]} ${nomeDoOrcamento(q)}, ${formatBRL(q.total)}`,
});

export function entradaDaEdicaoDoOrcamento(antes: Quote, depois: Quote): EntradaDoHistorico | null {
  const mudancas = comparar(antes, depois, CAMPOS_DO_ORCAMENTO);
  if (mudancas.length === 0) return null;
  return { ...doOrcamento(depois), acao: 'alterou', resumo: `Alterou ${nomeDoOrcamento(depois)}: ${listar(mudancas)}`, mudancas };
}

/** A troca de situação do orçamento: pago, recusado, desfeito. */
export const entradaDoDesfechoDoOrcamento = (q: Quote, para: string, frase: string): EntradaDoHistorico => ({
  ...doOrcamento(q),
  acao: 'mudou-situacao',
  resumo: `${frase} ${nomeDoOrcamento(q)}`,
  mudancas: [{ campo: 'Situação', de: nomeDoStatusDoOrcamento(q.status), para: nomeDoStatusDoOrcamento(para) }],
});

export const entradaDaSubstituicao = (anterior: Quote, novo: Quote): EntradaDoHistorico => ({
  ...doOrcamento(novo),
  acao: 'substituiu',
  resumo: `Substituiu o orçamento ${anterior.numero} pelo ${novo.numero}, de ${novo.pacienteNome}`,
  mudancas: [{ campo: 'Total', de: formatBRL(anterior.total), para: formatBRL(novo.total) }],
});

export const entradaDoComprovante = (q: Quote, anexou: boolean): EntradaDoHistorico => ({
  ...doOrcamento(q),
  acao: 'alterou',
  resumo: `${anexou ? 'Anexou o comprovante de' : 'Removeu o comprovante de'} ${nomeDoOrcamento(q)}`,
});

// ==========================================
// RECIBO
// ==========================================

const CAMPOS_DO_RECIBO: CampoComparado<Recibo>[] = [
  { rotulo: 'Paciente', ler: (r) => r.pacienteNome, mostrar: (r) => r.pacienteNome },
  { rotulo: 'CPF', ler: (r) => r.pacienteCpf },
  { rotulo: 'Valor', ler: (r) => r.valor, mostrar: (r) => formatBRL(r.valor) },
  { rotulo: 'Data do pagamento', ler: (r) => r.dataPagamento, mostrar: (r) => formatDateOnly(r.dataPagamento) },
  {
    rotulo: 'Forma de pagamento',
    ler: (r) => [r.forma, r.parcelas || 1, r.pagamentos || []],
    mostrar: (r) => ((r.pagamentos?.length || 0) > 1 ? 'Várias formas' : NOME_FORMA_DO_RECIBO[r.forma] || ''),
  },
  { rotulo: 'Itens', ler: (r) => r.itens },
  { rotulo: 'Desconto', ler: (r) => r.desconto || null },
  { rotulo: 'Comprovantes', ler: (r) => (r.comprovantes || []).map((c) => c.url) },
];

const doRecibo = (r: Recibo) => ({
  area: 'recibo' as const,
  alvoId: r.id,
  alvoNome: `Recibo ${r.numero} · ${r.pacienteNome}`,
  pacienteId: r.pacienteId || undefined,
});

export const entradaDoRecibo = (acao: 'criou' | 'excluiu', r: Recibo): EntradaDoHistorico => ({
  ...doRecibo(r),
  acao,
  resumo: `${acao === 'criou' ? 'Emitiu' : 'Excluiu'} o recibo ${r.numero}, de ${r.pacienteNome}, ${formatBRL(r.valor)}`,
});

export function entradaDaEdicaoDoRecibo(antes: Recibo, depois: Recibo): EntradaDoHistorico | null {
  const mudancas = comparar(antes, depois, CAMPOS_DO_RECIBO);
  if (mudancas.length === 0) return null;
  return {
    ...doRecibo(depois),
    acao: 'alterou',
    resumo: `Corrigiu o recibo ${depois.numero}, de ${depois.pacienteNome}: ${listar(mudancas)}`,
    mudancas,
  };
}

// ==========================================
// FICHAS DE SAÚDE
// ==========================================

/** Só que ela saiu, e de quem era: nem o tema nem uma resposta entram aqui. */
export const entradaDaExclusaoDaFicha = (
  qual: 'a anamnese' | 'o relatório',
  id: string,
  ficha: { pacienteId?: string; pacienteNome?: string } | null
): EntradaDoHistorico => ({
  area: 'ficha',
  acao: 'excluiu',
  alvoId: id,
  alvoNome: ficha?.pacienteNome,
  pacienteId: ficha?.pacienteId || undefined,
  resumo: `Excluiu ${qual} de ${ficha?.pacienteNome || 'uma cliente'}`,
});

// ==========================================
// AJUSTES
// ==========================================

const doPerfil = (rotulo: string, ...chaves: (keyof ClinicProfile)[]): CampoComparado<ClinicProfile> => ({
  rotulo,
  ler: (c) => chaves.map((k) => chave(c[k])),
});

/** Os dados das pessoas. O login e a função ficam de fora: quem os muda, e registra, é o servidor. */
const equipeParaComparar = (c: ClinicProfile) =>
  equipeInteira(c)
    .map(({ uid: _uid, isAdmin: _admin, ...pessoa }) =>
      Object.entries(pessoa).filter(([campo, valor]) => campo !== 'papel' && chave(valor) !== '')
    )
    .map((campos) => Object.fromEntries(campos))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

const CAMPOS_DOS_AJUSTES: CampoComparado<ClinicProfile>[] = [
  doPerfil('Nome e apresentação', 'name', 'tagline', 'catalogWelcomeNote', 'consultationNote'),
  doPerfil('Logo e capa', 'logoUrl', 'coverBannerUrl', 'watermarkEnabled'),
  doPerfil('Contato e endereço', 'phone', 'email', 'instagram', 'address', 'cityState', 'googleMapsUrl', 'cnpj'),
  { rotulo: 'Dados da equipe', ler: equipeParaComparar },
  doPerfil('Aparência dos PDFs', 'corDosDocumentos', 'fontesDosDocumentos', 'logoNosDocumentos'),
  doPerfil('Padrões do orçamento', 'quoteValidityDays', 'quoteCombinedDiscountPerItem', 'quoteCombinedDiscountCap', 'quoteLegalNotice', 'quoteOpeningTemplate'),
  doPerfil('Agenda e salas', 'agendaExpediente', 'agendaIntervaloMin', 'agendaSalas'),
  doPerfil('Mensagens do WhatsApp', 'mensagemDeConfirmacao', 'mensagemDaAnamnese', 'mensagemDoOrcamento', 'mensagemDoDocumento', 'mensagemDoRecibo'),
];

export function entradaDosAjustes(antes: ClinicProfile, depois: ClinicProfile): EntradaDoHistorico | null {
  const mudancas = comparar(antes, depois, CAMPOS_DOS_AJUSTES);
  if (mudancas.length === 0) return null;
  return {
    area: 'ajustes',
    acao: 'alterou',
    alvoId: 'main_profile',
    alvoNome: 'Ajustes da clínica',
    resumo: `Alterou os Ajustes: ${listar(mudancas)}`,
    mudancas,
  };
}

// ==========================================
// A LEITURA
// ==========================================

export interface FiltroDoHistorico {
  area?: AreaDoHistorico | null;
  porUid?: string | null;
  /** Cada palavra tem de aparecer no registro, em qualquer ordem, sem acento nem maiúscula. */
  busca?: string;
}

export function filtrarHistorico(registros: RegistroDoHistorico[], { area, porUid, busca }: FiltroDoHistorico): RegistroDoHistorico[] {
  const palavras = chaveDeNome(busca || '').split(' ').filter(Boolean);
  return registros.filter((r) => {
    if (area && r.area !== area) return false;
    if (porUid && r.porUid !== porUid) return false;
    if (palavras.length === 0) return true;
    const texto = chaveDeNome([r.resumo, r.alvoNome, r.porNome, ...(r.mudancas || []).map((m) => m.campo)].join(' '));
    return palavras.every((p) => texto.includes(p));
  });
}

/** O dia do registro, no fuso de quem está olhando. */
export const diaDoRegistro = (iso: string): string => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
