import {
  ClinicProfile,
  FormaDoRecibo,
  PagamentoDoRecibo,
  Quote,
  QuoteComprovante,
  Recibo,
  ReciboClinica,
  ReciboItem,
} from '../types';
import { formatBRL, formatCpf } from './formatters';
import { calcularOrcamento, itemEhProduto, itemQuantidade, itemSessoes, itemValorFinal } from './quoteCalc';
import { quantidadeDoProduto } from './estoque';
import { nomeDaClinica } from './marca';
import { focosDe, nomeComFoco } from './procedimentoAvaliacao';

/**
 * As regras da nota de recibo que não dependem de tela nem de banco: os nomes das formas de
 * pagamento, o valor por extenso, a frase de quitação e o que o recibo herda de um orçamento.
 */

export const NOME_FORMA_DO_RECIBO: Record<FormaDoRecibo, string> = {
  pix: 'Pix',
  debito: 'Cartão de débito',
  credito: 'Cartão de crédito',
  dinheiro: 'Dinheiro',
};

/** O rótulo curto das pílulas da lista: "Pix", "Débito", "Crédito 3×". */
export const NOME_CURTO_DA_FORMA: Record<FormaDoRecibo, string> = {
  pix: 'Pix',
  debito: 'Débito',
  credito: 'Crédito',
  dinheiro: 'Dinheiro',
};

export const PARCELAS_MAXIMAS = 12;

/** Quantas vezes, já saneado: só o crédito parcela, e nunca menos de 1. */
export const parcelasDoRecibo = (r: Pick<Recibo, 'forma' | 'parcelas'>): number =>
  r.forma === 'credito' ? Math.min(PARCELAS_MAXIMAS, Math.max(1, Math.round(r.parcelas || 1))) : 1;

const FORMAS_DO_RECIBO: FormaDoRecibo[] = ['pix', 'debito', 'credito', 'dinheiro'];

/**
 * As partes de como a cliente pagou. O recibo pago numa forma só (todos os antigos) vira uma parte
 * com a forma, o valor e as parcelas dele — assim quem lê não precisa saber dos dois formatos.
 */
export const partesDoPagamento = (
  r: Pick<Recibo, 'forma' | 'parcelas' | 'valor'> & Partial<Pick<Recibo, 'pagamentos'>>
): PagamentoDoRecibo[] => {
  const partes = (r.pagamentos || []).filter((p) => p && p.valor > 0);
  if (partes.length > 0) return partes;
  return [
    { id: 'unica', forma: r.forma, valor: r.valor, parcelas: r.forma === 'credito' ? r.parcelas : undefined },
  ];
};

/** A cliente pagou em mais de uma forma neste recibo. */
export const pagoEmVariasFormas = (r: Partial<Pick<Recibo, 'pagamentos'>>): boolean =>
  (r.pagamentos || []).filter((p) => p && p.valor > 0).length > 1;

/** Os comprovantes do recibo — a lista, ou o comprovante único dos recibos de antes dela. */
export const comprovantesDoRecibo = (
  r: Partial<Pick<Recibo, 'comprovantes' | 'comprovante'>>
): QuoteComprovante[] => {
  if (Array.isArray(r.comprovantes)) return r.comprovantes.filter((c) => c && c.url);
  return r.comprovante?.url ? [r.comprovante] : [];
};

/** "Crédito 3×", "Crédito à vista", "Pix" — de uma forma só. */
const rotuloCurtoDaForma = (p: Pick<PagamentoDoRecibo, 'forma' | 'parcelas'>): string => {
  if (p.forma !== 'credito') return NOME_CURTO_DA_FORMA[p.forma];
  const n = parcelasDoRecibo(p);
  return n > 1 ? `Crédito ${n}×` : 'Crédito à vista';
};

/** "Crédito 3×", "Pix" — e, pago em mais de uma forma, "Pix + Crédito 5×". */
export const rotuloCurtoDoPagamento = (
  r: Pick<Recibo, 'forma' | 'parcelas'> & Partial<Pick<Recibo, 'pagamentos'>>
): string => {
  const partes = (r.pagamentos || []).filter((p) => p && p.valor > 0);
  if (partes.length > 1) return partes.map(rotuloCurtoDaForma).join(' + ');
  return rotuloCurtoDaForma(r);
};

/**
 * As linhas do "Como foi pago" do PDF, para o recibo pago em mais de uma forma: "Entrada · Pix",
 * "Restante · Cartão de crédito, 5× de R$ 450,00", cada uma com o valor dela.
 */
