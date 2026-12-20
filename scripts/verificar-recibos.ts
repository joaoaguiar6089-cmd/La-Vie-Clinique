/**
 * Confere o que a nota de recibo herda do orçamento — os itens com o valor de cada um e o desconto
 * de cada forma de pagamento —, a coluna Qtd. dos produtos e a leitura do desconto gravado.
 *
 * Existe porque a conta tem de fechar no centavo: os itens do recibo menos o desconto precisam
 * dar o valor da forma que a cliente escolheu, senão o formulário abre avisando de uma diferença
 * que ninguém criou.
 *
 *   npx tsx scripts/verificar-recibos.ts
 */
import { Quote, QuoteItem, Recibo } from '../src/types';
import { calcularOrcamento, descricaoDaFormaDePagamento } from '../src/utils/quoteCalc';
import { ajustarItemDoProduto, montarItemDoProduto } from '../src/utils/quoteFactory';
import {
  comprovantesDoRecibo,
  itensDoOrcamento,
  linhasDoPagamento,
  normalizarRecibo,
  pagamentosSugeridos,
  pagoEmVariasFormas,
  partesDoPagamento,
  quantidadeLegivel,
  rotuloCurtoDoPagamento,
  subtotalDoRecibo,
} from '../src/utils/recibos';

let falhas = 0;
const ok = (nome: string, condicao: boolean, extra = '') => {
  console.log(`${condicao ? '  ok  ' : ' FALHA'}  ${nome}${extra ? `  — ${extra}` : ''}`);
  if (!condicao) falhas++;
};

const procedimento = (id: string, titulo: string, valor: number, extra: Partial<QuoteItem> = {}): QuoteItem => ({
  id,
  procedureId: id,
  categoria: 'Injetáveis',
  titulo,
  valorTabela: valor,
  temDesconto: false,
  maisDeUmaSessao: false,
  sessoes: 1,
  detalhes: [],
  ...extra,
});

const protetor = ajustarItemDoProduto(
  montarItemDoProduto({ id: 'protetor', nome: 'Protetor solar', unidade: 'un', valorCliente: 89.9 }),
  { quantidade: 2 }
);

const orcamento = {
  id: 'q1',
  numero: '2026-0010',
  status: 'pago',
  itens: [
    procedimento('botox', 'Botox', 1500, { temDesconto: true, valorComDesconto: 1200 }),
    procedimento('laser', 'Laser — 10 sessões', 1333.33, { maisDeUmaSessao: true, sessoes: 10 }),
    protetor,
  ],
  temDescontoCombinado: true,
  descontoCombinadoPercentual: 7,
  pagamento: {
    opcoes: [
      { id: 'cartao', forma: 'cartao', parcelas: 3, temDesconto: false },
      { id: 'pix', forma: 'pix', temDesconto: true, descontoPercentual: 10 },
      { id: 'dinheiro', forma: 'dinheiro', temDesconto: true, descontoPercentual: 3.5 },
    ],
  },
} as unknown as Quote;

console.log('== itens herdados do orçamento');
const itens = itensDoOrcamento(orcamento);
ok('um item por item do orçamento', itens.length === 3);
ok('o item com desconto vem com o valor já descontado', itens[0].valor === 1200, String(itens[0].valor));
ok('as sessões do procedimento vêm junto', itens[1].sessoes === 10 && !itens[1].produtoId);
ok(
  'o produto vem com quantidade, unidade e o total da linha',
  itens[2].produtoId === 'protetor' && itens[2].quantidade === 2 && itens[2].unidade === 'un' && itens[2].valor === 179.8,
  JSON.stringify(itens[2])
);

console.log('== desconto de cada forma de pagamento');
const totais = calcularOrcamento(orcamento);
const sugestoes = pagamentosSugeridos(orcamento);
const subtotal = subtotalDoRecibo(itens);
ok('o subtotal dos itens é o subtotal do orçamento', subtotal === totais.subtotal, `${subtotal} / ${totais.subtotal}`);
sugestoes.forEach((s) => {
  ok(
    `${s.rotulo}: itens − desconto = valor da forma`,
    subtotal !== null && Math.abs(subtotal - s.desconto - s.valor) < 0.001,
    `${subtotal} − ${s.desconto} = ${s.valor}`
  );
});
ok('a forma sem desconto próprio abate só o plano combinado', sugestoes[0].desconto === totais.descontoCombinadoValor);
ok('o Pix com 10% abate mais que o cartão', sugestoes[1].desconto > sugestoes[0].desconto);
{
  const semDesconto = pagamentosSugeridos({
    ...orcamento,
    temDescontoCombinado: false,
    pagamento: { opcoes: [{ id: 'pix', forma: 'pix', temDesconto: false }] },
  } as Quote);
  ok('orçamento sem desconto nenhum dá desconto zero', semDesconto[0].desconto === 0);
}

