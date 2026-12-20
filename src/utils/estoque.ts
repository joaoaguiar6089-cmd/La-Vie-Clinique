import {
  CaixaDoProduto,
  ConsumoPadrao,
  CustoDoOrcamento,
  MateriaisDoAtendimento,
  MaterialUsado,
  Procedure,
  ProdutoDeEstoque,
  Quote,
  QuoteItem,
} from '../types';
import { itemQuantidade, itemSessoes } from './quoteCalc';
import { procedimentoDoAtendimento } from './evaluations';
import { lerNumeroBR } from './numeroDigitado';

/**
 * As contas do estoque: custo de uma linha, totais, e o consumo padrão de um procedimento
 * transformado nas linhas que o atendimento e o orçamento abrem preenchidas.
 *
 * Nada aqui lê o banco — é o que permite `scripts/verificar-custos.ts` conferir as contas sem
 * Firebase.
 */

/** As unidades que o cadastro oferece. A lista é sugestão: digitar outra continua valendo. */
export const UNIDADES_SUGERIDAS = [
  'un',
  'ml',
  'U',
  'seringa',
  'ampola',
  'frasco',
  'fio',
  'g',
  'par',
  'cm',
];

/**
 * Uma linha em edição. `cadastrarNoEstoque` é a marca da linha avulsa que deve virar produto ao
 * salvar — vive só na tela e sai em `linhasParaGravar`, nunca chega ao banco.
 */
export type LinhaDeMaterial = MaterialUsado & { cadastrarNoEstoque?: boolean };

/** Tira as marcas de edição e as linhas vazias (sem nome ou sem quantidade). */
export const linhasParaGravar = (linhas: LinhaDeMaterial[]): MaterialUsado[] =>
  (linhas || [])
    .filter((l) => (l.produtoId || l.nome.trim()) && numeroValido(l.quantidade) > 0)
    .map(({ cadastrarNoEstoque: _marca, ...linha }) => ({
      ...linha,
      nome: linha.nome.trim(),
      unidade: (linha.unidade || 'un').trim(),
      quantidade: numeroValido(linha.quantidade),
      custoUnitario: numeroValido(linha.custoUnitario),
      valorCliente: numeroValido(linha.valorCliente),
    }));

/** Centavos: evita que 0,1 + 0,2 apareça como R$ 0,30000000000000004 numa soma de linhas. */
export const arredondar = (valor: number): number =>
  Math.round(((Number.isFinite(valor) ? valor : 0) + Number.EPSILON) * 100) / 100;

/**
 * Número vindo de campo ou de documento antigo: qualquer coisa inválida (ou negativa) vira zero.
 * Texto é lido do jeito brasileiro — "3.250,00", "54,17" — por `lerNumeroBR`.
 */