export const linhasDoPagamento = (
  r: Pick<Recibo, 'forma' | 'parcelas' | 'valor'> & Partial<Pick<Recibo, 'pagamentos'>>
): { rotulo: string; valor: number }[] => {
  const partes = partesDoPagamento(r);
  const comEntrada = partes.some((p) => p.entrada);
  return partes.map((p) => {
    const n = parcelasDoRecibo(p);
    const forma =
      p.forma === 'credito'
        ? n > 1
          ? `${NOME_FORMA_DO_RECIBO.credito}, ${n}× de ${formatBRL(p.valor / n)}`
          : `${NOME_FORMA_DO_RECIBO.credito} à vista`
        : NOME_FORMA_DO_RECIBO[p.forma];
    const etapa = p.entrada ? 'Entrada' : comEntrada ? 'Restante' : null;
    return { rotulo: etapa ? `${etapa} · ${forma}` : forma, valor: p.valor };
  });
};

/**
 * "À vista" ou "Parcelado em 3× de R$ 500,00". No recibo de um orçamento parcelado sem cartão,
 * qual pagamento é este: "Entrada (1 de 6)", "Pagamento 3 de 6".
 */
export const condicaoDoPagamento = (
  r: Pick<Recibo, 'forma' | 'parcelas' | 'valor' | 'parcelaDoOrcamento'>
): string => {
  const etapa = r.parcelaDoOrcamento;
  if (etapa) return etapa.entrada ? `Entrada (1 de ${etapa.de})` : `Pagamento ${etapa.ordem} de ${etapa.de}`;
  const n = parcelasDoRecibo(r);
  return n > 1 ? `Parcelado em ${n}× de ${formatBRL(r.valor / n)}` : 'À vista';
};

/** O que faltava pagar do orçamento parcelado depois deste recibo — "Quitado" no último. */
export const saldoDoRecibo = (r: Pick<Recibo, 'parcelaDoOrcamento'>): string | null => {
  const etapa = r.parcelaDoOrcamento;
  if (!etapa) return null;
  return etapa.saldo >= 0.01 ? formatBRL(etapa.saldo) : 'Quitado';
};

// ==========================================
// VALOR POR EXTENSO
// ==========================================

const UNIDADES = [
  'zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
  'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove',
];
const DEZENAS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CENTENAS = [
  '', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos',
  'seiscentos', 'setecentos', 'oitocentos', 'novecentos',
];

/** De 1 a 999: "cento e vinte e três". */
const ateMil = (n: number): string => {
  if (n === 100) return 'cem';
  const partes: string[] = [];
  const c = Math.floor(n / 100);
  const resto = n % 100;
  if (c > 0) partes.push(CENTENAS[c]);
  if (resto > 0) {
    if (resto < 20) partes.push(UNIDADES[resto]);
    else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      partes.push(u > 0 ? `${DEZENAS[d]} e ${UNIDADES[u]}` : DEZENAS[d]);
    }
  }
  return partes.join(' e ');
};

const GRUPOS: [string, string][] = [
  ['', ''],
  ['mil', 'mil'],
  ['milhão', 'milhões'],
  ['bilhão', 'bilhões'],
];

/** Um número inteiro por extenso, como se lê num cheque: "mil e quinhentos", "dois mil trezentos". */
export const inteiroPorExtenso = (n: number): string => {
  if (n === 0) return 'zero';
  const grupos: number[] = [];
  let resto = n;
  while (resto > 0) {
    grupos.push(resto % 1000);
    resto = Math.floor(resto / 1000);
  }

  // Do grupo mais alto para o mais baixo, pulando os zerados
  const lidos: { valor: number; texto: string }[] = [];
  for (let i = grupos.length - 1; i >= 0; i--) {
    const g = grupos[i];
    if (g === 0) continue;
    const [singular, plural] = GRUPOS[i] || ['', ''];
    // "mil", nunca "um mil"
    const numero = i === 1 && g === 1 ? '' : ateMil(g);
    const escala = i === 0 ? '' : g === 1 ? singular : plural;
    lidos.push({ valor: g, texto: [numero, escala].filter(Boolean).join(' ') });
  }

  // O "e" entre grupos só entra antes do último, e só quando ele é menor que cem ou uma centena
  // redonda: "mil e cem", "mil e cinquenta", mas "mil duzentos e trinta".
  return lidos
    .map((l, i) => {
      if (i === 0) return l.texto;
      const ultimo = i === lidos.length - 1;
      return ultimo && (l.valor < 100 || l.valor % 100 === 0) ? `e ${l.texto}` : l.texto;
    })
    .join(' ');
};