console.log('== subtotal e quantidade');
ok('subtotal sem itens é nulo', subtotalDoRecibo([]) === null);
ok('item sem valor deixa o subtotal nulo', subtotalDoRecibo([{ valor: 100 }, {}]) === null);
ok('subtotal fecha em centavos', subtotalDoRecibo([{ valor: 0.1 }, { valor: 0.2 }]) === 0.3);
ok('produto na coluna Qtd., no plural', quantidadeLegivel({ id: 'a', titulo: 'x', produtoId: 'p', unidade: 'frasco', quantidade: 2 }) === '2 frascos');
ok('uma unidade fica no singular', quantidadeLegivel({ id: 'a', titulo: 'x', produtoId: 'p', unidade: 'seringa', quantidade: 1 }) === '1 seringa');
ok('símbolo não vai para o plural', quantidadeLegivel({ id: 'a', titulo: 'x', produtoId: 'p', unidade: 'U', quantidade: 50 }) === '50 U');
ok('"un" não vira "uns"', quantidadeLegivel({ id: 'a', titulo: 'x', produtoId: 'p', unidade: 'un', quantidade: 3 }) === '3 un');
ok('par → pares', quantidadeLegivel({ id: 'a', titulo: 'x', produtoId: 'p', unidade: 'par', quantidade: 2 }) === '2 pares');
ok('produto de unidade fracionada', quantidadeLegivel({ id: 'a', titulo: 'x', produtoId: 'p', unidade: 'ml', quantidade: 2.5 }) === '2,5 ml');
ok('procedimento continua em sessões', quantidadeLegivel({ id: 'a', titulo: 'x', sessoes: 5 }) === '5 sessões');
ok('procedimento sem sessões é uma', quantidadeLegivel({ id: 'a', titulo: 'x' }) === '1 sessão');

console.log('== leitura do recibo gravado');
const base = { id: 'r1', numero: '2026-0001', valor: 1000, pacienteNome: 'Ana' } as Partial<Recibo> & { id: string };
ok('desconto gravado é lido', normalizarRecibo({ ...base, desconto: 150 }).desconto === 150);
ok('desconto zero some', normalizarRecibo({ ...base, desconto: 0 }).desconto === undefined);
ok('desconto torto some', normalizarRecibo({ ...base, desconto: 'x' as unknown as number }).desconto === undefined);
ok('recibo antigo, sem desconto, continua sem', normalizarRecibo(base).desconto === undefined);
{
  const lido = normalizarRecibo({
    ...base,
    itens: [{ id: 'i', titulo: 'Protetor', produtoId: 'p', unidade: 'un', quantidade: '3' as unknown as number, valor: 270 }],
  });
  ok(
    'a linha de produto é lida com quantidade numérica e unidade',
    lido.itens?.[0].quantidade === 3 && lido.itens?.[0].unidade === 'un' && lido.itens?.[0].produtoId === 'p'
  );
}

console.log('== produto pelo total da linha');
{
  const acido = ajustarItemDoProduto(
    montarItemDoProduto({ id: 'ah', nome: 'Ácido hialurônico', unidade: 'ml', valorCliente: 50 }),
    { quantidade: 60, total: 3250 }
  );
  ok('60 ml por R$ 3.250 dá R$ 3.250,00 na linha', acido.valorTabela === 3250, String(acido.valorTabela));
  const maisMl = ajustarItemDoProduto(acido, { quantidade: 66 });
  ok('mudar a quantidade mantém o preço por ml', maisMl.valorTabela === 3575, String(maisMl.valorTabela));
}