export const numeroValido = (valor: unknown): number => {
  const n = typeof valor === 'number' ? valor : lerNumeroBR(valor);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * A calculadora inversa da linha: o total digitado ("60 ml por R$ 3.250") vira o preço de uma
 * unidade. Sem arredondar — a linha é que arredonda para centavos (`valorClienteDaLinha`), e
 * 60 × (3250 ÷ 60) volta a dar exatamente R$ 3.250,00. Arredondado em quatro casas, 7 × 464,2857
 * daria R$ 3.249,9999 e a soma podia escorregar um centavo. Sem quantidade, não há o que dividir.
 */
export const unitarioPeloTotal = (total: unknown, quantidade: unknown): number => {
  const q = numeroValido(quantidade);
  return q > 0 ? numeroValido(total) / q : 0;
};

export const custoDaLinha = (m: Pick<MaterialUsado, 'quantidade' | 'custoUnitario'>): number =>
  arredondar(numeroValido(m.quantidade) * numeroValido(m.custoUnitario));

export const valorClienteDaLinha = (m: Pick<MaterialUsado, 'quantidade' | 'valorCliente'>): number =>
  arredondar(numeroValido(m.quantidade) * numeroValido(m.valorCliente));

export interface TotaisDeMateriais {
  /** Quanto os materiais custaram para a clínica. */
  custo: number;
  /** Quanto eles valem para a cliente, pelo valor repassado. */
  valorCliente: number;
}

export const totaisDosMateriais = (itens: MaterialUsado[]): TotaisDeMateriais => ({
  custo: arredondar((itens || []).reduce((soma, m) => soma + custoDaLinha(m), 0)),
  valorCliente: arredondar((itens || []).reduce((soma, m) => soma + valorClienteDaLinha(m), 0)),
});

/** Uma linha nova a partir do produto do estoque, com o preço de hoje congelado. */
export const linhaDoProduto = (produto: ProdutoDeEstoque, quantidade: number): MaterialUsado => ({
  produtoId: produto.id,
  nome: produto.nome,
  unidade: produto.unidade,
  quantidade,
  custoUnitario: numeroValido(produto.custoUnitario),
  valorCliente: numeroValido(produto.valorCliente),
});

/** Linha em branco para um material fora do estoque. */
export const linhaAvulsa = (): MaterialUsado => ({
  nome: '',
  unidade: 'un',
  quantidade: 1,
  custoUnitario: 0,
  valorCliente: 0,
});

/** O consumo padrão de um procedimento do catálogo, se configurado. */
export const consumoPadraoDe = (
  procedureId: string | undefined,
  consumos: ConsumoPadrao[]
): ConsumoPadrao | undefined =>
  procedureId ? (consumos || []).find((c) => c.procedureId === procedureId) : undefined;

/**
 * O que um atendimento (ou um item de orçamento) abre preenchido: o consumo padrão do
 * procedimento, em linhas com o preço atual de cada produto.
 *
 * O procedimento é achado pela mesma escada da ficha de avaliação — id do catálogo, e na falta
 * dele o nome normalizado —, então um atendimento de procedimento digitado à mão que bate com um
 * do catálogo também abre preenchido. Sem procedimento ou sem consumo configurado, a lista vem
 * vazia e a profissional adiciona à mão.
 *
 * `multiplicador` é o número de sessões no orçamento: um pacote de 10 sessões consome dez vezes.
 * Produto excluído do estoque some da sugestão — não há preço de onde tirar a linha.
 */
export const materiaisSugeridos = (
  alvo: { procedureId?: string; procedimentoNome: string },
  consumos: ConsumoPadrao[],
  produtos: ProdutoDeEstoque[],
  catalogo: Procedure[],
  multiplicador = 1
): MaterialUsado[] => {
  const procedimento = procedimentoDoAtendimento(alvo, catalogo);
  const consumo = consumoPadraoDe(procedimento?.id || alvo.procedureId, consumos);
  if (!consumo) return [];

  const vezes = Math.max(1, Math.floor(numeroValido(multiplicador)) || 1);
  return consumo.itens
    .map((item) => {
      const produto = (produtos || []).find((p) => p.id === item.produtoId);
      if (!produto) return null;
      return linhaDoProduto(produto, arredondar(numeroValido(item.quantidade) * vezes));
    })
    .filter((m): m is MaterialUsado => !!m);
};

/**
 * O consumo padrão de todos os procedimentos da visita, somado: botox e preenchimento no mesmo
 * horário gastam os materiais dos dois. Produto que aparece em mais de um procedimento vira uma
 * linha só, com as quantidades somadas — duas linhas da mesma seringa confundiriam a conferência.
 */
export const materiaisSugeridosDaVisita = (
  alvo: {
    procedureId?: string;
    procedimentoNome: string;
    procedimentosAdicionais?: { procedureId?: string; procedimentoNome: string }[];
  },
  consumos: ConsumoPadrao[],
  produtos: ProdutoDeEstoque[],
  catalogo: Procedure[]
): MaterialUsado[] => {
  const linhas: MaterialUsado[] = [];
  [alvo, ...(alvo.procedimentosAdicionais || [])].forEach((procedimento) => {
    materiaisSugeridos(procedimento, consumos, produtos, catalogo).forEach((m) => {
      const mesma = m.produtoId ? linhas.find((l) => l.produtoId === m.produtoId) : undefined;
      if (mesma) mesma.quantidade = arredondar(mesma.quantidade + m.quantidade);
      else linhas.push({ ...m });
    });
  });
  return linhas;
};

/** O produto aparece em algum consumo padrão? — o que decide entre excluir e arquivar. */
export const produtoEmUso = (produtoId: string, consumos: ConsumoPadrao[]): boolean =>
  (consumos || []).some((c) => c.itens.some((i) => i.produtoId === produtoId));

/** Quanto sobra por unidade entre o valor repassado e o comprado. `null` sem valor repassado. */
export const margemUnitaria = (
  produto: Pick<ProdutoDeEstoque, 'custoUnitario' | 'valorCliente'>
): { valor: number; percentual: number } | null => {
  const custo = numeroValido(produto.custoUnitario);
  const cliente = numeroValido(produto.valorCliente);
  if (cliente <= 0) return null;
  const valor = arredondar(cliente - custo);
  return { valor, percentual: Math.round((valor / cliente) * 100) };
};

/**
 * Preço da unidade de uso a partir do preço da embalagem: o frasco de 100 U por R$ 1.200 dá
 * R$ 12,00 por U. Quatro casas, porque unidade barata (a luva, o ml de gel) perde a conta com
 * duas.
 */
export const precoPorUnidade = (precoDaEmbalagem: number, unidadesNaEmbalagem: number): number => {
  const preco = numeroValido(precoDaEmbalagem);
  const unidades = numeroValido(unidadesNaEmbalagem);
  if (!preco || !unidades) return 0;
  return Math.round((preco / unidades) * 10000) / 10000;
};

/**
 * Os valores por unidade de um produto comprado em caixa: a caixa de 5 frascos por R$ 500 dá
 * R$ 100 por frasco, e o repasse da caixa se divide do mesmo jeito. Sem unidades na caixa não há
 * por onde dividir, e os dois saem zero.
 */
export const valoresPorUnidadeDaCaixa = (
  caixa: CaixaDoProduto
): Pick<ProdutoDeEstoque, 'custoUnitario' | 'valorCliente'> => ({
  custoUnitario: precoPorUnidade(caixa.custo, caixa.unidades),
  valorCliente: precoPorUnidade(caixa.valorCliente, caixa.unidades),
});

/**
 * A caixa como veio do banco, ou `undefined`. Caixa sem unidades é caixa nenhuma: não há como
 * dividir, e mostrá-la marcada levaria a gravar zero por unidade.
 */
export const caixaLida = (valor: unknown): CaixaDoProduto | undefined => {
  if (!valor || typeof valor !== 'object') return undefined;
  const bruta = valor as Record<string, unknown>;
  const unidades = numeroValido(bruta.unidades);
  if (!unidades) return undefined;
  return {
    unidades,
    custo: numeroValido(bruta.custo),
    valorCliente: numeroValido(bruta.valorCliente),
  };
};

/**
 * Preço de uma unidade de uso, com até quatro casas: R$ 0,0035 o ml de gel não pode aparecer
 * como R$ 0,00. Totais continuam com duas casas (`formatBRL`).
 */
export const formatarPrecoUnitario = (valor: number): string =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
    // Margem pode ser negativa (repasse abaixo do custo) — por isso não passa por `numeroValido`.
  }).format(Number.isFinite(valor) ? valor : 0);