/** "mil e quinhentos reais e cinquenta centavos". É o que vai entre parênteses no recibo. */
export const valorPorExtenso = (valor: number): string => {
  const totalCentavos = Math.round(Math.abs(valor || 0) * 100);
  const reais = Math.floor(totalCentavos / 100);
  const centavos = totalCentavos % 100;

  const partes: string[] = [];
  if (reais > 0) {
    // "um milhão de reais", mas "um milhão e quinhentos mil reais"
    const de = reais >= 1_000_000 && reais % 1_000_000 === 0 ? ' de' : '';
    partes.push(`${inteiroPorExtenso(reais)}${de} ${reais === 1 ? 'real' : 'reais'}`);
  }
  if (centavos > 0) {
    partes.push(`${inteiroPorExtenso(centavos)} ${centavos === 1 ? 'centavo' : 'centavos'}`);
  }
  return partes.length > 0 ? partes.join(' e ') : 'zero real';
};

// ==========================================
// DATAS
// ==========================================

const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

/** "2026-10-15" (ou ISO) → "15 de outubro de 2026". Para a linha de local e data do recibo. */
export const dataPorExtenso = (valor?: string): string => {
  if (!valor) return '';
  const d = valor.length === 10 ? new Date(`${valor}T12:00:00`) : new Date(valor);
  if (isNaN(d.getTime())) return '';
  return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
};

/** ISO → "2026-10-15" no fuso de quem usa — o valor de um campo de data. */
export const isoParaDia = (iso?: string): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// ==========================================
// TEXTO DO RECIBO
// ==========================================

/** "123.456.789-01", ou nada quando não há os 11 dígitos. */
export const cpfLegivel = (cpf?: string): string => {
  const digitos = (cpf || '').replace(/\D/g, '');
  return digitos.length === 11 ? formatCpf(digitos) : '';
};

/** "12345678000190" → "12.345.678/0001-90". Progressivo: serve também ao campo enquanto se digita. */
export const formatCnpj = (raw?: string): string =>
  (raw || '')
    .replace(/\D/g, '')
    .slice(0, 14)
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');

/**
 * A frase que abre o recibo, antes da tabela dos procedimentos: "Declaramos o recebimento de
 * [nome], CPF …, da importância de R$ … (por extenso), referente a:".
 */
export const declaracaoDoRecibo = (r: Pick<Recibo, 'pacienteNome' | 'pacienteCpf' | 'valor'>): string => {
  const cpf = cpfLegivel(r.pacienteCpf);
  return (
    `Declaramos o recebimento de ${r.pacienteNome}${cpf ? `, CPF ${cpf},` : ''} da importância de ` +
    `${formatBRL(r.valor)} (${valorPorExtenso(r.valor)}), referente a:`
  );
};

/** "três mil reais" → "Três mil reais" — o extenso sozinho, no bloco preto do valor. */
export const comMaiuscula = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1);

// ==========================================
// ITENS
// ==========================================

/** Quantos itens cabem: o recibo é uma folha só, e não pagina. */
export const MAXIMO_DE_ITENS = 8;

/**
 * As linhas da tabela. O recibo antigo, de antes da lista, tinha só o "Referente a" em texto —
 * vira uma linha com ele, para continuar abrindo, imprimindo e editando como os novos.
 */
export const itensDoRecibo = (r: Pick<Recibo, 'itens' | 'referente'>): ReciboItem[] => {
  const itens = (r.itens || []).filter((i) => (i.titulo || '').trim());
  if (itens.length > 0) return itens;
  const referente = (r.referente || '').trim();
  return referente ? [{ id: 'referente', titulo: referente, sessoes: 1 }] : [];
};

/** "1 sessão", "5 sessões". */
export const sessoesLegivel = (sessoes?: number): string => {
  const n = Math.max(1, Math.round(sessoes || 1));
  return `${n} ${n === 1 ? 'sessão' : 'sessões'}`;
};

/** A coluna Qtd. da tabela: "5 sessões" no procedimento, "2 frascos" ou "50 U" no produto. */
export const quantidadeLegivel = (item: ReciboItem): string =>
  item.produtoId || item.unidade
    ? quantidadeDoProduto(item.quantidade || 1, item.unidade || 'un')
    : sessoesLegivel(item.sessoes);