console.log('== cartão com entrada no orçamento');
{
  const comEntrada = {
    ...orcamento,
    itens: [procedimento('glutea', 'Harmonização glútea', 3250)],
    temDescontoCombinado: false,
    pagamento: {
      opcoes: [
        { id: 'cartao', forma: 'cartao', parcelas: 5, temDesconto: false, entrada: 1000, formaDaEntrada: 'pix' },
        { id: 'pix', forma: 'pix', temDesconto: true, descontoPercentual: 10 },
        { id: 'cartao2', forma: 'cartao', parcelas: 2, temDesconto: true, descontoPercentual: 10, entrada: 925 },
        { id: 'tudo', forma: 'cartao', parcelas: 3, temDesconto: false, entrada: 9999 },
        { id: 'pixComEntrada', forma: 'pix', temDesconto: false, entrada: 500 },
      ],
    },
  } as unknown as Quote;
  const [cartao, , cartao2, tudo, pixComEntrada] = calcularOrcamento(comEntrada).opcoesPagamento;
  ok('restante = total − entrada', cartao.entrada === 1000 && cartao.restante === 2250);
  ok('a parcela sai do restante', cartao.parcela === 450, String(cartao.parcela));
  ok('o total da forma continua sendo o valor inteiro', cartao.valorFinal === 3250);
  ok(
    'o desconto da forma vale sobre o total, antes da entrada',
    cartao2.valorFinal === 2925 && cartao2.restante === 2000 && cartao2.parcela === 1000,
    JSON.stringify(cartao2)
  );
  ok('a entrada nunca passa do valor da forma', tudo.entrada === 3250 && tudo.restante === 0);
  ok('entrada só vale no cartão', pixComEntrada.entrada === 0 && pixComEntrada.restante === 3250);
  const texto = descricaoDaFormaDePagamento(cartao, comEntrada.pagamento!.opcoes[0]);
  ok(
    'o valor sai num texto só: "R$ 1.000,00 + 5 × R$ 450,00"',
    texto.valor.replace(/\s/g, ' ') === 'R$ 1.000,00 + 5 × R$ 450,00',
    JSON.stringify(texto.valor)
  );
  ok('a nota diz a forma da entrada', texto.notas.some((n) => n.includes('no Pix')), JSON.stringify(texto.notas));

  const sugestoes = pagamentosSugeridos(comEntrada);
  ok(
    'a sugestão do cartão com entrada leva a entrada e o restante no crédito',
    sugestoes[0].entrada?.valor === 1000 &&
      sugestoes[0].entrada?.forma === 'pix' &&
      sugestoes[0].forma === 'credito' &&
      sugestoes[0].parcelas === 5 &&
      sugestoes[0].valor === 3250,
    JSON.stringify(sugestoes[0])
  );
  ok('forma sem entrada não leva entrada', sugestoes[1].entrada === undefined);
}

console.log('== recibo pago em mais de uma forma');
{
  const antigo = normalizarRecibo({
    ...base,
    forma: 'credito',
    parcelas: 3,
    comprovante: { url: 'https://x/c.jpg', nome: 'c.jpg', tipo: 'image/jpeg', enviadoEm: '2026-01-01' },
  });
  const partes = partesDoPagamento(antigo);
  ok(
    'recibo antigo vira uma parte só, com forma, valor e parcelas',
    partes.length === 1 && partes[0].forma === 'credito' && partes[0].valor === 1000 && partes[0].parcelas === 3
  );
  ok('recibo antigo não conta como várias formas', !pagoEmVariasFormas(antigo));
  ok('o comprovante antigo vira uma lista de um', comprovantesDoRecibo(antigo).length === 1);
  ok('recibo sem comprovante dá lista vazia', comprovantesDoRecibo(normalizarRecibo(base)).length === 0);

  const novo = normalizarRecibo({
    ...base,
    valor: 3250,
    forma: 'pix',
    pagamentos: [
      { id: 'a', forma: 'pix', valor: 1000, entrada: true },
      { id: 'b', forma: 'credito', valor: 2250, parcelas: 5 },
    ],
    comprovantes: [
      { url: 'https://x/pix.jpg', nome: 'pix.jpg', tipo: 'image/jpeg', enviadoEm: '2026-01-01' },
      { url: 'https://x/cartao.pdf', nome: 'cartao.pdf', tipo: 'application/pdf', enviadoEm: '2026-01-01' },
      { url: '', nome: 'quebrado', tipo: 'image/jpeg', enviadoEm: '2026-01-01' },
    ],
  } as Partial<Recibo> & { id: string });
  ok('as partes gravadas são lidas', partesDoPagamento(novo).length === 2 && pagoEmVariasFormas(novo));
  ok(
    'a soma das partes é o valor do recibo',
    partesDoPagamento(novo).reduce((s, p) => s + p.valor, 0) === novo.valor
  );
  ok('o rótulo curto junta as formas', rotuloCurtoDoPagamento(novo) === 'Pix + Crédito 5×', rotuloCurtoDoPagamento(novo));
  const linhas = linhasDoPagamento(novo);
  ok(
    'o PDF mostra entrada e restante, com a parcela',
    linhas[0].rotulo === 'Entrada · Pix' &&
      linhas[0].valor === 1000 &&
      linhas[1].rotulo.replace(/\s/g, ' ') === 'Restante · Cartão de crédito, 5× de R$ 450,00' &&
      linhas[1].valor === 2250,
    JSON.stringify(linhas)
  );
  ok('os comprovantes vêm na ordem, sem o quebrado', comprovantesDoRecibo(novo).map((c) => c.nome).join(',') === 'pix.jpg,cartao.pdf');
  ok(
    'a lista de comprovantes manda sobre o legado',
    comprovantesDoRecibo({ comprovantes: [], comprovante: { url: 'https://x/a.jpg', nome: 'a', tipo: 'image/jpeg', enviadoEm: '' } })
      .length === 0
  );
}

console.log(falhas === 0 ? '\nTUDO OK' : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
