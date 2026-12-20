/**
 * Número digitado do jeito brasileiro — "3.250,00", "54,17", "0,0035" — lido e escrito de volta.
 *
 * Existe porque o `<input type="number">` não serve aqui: em vários navegadores ele recusa a
 * vírgula (o campo fica vazio e o valor some), e no teclado do celular em português a vírgula é a
 * tecla que aparece. Os campos de valor passam a ser texto, e a leitura acontece aqui.
 *
 * Nada aqui lê o banco nem a tela — `scripts/verificar-custos.ts` confere as leituras.
 */

export interface OpcoesDaLeitura {
  /**
   * Campo de dinheiro: "3.250" sem vírgula é lido como três mil duzentos e cinquenta (o ponto de
   * milhar que todo mundo escreve), e não como três vírgula vinte e cinco. Fora do dinheiro — a
   * quantidade, "2.5" ml — o ponto sozinho continua sendo a casa decimal.
   */
  dinheiro?: boolean;
}

/**
 * Lê o número de um campo. Com vírgula, ela é a casa decimal e os pontos são de milhar
 * ("3.250,00" → 3250). Sem vírgula, o ponto é a casa decimal ("1.5" → 1,5) — salvo vários pontos
 * ("1.234.567"), ou o milhar de um campo de dinheiro ("3.250"). "R$" e espaços são ignorados.
 * Texto que não é número vira 0.
 */
export const lerNumeroBR = (texto: unknown, opcoes: OpcoesDaLeitura = {}): number => {
  if (typeof texto === 'number') return Number.isFinite(texto) ? texto : 0;
  let s = String(texto ?? '')
    .trim()
    .replace(/R\$/gi, '')
    .replace(/[\s\u00a0]/g, '');
  if (!s) return 0;

  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else {
    const pontos = (s.match(/\./g) || []).length;
    if (pontos > 1) s = s.replace(/\./g, '');
    // "3.250" no dinheiro é milhar; "0.250" e "1.25" continuam decimais
    else if (pontos === 1 && opcoes.dinheiro && /^-?[1-9]\d{0,2}\.\d{3}$/.test(s)) s = s.replace('.', '');
  }

  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

/**
 * O número de volta para o campo: "54,1667", "3.250,00", "2,5". Dinheiro sai com o ponto de milhar
 * e ao menos duas casas; o resto, sem milhar e sem zeros sobrando. Zero (ou nada) vira campo vazio.
 */
export const mostrarNumeroBR = (
  valor: number | undefined | null,
  casas = 2,
  opcoes: OpcoesDaLeitura = {}
): string => {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor === 0) return '';
  return new Intl.NumberFormat('pt-BR', {
    useGrouping: !!opcoes.dinheiro,
    minimumFractionDigits: opcoes.dinheiro ? Math.min(2, casas) : 0,
    maximumFractionDigits: casas,
  }).format(valor);
};