const centavos = (valor: number): number => Math.round((valor + Number.EPSILON) * 100) / 100;

/**
 * A soma dos itens, para as linhas "Subtotal" e "Desconto" da tabela — ou `null` quando algum item
 * está sem valor: somar só parte dos itens daria um subtotal que não é o de nada.
 */
export const subtotalDoRecibo = (itens: Pick<ReciboItem, 'valor'>[]): number | null => {
  if (itens.length === 0 || itens.some((i) => !(typeof i.valor === 'number' && i.valor > 0))) return null;
  return centavos(itens.reduce((soma, i) => soma + (i.valor || 0), 0));
};

/** "Botox, Preenchimento labial" — a linha curta dos cartões da lista. */
export const resumoDosItens = (r: Pick<Recibo, 'itens' | 'referente'>): string =>
  itensDoRecibo(r)
    .map((i) => i.titulo.trim())
    .join(', ');

// ==========================================
// NOME DA CLÍNICA
// ==========================================

/**
 * "La Vie Clinique – Clínica de Estética Facial e Corporal" → o nome curto, que vai grande no
 * cabeçalho, e o complemento, que vai em caixa alta logo abaixo. Sem travessão, o nome inteiro é
 * o nome curto.
 */
export const partesDoNomeDaClinica = (nome: string): { curto: string; complemento?: string } => {
  const [curto, ...resto] = (nome || '').split(/\s+[–—-]\s+/);
  const complemento = resto.join(' – ').trim();
  return { curto: curto.trim() || nome, complemento: complemento || undefined };
};

/** Congela os dados da clínica que o recibo mostra. */
export const montarClinicaDoRecibo = (clinic: ClinicProfile): ReciboClinica => ({
  name: clinic.name,
  tagline: clinic.tagline || undefined,
  cityState: clinic.cityState || undefined,
  address: clinic.address || undefined,
  phone: clinic.phone || undefined,
  email: clinic.email || undefined,
  instagram: clinic.instagram || undefined,
  cnpj: clinic.cnpj?.replace(/\D/g, '') || clinic.cnpj?.trim() || undefined,
});

// ==========================================
// O QUE O RECIBO HERDA DO ORÇAMENTO
// ==========================================

/**
 * Os itens do orçamento como linhas do recibo: o nome, as sessões (ou a quantidade, no produto) e
 * o valor que o item tinha no orçamento — já com o desconto dele. O que o orçamento abateu do
 * total inteiro (plano combinado, desconto da forma de pagamento) vai para o desconto do recibo:
 * ver `pagamentosSugeridos`.
 */
export const itensDoOrcamento = (quote: Pick<Quote, 'itens'>): ReciboItem[] =>
  quote.itens
    .filter((i) => i.titulo.trim())
    .slice(0, MAXIMO_DE_ITENS)
    .map((i) => {
      const valor = itemValorFinal(i);
      const base = {
        id: crypto.randomUUID(),
        // Com o foco no nome: "Harmonização Glútea · Trocanter" — o recibo é a mesma conversa.
        titulo: nomeComFoco(i.titulo.trim(), focosDe(i)),
        valor: valor > 0 ? valor : undefined,
        procedureId: i.procedureId,
      };
      return itemEhProduto(i)
        ? { ...base, produtoId: i.produtoId, unidade: i.unidade || 'un', quantidade: itemQuantidade(i) }
        : { ...base, sessoes: itemSessoes(i) };
    });

/** Uma forma de pagamento aceita pelo orçamento, já como o recibo a registraria. */
export interface PagamentoSugerido {
  id: string;
  rotulo: string;
  /** A forma do pagamento — no cartão com entrada, a do restante (o crédito). */
  forma: FormaDoRecibo;
  parcelas: number;
  /** O total desta forma, entrada inclusive. */
  valor: number;
  /** O que o orçamento abateu da soma dos itens nesta forma: plano combinado + o desconto dela. */
  desconto: number;
  /** Cartão com entrada: quanto e como foi a entrada — o recibo abre em "Entrada + restante". */
  entrada?: { valor: number; forma: FormaDoRecibo };
}

/**
 * As formas que o orçamento aceitava, cada uma com o valor que ela cobra — o atalho "como a
 * cliente pagou?" do formulário. A primeira é a principal, que é também o total do orçamento.
 *
 * Cada uma traz também o desconto: os itens do recibo nascem com o valor de cada um no orçamento,
 * e a soma deles menos este desconto é o valor da forma — o Pix com 10% abate mais que o cartão.
 *
 * Cartão do orçamento vira crédito: o orçamento não distingue débito, e é o crédito que parcela.
 */