// ==========================================
// MATERIAIS DO ATENDIMENTO
// ==========================================

/**
 * O documento dos materiais de um atendimento, com os totais das linhas. É o mesmo documento
 * venha de onde vier — do acompanhamento ou do detalhe no Financeiro. `anterior` guarda a data do
 * primeiro registro: corrigir depois não muda quando os materiais foram lançados.
 */
export const montarMateriaisDoAtendimento = (
  alvo: Pick<
    MateriaisDoAtendimento,
    'atendimentoId' | 'pacienteId' | 'pacienteNome' | 'procedureId' | 'procedimentoNome' | 'data'
  >,
  itens: MaterialUsado[],
  anterior: Pick<MateriaisDoAtendimento, 'createdAt'> | null,
  agora: string
): MateriaisDoAtendimento => {
  const soma = totaisDosMateriais(itens);
  return {
    id: alvo.atendimentoId,
    atendimentoId: alvo.atendimentoId,
    pacienteId: alvo.pacienteId,
    pacienteNome: alvo.pacienteNome,
    procedureId: alvo.procedureId,
    procedimentoNome: alvo.procedimentoNome,
    data: alvo.data,
    itens,
    custoTotal: soma.custo,
    valorClienteTotal: soma.valorCliente,
    createdAt: anterior?.createdAt || agora,
  };
};

/**
 * Quantas linhas estão sem valor comprado. É o material digitado à mão no acompanhamento — que
 * não mostra preço — esperando alguém completar o valor no Financeiro.
 */
export const linhasSemValor = (itens: MaterialUsado[]): number =>
  (itens || []).filter((m) => numeroValido(m.custoUnitario) === 0).length;