export const pagamentosSugeridos = (quote: Quote): PagamentoSugerido[] => {
  const totais = calcularOrcamento(quote);
  return totais.opcoesPagamento.map((o) => {
    const forma: FormaDoRecibo = o.forma === 'cartao' ? 'credito' : o.forma;
    const parcelas = forma === 'credito' ? o.parcelas : 1;
    const entrada = o.entrada > 0 ? { valor: o.entrada, forma: (o.formaDaEntrada || 'pix') as FormaDoRecibo } : undefined;
    const nome = rotuloCurtoDoPagamento({ forma, parcelas });
    return {
      id: o.id,
      forma,
      parcelas,
      valor: o.valorFinal,
      desconto: centavos(totais.descontoCombinadoValor + o.descontoValor),
      entrada,
      rotulo: entrada
        ? `Entrada ${NOME_CURTO_DA_FORMA[entrada.forma]} + ${nome} · ${formatBRL(o.valorFinal)}`
        : `${nome} · ${formatBRL(o.valorFinal)}`,
    };
  });
};

// ==========================================
// LISTAS
// ==========================================

/** Os recibos de um orçamento, do mais antigo para o mais novo — a ordem em que entram no PDF. */
export const recibosDoOrcamento = (recibos: Recibo[], quoteId: string): Recibo[] =>
  recibos
    .filter((r) => r.quoteId === quoteId)
    .sort((a, b) => (a.dataPagamento + a.createdAt).localeCompare(b.dataPagamento + b.createdAt));

/** "Camila Albuquerque - Recibo 2026-0007.pdf" — sem os caracteres que o sistema de arquivos rejeita. */
export const nomeDoArquivoDoRecibo = (r: Pick<Recibo, 'pacienteNome' | 'numero'>): string => {
  const nome = r.pacienteNome.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
  return `${nome || 'Cliente'} - Recibo ${r.numero}.pdf`;
};

/**
 * Põe um recibo lido do banco numa forma em que as telas confiem — número e textos como texto,
 * valor como número. Um documento torto não pode derrubar a lista inteira.
 */
export const normalizarRecibo = (bruto: Partial<Recibo> & { id: string }): Recibo => ({
  ...(bruto as Recibo),
  numero: String(bruto.numero || ''),
  ano: Number(bruto.ano) || 0,
  sequencia: Number(bruto.sequencia) || 0,
  dataPagamento: String(bruto.dataPagamento || '').slice(0, 10),
  valor: Number(bruto.valor) || 0,
  forma: FORMAS_DO_RECIBO.includes(bruto.forma as FormaDoRecibo) ? (bruto.forma as FormaDoRecibo) : 'pix',
  pagamentos: Array.isArray(bruto.pagamentos)
    ? bruto.pagamentos
        .filter((p) => p && typeof p === 'object' && Number(p.valor) > 0)
        .map((p, n) => ({
          id: String(p.id || `parte-${n}`),
          forma: FORMAS_DO_RECIBO.includes(p.forma) ? p.forma : 'pix',
          valor: Number(p.valor),
          parcelas: p.forma === 'credito' && Number(p.parcelas) > 1 ? Math.round(Number(p.parcelas)) : undefined,
          entrada: p.entrada ? true : undefined,
        }))
    : undefined,
  comprovantes: Array.isArray(bruto.comprovantes)
    ? bruto.comprovantes.filter((c) => c && typeof c === 'object' && typeof c.url === 'string' && c.url)
    : undefined,
  pacienteNome: String(bruto.pacienteNome || ''),
  itens: Array.isArray(bruto.itens)
    ? bruto.itens
        .filter((i) => i && typeof i === 'object')
        .map((i, n) => ({
          ...i,
          id: String(i.id || `item-${n}`),
          titulo: String(i.titulo || ''),
          sessoes: Number(i.sessoes) > 0 ? Number(i.sessoes) : undefined,
          valor: typeof i.valor === 'number' && i.valor > 0 ? i.valor : undefined,
          quantidade: Number(i.quantidade) > 0 ? Number(i.quantidade) : undefined,
        }))
    : undefined,
  desconto: typeof bruto.desconto === 'number' && bruto.desconto > 0 ? bruto.desconto : undefined,
  clinica: bruto.clinica && typeof bruto.clinica === 'object' ? bruto.clinica : { name: nomeDaClinica() },
  createdAt: String(bruto.createdAt || ''),
});