/** O que o "Uso de material?" do acompanhamento pede ao salvar. */
export type PlanoDosMateriais =
  | { acao: 'gravar'; itens: MaterialUsado[] }
  | { acao: 'apagar' }
  | { acao: 'manter' };

/**
 * Marcado com alguma linha válida, grava; desmarcado — ou marcado sem linha nenhuma — apaga o
 * registro que existia, e sem registro não há o que fazer.
 *
 * Nada muda enquanto os materiais não foram lidos (`pronto` falso): gravar ou apagar a partir de
 * uma lista que não veio do banco passaria por cima do que está registrado.
 */
export const planoDosMateriais = (estado: {
  usou: boolean;
  linhas: LinhaDeMaterial[];
  /** Havia materiais gravados quando o formulário abriu. */
  existia: boolean;
  /** O registro foi lido — ou se sabia que não havia o que ler. */
  pronto: boolean;
}): PlanoDosMateriais => {
  if (!estado.pronto) return { acao: 'manter' };
  const itens = estado.usou ? linhasParaGravar(estado.linhas) : [];
  if (itens.length > 0) return { acao: 'gravar', itens };
  return estado.existia ? { acao: 'apagar' } : { acao: 'manter' };
};

/** Os produtos que se oferecem para escolha, em ordem alfabética. */
export const produtosAtivos = (produtos: ProdutoDeEstoque[]): ProdutoDeEstoque[] =>
  (produtos || [])
    .filter((p) => !p.arquivado)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

/**
 * "2,5 ml", "20 U", "1 seringa" — quantidade e unidade para a tela. Unidade que já começa com
 * número (a seringa inteira, "10 ml") ganha um "×": "1 10 ml" se lê cento e dez.
 */
export const quantidadeComUnidade = (quantidade: number, unidade: string): string => {
  const numero = String(arredondar(numeroValido(quantidade))).replace('.', ',');
  const nome = (unidade || '').trim();
  if (!nome) return numero;
  return /^\d/.test(nome) ? `${numero} × ${nome}` : `${numero} ${nome}`;
};

/**
 * A unidade no plural, para o documento da cliente: "frasco" → "frascos", "par" → "pares". Só as
 * palavras — símbolo ("U", "ml", "un", "g") e o que já tem número ou espaço ficam como estão.
 */
const unidadeNoPlural = (unidade: string): string => {
  if (!/^[a-zà-ú]{3,}$/.test(unidade) || unidade.endsWith('s')) return unidade;
  if (/[rz]$/.test(unidade)) return `${unidade}es`;
  if (unidade.endsWith('m')) return `${unidade.slice(0, -1)}ns`;
  return `${unidade}s`;
};

/** "2 frascos", "50 U", "1 seringa" — a quantidade do produto vendido, no orçamento e no recibo. */
export const quantidadeDoProduto = (quantidade: number, unidade: string): string => {
  const nome = (unidade || '').trim();
  return quantidadeComUnidade(quantidade, arredondar(numeroValido(quantidade)) > 1 ? unidadeNoPlural(nome) : nome);
};

/**
 * "(5 por embalagem)" — o lembrete, embaixo da quantidade do produto vendido, de quantas unidades
 * vêm na caixa cadastrada no estoque. `null` para o produto comprado por unidade (ou excluído).
 */
export const rotuloDaEmbalagem = (produto?: Pick<ProdutoDeEstoque, 'caixa'> | null): string | null => {
  const unidades = numeroValido(produto?.caixa?.unidades);
  return unidades > 0 ? `(${quantidadeComUnidade(unidades, '')} por embalagem)` : null;
};

// ==========================================
// CUSTO ESTIMADO DO ORÇAMENTO
// ==========================================

/**
 * O custo que um item de orçamento abre preenchido: o consumo padrão do procedimento vezes o
 * número de sessões do item — um pacote de 10 sessões de laser gasta dez vezes o gel de uma.
 *
 * O item digitado à mão, fora do catálogo, ainda pode achar o procedimento pelo nome.
 *
 * O item de produto não tem consumo padrão: o material dele é o próprio produto, na quantidade
 * vendida — é o que faz o custo e a margem do orçamento contarem o que a clínica pagou por ele.
 */
export const materiaisDoItem = (
  item: Pick<QuoteItem, 'procedureId' | 'titulo' | 'maisDeUmaSessao' | 'sessoes' | 'produtoId' | 'quantidade'>,
  consumos: ConsumoPadrao[],
  produtos: ProdutoDeEstoque[],
  catalogo: Procedure[]
): MaterialUsado[] => {
  if (item.produtoId) {
    const produto = (produtos || []).find((p) => p.id === item.produtoId);
    return produto ? [linhaDoProduto(produto, itemQuantidade(item))] : [];
  }
  return materiaisSugeridos(
    { procedureId: item.procedureId, procedimentoNome: item.titulo },
    consumos,
    produtos,
    catalogo,
    itemSessoes(item as QuoteItem)
  );
};

/**
 * Os nomes dos produtos de uma lista de consumo — sem repetir e sem linha em branco. É tudo o que
 * o documento da cliente recebe do consumo: quantidade e valor ficam em `quote_costs`.
 */
export const nomesDosProdutos = (linhas: MaterialUsado[]): string[] => {
  const vistos = new Set<string>();
  const nomes: string[] = [];
  linhasParaGravar(linhas).forEach((l) => {
    const chave = l.nome.toLocaleLowerCase('pt-BR');
    if (!l.nome || vistos.has(chave)) return;
    vistos.add(chave);
    nomes.push(l.nome);
  });
  return nomes;
};

/**
 * O item de orçamento "calculado por consumo de produto" depois de o consumo mudar: o valor de
 * tabela é a soma do valor repassado à cliente de cada linha, e o documento leva só os nomes.
 *
 * Só esses dois campos saem daqui. A linha com quantidade e preço nunca entra no item: ele é lido
 * sem login pelo link, e a cliente pode mostrar o orçamento à concorrência.
 */
export const aplicarConsumoNoItem = (item: QuoteItem, linhas: MaterialUsado[]): QuoteItem => {
  const validas = linhasParaGravar(linhas);
  const nomes = nomesDosProdutos(validas);
  return {
    ...item,
    calculadoPorConsumo: true,
    valorTabela: totaisDosMateriais(validas).valorCliente,
    produtosDoConsumo: nomes.length > 0 ? nomes : undefined,
  };
};

/**
 * O item volta a ter preço de tabela: o do catálogo, quando o procedimento ainda existe — senão
 * fica o valor que estava, para não zerar um item digitado à mão.
 */
export const tirarConsumoDoItem = (item: QuoteItem, catalogo: Procedure[]): QuoteItem => {
  const procedimento = item.procedureId
    ? (catalogo || []).find((p) => p.id === item.procedureId)
    : undefined;
  const doCatalogo = procedimento
    ? procedimento.promotionalPrice && procedimento.promotionalPrice > 0
      ? procedimento.promotionalPrice
      : procedimento.price
    : undefined;
  return {
    ...item,
    calculadoPorConsumo: undefined,
    produtosDoConsumo: undefined,
    valorTabela: typeof doCatalogo === 'number' ? doCatalogo : item.valorTabela,
  };
};

/** O que o formulário do orçamento entrega para gravar o custo: os itens, na ordem, e as linhas. */
export interface CustoEmEdicao {
  itens: Pick<QuoteItem, 'id'>[];
  linhas: Record<string, LinhaDeMaterial[]>;
}

/**
 * O documento de custo de um orçamento que acabou de ser salvo.
 *
 * Liga as linhas aos itens **pela posição**, e não pelo id: substituir e duplicar geram ids novos
 * para os itens (`clonarItens`), e a ordem é a única coisa que se mantém entre o formulário e o
 * orçamento gravado.
 */
export const montarCustoDoOrcamento = (salvo: Pick<Quote, 'id' | 'itens'>, custo: CustoEmEdicao): CustoDoOrcamento => {
  const itens = (salvo.itens || []).map((item, i) => {
    const doFormulario = custo.itens[i];
    return {
      quoteItemId: item.id,
      materiais: linhasParaGravar((doFormulario && custo.linhas[doFormulario.id]) || []),
    };
  });
  const todas = itens.flatMap((i) => i.materiais);
  const totais = totaisDosMateriais(todas);
  return {
    id: salvo.id,
    quoteId: salvo.id,
    itens: itens.filter((i) => i.materiais.length > 0),
    custoTotal: totais.custo,
    valorClienteTotal: totais.valorCliente,
  };
};
