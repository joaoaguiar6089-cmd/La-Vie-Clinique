import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, Plus, X } from 'lucide-react';
import {
  ClinicProfile,
  FormaDoRecibo,
  Patient,
  Procedure,
  ProdutoDeEstoque,
  PagamentoDoRecibo,
  Quote,
  QuoteComprovante,
  Recibo,
  ReciboDraft,
  ReciboItem,
} from '../../types';
import { formatBRL, formatCpf } from '../../utils/formatters';
import { hojeISO } from '../../utils/attendances';
import {
  MAXIMO_DE_ITENS,
  PARCELAS_MAXIMAS,
  PagamentoSugerido,
  comprovantesDoRecibo,
  isoParaDia,
  itensDoOrcamento,
  itensDoRecibo,
  montarClinicaDoRecibo,
  pagamentosSugeridos,
  parcelasDoRecibo,
  partesDoPagamento,
  subtotalDoRecibo,
} from '../../utils/recibos';
import { sessoesDoProcedimento } from '../../utils/quoteFactory';
import { ehParcelado, progressoDoParcelamento } from '../../utils/quoteCalc';
import {
  apagarComprovante,
  enviarComprovanteDoRecibo,
  problemaNoArquivoDeComprovante,
} from '../../services/comprovantes';
import {
  atualizarRecibo,
  criarRecibo,
  marcarQuoteComoPago,
  savePatient,
  subscribeToProdutosDeEstoque,
} from '../../services/databaseService';
import { posso } from '../../lib/estadoDaClinica';
import { SidePanel } from '../common/SidePanel';
import { ListaSuspensa } from '../common/ListaSuspensa';
import {
  AvisoTinta,
  BotaoPrincipal,
  CampoTinta,
  INPUT_TINTA,
  PilulasDeEscolha,
  RotuloTinta,
  Segmentado,
} from '../common/Tinta';
import { PatientSearchSelect } from '../quotes/PatientSearchSelect';
import { ListaDeComprovantes } from '../quotes/CampoDeComprovante';
import { CampoDecimal } from '../common/CampoDecimal';
import { ProcedureSearchAdd } from '../quotes/ProcedureSearchAdd';
import { ProdutoSearchAdd } from '../quotes/ProdutoSearchAdd';
import { rotuloDaEmbalagem } from '../../utils/estoque';

const FORMAS: { id: FormaDoRecibo; rotulo: string }[] = [
  { id: 'pix', rotulo: 'Pix' },
  { id: 'debito', rotulo: 'Cartão de débito' },
  { id: 'credito', rotulo: 'Cartão de crédito' },
  { id: 'dinheiro', rotulo: 'Dinheiro' },
];

/** "2026-10-15" → o ISO do meio-dia local desse dia — o formato de `Quote.pagoEm`. */
const diaParaISO = (dia: string): string => new Date(`${dia}T12:00:00`).toISOString();

const centavos = (valor: number): number => Math.round((valor + Number.EPSILON) * 100) / 100;

/** Número vindo do banco ou do orçamento: só o positivo vale. */
const positivo = (valor?: number): number => (typeof valor === 'number' && valor > 0 ? valor : 0);

/**
 * "Como ela pagou?": numa forma só (o de sempre), com uma entrada e o restante noutra forma (a
 * entrada no Pix e o restante no cartão), ou em várias formas, cada uma com o seu valor.
 */
type ModoDoPagamento = 'uma' | 'entrada' | 'varias';

const MODOS: { id: ModoDoPagamento; rotulo: string }[] = [
  { id: 'uma', rotulo: 'Uma forma' },
  { id: 'entrada', rotulo: 'Entrada + restante' },
  { id: 'varias', rotulo: 'Várias formas' },
];

/** Uma linha do "Várias formas" no formulário. */
interface ParteEmEdicao {
  id: string;
  forma: FormaDoRecibo;
  valor: number;
  parcelas: number;
}

/** Até quantas formas num recibo — é o que cabe na grade "Como foi pago" da folha. */
const MAXIMO_DE_FORMAS = 4;
/** Até quantos comprovantes num recibo. */
const MAXIMO_DE_COMPROVANTES = 6;

const parteNova = (forma: FormaDoRecibo, valor = 0, parcelas = 1): ParteEmEdicao => ({
  id: crypto.randomUUID(),
  forma,
  valor,
  parcelas: forma === 'credito' ? parcelas : 1,
});

/** O preço de catálogo, como o orçamento usa: o promocional, quando há. */
const precoDoCatalogo = (proc: Procedure): number =>
  proc.promotionalPrice && proc.promotionalPrice > 0 ? proc.promotionalPrice : proc.price;

/** Uma linha da lista no formulário — os números como texto, do jeito que os campos devolvem. */
interface ItemEmEdicao {
  id: string;
  titulo: string;
  sessoes: string;
  /** Total da linha; 0 = sem valor (a tabela mostra "—"). */
  valor: number;
  procedureId?: string;
  /** Linha de produto do estoque: a quantidade e a unidade. */
  produtoId?: string;
  unidade?: string;
  quantidade: number;
  /**
   * O preço de uma unidade, só na tela: é o que permite mudar a quantidade e o valor acompanhar.
   * Nasce do estoque, ou do valor ÷ quantidade da linha que já existia.
   */
  valorUnitario?: number;
}

const paraEdicao = (i: ReciboItem): ItemEmEdicao => {
  const quantidade = i.quantidade && i.quantidade > 0 ? i.quantidade : 1;
  return {
    id: i.id,
    titulo: i.titulo,
    sessoes: String(i.sessoes || 1),
    valor: positivo(i.valor),
    procedureId: i.procedureId,
    produtoId: i.produtoId,
    unidade: i.unidade,
    quantidade,
    valorUnitario: i.produtoId && i.valor ? i.valor / quantidade : undefined,
  };
};

const itemEmBranco = (): ItemEmEdicao => ({
  id: crypto.randomUUID(),
  titulo: '',
  sessoes: '1',
  valor: 0,
  quantidade: 1,
});

/**
 * A forma de uma parte do pagamento: as quatro pílulas e, no crédito, à vista ou parcelado, com o
 * valor da parcela calculado sobre o valor daquela parte.
 */
const EscolhaDaForma: React.FC<{
  id: string;
  rotulo: string;
  forma: FormaDoRecibo;
  parcelas: number;
  /** O valor desta parte — é sobre ele que a parcela é calculada. */
  valor: number;
  onMudar: (forma: FormaDoRecibo, parcelas: number) => void;
  /** A entrada não parcela: no crédito, é à vista. */
  semParcelas?: boolean;
}> = ({ id, rotulo, forma, parcelas, valor, onMudar, semParcelas }) => {
  const parcelado = forma === 'credito' && parcelas > 1 && !semParcelas;
  return (
    <div className="flex flex-col gap-2.5">
      <PilulasDeEscolha
        opcoes={FORMAS}
        valor={forma}
        onMudar={(f) => {
          if (!f) return;
          onMudar(f, f === 'credito' && !semParcelas ? parcelas : 1);
        }}
        rotulo={rotulo}
        compacta
      />
      {forma === 'credito' && !semParcelas && (
        <>
          <Segmentado
            opcoes={[
              { id: 'vista', rotulo: 'À vista' },
              { id: 'parcelado', rotulo: 'Parcelado' },
            ]}
            valor={parcelado ? 'parcelado' : 'vista'}
            onMudar={(v) => onMudar('credito', v === 'parcelado' ? Math.max(2, parcelas) : 1)}
            cheio
            rotulo="À vista ou parcelado"
          />
          {parcelado && (
            <ListaSuspensa
              id={id}
              rotulo={`Parcelas${valor > 0 ? ` · ${parcelas}× de ${formatBRL(valor / parcelas)}` : ''}`}
              valor={String(parcelas)}
              onMudar={(v) => onMudar('credito', Number(v))}
              opcoes={Array.from({ length: PARCELAS_MAXIMAS - 1 }, (_, i) => ({
                valor: String(i + 2),
                rotulo: `${i + 2} vezes`,
              }))}
              buscavel={false}
            />
          )}
        </>
      )}
    </div>
  );
};

export interface ReciboFormPanelProps {
  aberto: boolean;
  onFechar: () => void;
  /** Corrigir um recibo já emitido. */
  recibo?: Recibo | null;
  /** O orçamento pago de onde o recibo nasce — ele herda cliente, valor, forma e procedimentos. */
  orcamento?: Quote | null;
  /** Recibo avulso aberto da página da paciente: ela já vem escolhida. */
  pacienteInicial?: Patient | null;
  pacientes: Patient[];
  /** O catálogo, para o "+ Adicionar procedimento" da lista. */
  procedimentos: Procedure[];
  clinic: ClinicProfile;
  /** O recibo gravado — quem abriu decide o que mostrar em seguida (a prévia, para enviar). */
  onSalvo: (recibo: Recibo) => void;
}


/**
 * O formulário da nota de recibo: cliente (nome e CPF), data, como ela pagou — numa forma, com
 * entrada + restante ou em várias formas —, a lista do que foi pago e os comprovantes.
 *
 * A lista segue a do orçamento: procedimento do catálogo ou fora dele, um por linha, numerados.
 * O nome de cada linha é livre — o mesmo procedimento tem protocolos diferentes de uma cliente
 * para outra ("Harmonização Glútea — Fases 1 e 2", "— Fase 3") —, com as sessões e, se quiser,
 * o valor de cada um.
 *
 * Vindo de um orçamento, quase tudo já chega preenchido: a cliente, os procedimentos, a data do
 * pagamento e a forma principal do orçamento com o valor dela (o cartão com entrada já abre em
 * "Entrada + restante"). Se a cliente pagou por outra das formas que o orçamento aceitava, um
 * toque na pílula troca forma e valor juntos.
 *
 * Os comprovantes sobem **antes** do recibo ser gravado: se o Storage recusar, nada foi emitido e
 * o número não foi gasto.
 */
export const ReciboFormPanel: React.FC<ReciboFormPanelProps> = ({
  aberto,
  onFechar,
  recibo,
  orcamento,
  pacienteInicial,
  pacientes,
  procedimentos,
  clinic,
  onSalvo,
}) => {
  const [pacienteId, setPacienteId] = useState<string | undefined>(undefined);
  const [pacienteNome, setPacienteNome] = useState('');
  const [pacienteContato, setPacienteContato] = useState<string | undefined>(undefined);
  const [cpf, setCpf] = useState('');
  const [data, setData] = useState(hojeISO());
  const [modo, setModo] = useState<ModoDoPagamento>('uma');
  /** O total recebido em "Uma forma" e em "Entrada + restante"; em "Várias formas", o combinado. */
  const [valor, setValor] = useState(0);
  /** A forma em "Uma forma"; em "Entrada + restante", a do restante. */
  const [forma, setForma] = useState<FormaDoRecibo>('pix');
  const [parcelas, setParcelas] = useState(1);
  const [entradaValor, setEntradaValor] = useState(0);
  const [entradaForma, setEntradaForma] = useState<FormaDoRecibo>('pix');
  const [partes, setPartes] = useState<ParteEmEdicao[]>([]);
  const [itens, setItens] = useState<ItemEmEdicao[]>([itemEmBranco()]);
  const [desconto, setDesconto] = useState(0);
  const [produtos, setProdutos] = useState<ProdutoDeEstoque[]>([]);
  /** Os comprovantes que continuam no recibo — os já gravados, até alguém remover. */
  const [anexados, setAnexados] = useState<QuoteComprovante[]>([]);
  /** Os arquivos escolhidos agora; sobem ao salvar. */
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [erros, setErros] = useState<
    Partial<Record<'nome' | 'cpf' | 'data' | 'valor' | 'entrada' | 'partes' | 'itens' | 'desconto', string>>
  >({});
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const editando = !!recibo;
  /** O orçamento do recibo — o que veio para criar, ou o que o recibo em edição já aponta. */
  const quoteId = recibo?.quoteId ?? orcamento?.id;
  const quoteNumero = recibo?.quoteNumero ?? orcamento?.numero;

  /**
   * Recibo novo de um orçamento parcelado sem cartão: qual pagamento é este, quanto já entrou e
   * quanto falta. O valor nasce com o do próximo pagamento (a entrada, depois a parcela).
   */
  const progresso = useMemo(
    () => (orcamento && !editando && ehParcelado(orcamento) ? progressoDoParcelamento(orcamento) : null),
    [orcamento, editando]
  );

  // No parcelado, as formas do orçamento não servem de atalho: cada uma preencheria o total.
  const sugestoes = useMemo(
    () => (orcamento && !editando && !progresso ? pagamentosSugeridos(orcamento) : []),
    [orcamento, editando, progresso]
  );

  // Os produtos do estoque, para o "+ Adicionar produto" — só enquanto o formulário está aberto.
  useEffect(() => {
    if (!aberto) return;
    return subscribeToProdutosDeEstoque(setProdutos);
  }, [aberto]);

  // Cada abertura começa do que foi pedido — nunca do que sobrou da anterior.
  useEffect(() => {
    if (!aberto) return;
    setErros({});
    setErro(null);
    setSalvando(false);
    setArquivos([]);
    setPartes([]);
    setEntradaValor(0);
    setEntradaForma('pix');

    if (recibo) {
      setPacienteId(recibo.pacienteId);
      setPacienteNome(recibo.pacienteNome);
      setPacienteContato(recibo.pacienteContato);
      setCpf(formatCpf(recibo.pacienteCpf || ''));
      setData(recibo.dataPagamento || hojeISO());
      setValor(positivo(recibo.valor));
      // O modo sai das partes gravadas: uma, entrada + restante, ou várias
      const gravadas = partesDoPagamento(recibo);
      if (gravadas.length === 1) {
        setModo('uma');
        setForma(recibo.forma);
        setParcelas(parcelasDoRecibo(recibo));
      } else if (gravadas.length === 2 && gravadas[0].entrada) {
        setModo('entrada');
        setEntradaValor(gravadas[0].valor);
        setEntradaForma(gravadas[0].forma);
        setForma(gravadas[1].forma);
        setParcelas(parcelasDoRecibo(gravadas[1]));
      } else {
        setModo('varias');
        setPartes(gravadas.map((p) => ({ id: p.id, forma: p.forma, valor: p.valor, parcelas: parcelasDoRecibo(p) })));
        setForma(recibo.forma);
        setParcelas(parcelasDoRecibo(recibo));
      }
      const doRecibo = itensDoRecibo(recibo).map(paraEdicao);
      setItens(doRecibo.length > 0 ? doRecibo : [itemEmBranco()]);
      setDesconto(positivo(recibo.desconto));
      setAnexados(comprovantesDoRecibo(recibo));
      return;
    }

    const paciente = orcamento?.pacienteId
      ? pacientes.find((p) => p.id === orcamento.pacienteId)
      : pacienteInicial || undefined;
    const principal = orcamento ? pagamentosSugeridos(orcamento)[0] : undefined;

    setPacienteId(orcamento ? orcamento.pacienteId : pacienteInicial?.id);
    setPacienteNome(orcamento?.pacienteNome || pacienteInicial?.nome || '');
    setPacienteContato(orcamento?.pacienteContato || paciente?.contato);
    setCpf(formatCpf(paciente?.cpf || ''));
    const parcela = orcamento && ehParcelado(orcamento) ? progressoDoParcelamento(orcamento) : null;
    setData((orcamento?.status === 'pago' && !parcela && isoParaDia(orcamento.pagoEm)) || hojeISO());
    setValor(positivo(parcela ? parcela.proximoValor : principal?.valor ?? orcamento?.total));
    if (principal?.entrada && !parcela) {
      // O orçamento combinou entrada + cartão: o recibo já abre assim
      setModo('entrada');
      setEntradaValor(principal.entrada.valor);
      setEntradaForma(principal.entrada.forma);
      setForma(principal.forma);
      setParcelas(principal.parcelas || 1);
    } else {
      setModo('uma');
      setForma(principal?.forma === 'credito' && parcela ? 'pix' : principal?.forma || 'pix');
      setParcelas(parcela ? 1 : principal?.parcelas || 1);
    }
    const doOrcamento = orcamento ? itensDoOrcamento(orcamento).map(paraEdicao) : [];
    // No parcelado, cada recibo é uma parte do total: os itens saem sem valor (a tabela mostra "—")
    // e o que vale é o recebido — senão o PDF mostraria a soma dos itens acima de uma parcela.
    setItens(
      doOrcamento.length > 0
        ? parcela
          ? doOrcamento.map((i) => ({ ...i, valor: 0, valorUnitario: undefined }))
          : doOrcamento
        : [itemEmBranco()]
    );
    // Os itens chegam com o valor de cada um no orçamento; o que ele abateu do total vem aqui.
    setDesconto(parcela ? 0 : positivo(principal?.desconto));
    setAnexados([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, recibo?.id, orcamento?.id]);

  // ---------- O pagamento
  const somaDasPartes = centavos(partes.reduce((s, p) => s + positivo(p.valor), 0));
  /** O que a cliente pagou, somadas todas as formas — o valor do recibo. */
  const totalRecebido = modo === 'varias' ? somaDasPartes : valor;
  /** Em "Entrada + restante", o que ficou para a segunda forma. */
  const restante = centavos(valor - entradaValor);
  const limparErro = (...chaves: (keyof typeof erros)[]) =>
    setErros((e) => {
      const novo = { ...e };
      chaves.forEach((c) => delete novo[c]);
      return novo;
    });

  /** As partes como serão gravadas — uma só no "Uma forma". */
  const partesParaGravar = (): PagamentoDoRecibo[] => {
    if (modo === 'uma') {
      return [{ id: 'unica', forma, valor: totalRecebido, parcelas: forma === 'credito' ? parcelas : undefined }];
    }
    if (modo === 'entrada') {
      return [
        { id: 'entrada', forma: entradaForma, valor: entradaValor, entrada: true },
        { id: 'restante', forma, valor: restante, parcelas: forma === 'credito' ? parcelas : undefined },
      ];
    }
    return partes
      .filter((p) => p.valor > 0)
      .map((p) => ({ id: p.id, forma: p.forma, valor: p.valor, parcelas: p.forma === 'credito' ? p.parcelas : undefined }));
  };

  /**
   * Trocar o "como ela pagou" leva o que já foi preenchido junto: a entrada vira a primeira das
   * várias formas, a soma das várias vira o total, e assim por diante.
   */
  const trocarModo = (novo: ModoDoPagamento) => {
    if (novo === modo) return;
    if (novo === 'varias') {
      setPartes(
        modo === 'entrada'
          ? [parteNova(entradaForma, entradaValor), parteNova(forma, Math.max(0, restante), parcelas)]
          : [parteNova(forma, 0, parcelas), parteNova(forma === 'pix' ? 'credito' : 'pix')]
      );
    } else if (modo === 'varias') {
      const validas = partes.filter((p) => p.valor > 0);
      if (somaDasPartes > 0) setValor(somaDasPartes);
      const [primeira, segunda] = validas.length > 0 ? validas : partes;
      if (novo === 'uma' && primeira) {
        setForma(primeira.forma);
        setParcelas(primeira.parcelas);
      }
      if (novo === 'entrada') {
        if (primeira) {
          setEntradaValor(primeira.valor);
          setEntradaForma(primeira.forma);
        }
        if (segunda) {
          setForma(segunda.forma);
          setParcelas(segunda.parcelas);
        }
      }
    }
    setModo(novo);
    limparErro('valor', 'entrada', 'partes');
  };

  const mudarParte = (id: string, patch: Partial<ParteEmEdicao>) => {
    setPartes((atual) => atual.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    limparErro('partes', 'valor');
  };

  /** Toque numa forma do orçamento: preenche forma, valor e desconto de uma vez. */
  const aplicarSugestao = (s: PagamentoSugerido) => {
    setValor(s.valor);
    setDesconto(s.desconto);
    setForma(s.forma);
    setParcelas(s.parcelas);
    if (s.entrada) {
      setModo('entrada');
      setEntradaValor(s.entrada.valor);
      setEntradaForma(s.entrada.forma);
    } else {
      setModo('uma');
    }
    limparErro('valor', 'entrada', 'desconto');
  };

  const sugestaoAtiva = (s: PagamentoSugerido): boolean =>
    s.forma === forma &&
    s.parcelas === parcelas &&
    Math.abs(s.valor - valor) < 0.005 &&
    (s.entrada
      ? modo === 'entrada' && s.entrada.forma === entradaForma && Math.abs(s.entrada.valor - entradaValor) < 0.005
      : modo === 'uma');

  // ---------- Os itens
  const itensPreenchidos = itens.filter((i) => i.titulo.trim());
  /** A soma dos itens — só quando todos têm valor; com algum em branco, não é a soma de nada. */
  const subtotal = subtotalDoRecibo(itensPreenchidos.map((i) => ({ valor: i.valor })));
  const totalDosItens = subtotal !== null ? centavos(subtotal - Math.max(0, desconto)) : null;
  /** Subtotal menos desconto longe do recebido: aviso, sem impedir — pode ser de propósito (a entrada). */
  const somaDiferente =
    totalDosItens !== null && totalDosItens > 0 && Math.abs(totalDosItens - totalRecebido) >= 0.01;

  const mudarItem = (id: string, patch: Partial<ItemEmEdicao>) => {
    setItens((atual) => atual.map((i) => (i.id === id ? { ...i, ...patch } : i)));
    limparErro('itens');
  };

  /** No produto, mudar a quantidade refaz o valor da linha pelo preço de uma unidade. */
  const mudarQuantidade = (item: ItemEmEdicao, n: number) => {
    const anterior = item.quantidade || 1;
    const unitario = item.valorUnitario ?? (item.valor > 0 ? item.valor / anterior : 0);
    mudarItem(item.id, {
      quantidade: n,
      valorUnitario: unitario,
      ...(n > 0 && unitario > 0 ? { valor: centavos(n * unitario) } : {}),
    });
  };

  /** Valor digitado na linha do produto: passa a ser ele o preço de uma unidade dali em diante. */
  const mudarValor = (item: ItemEmEdicao, n: number) => {
    const quantidade = item.quantidade || 1;
    mudarItem(item.id, {
      valor: n,
      valorUnitario: item.produtoId ? n / quantidade : undefined,
    });
  };

  const removerItem = (id: string) =>
    setItens((atual) => {
      const resto = atual.filter((i) => i.id !== id);
      return resto.length > 0 ? resto : [itemEmBranco()];
    });

  /** Ocupa a linha em branco que estiver sobrando, ou entra no fim. */
  const adicionarLinha = (novo: ItemEmEdicao) => {
    setItens((atual) => {
      const emBranco = atual.findIndex((i) => !i.titulo.trim());
      if (emBranco >= 0) return atual.map((i, n) => (n === emBranco ? novo : i));
      return atual.length >= MAXIMO_DE_ITENS ? atual : [...atual, novo];
    });
    limparErro('itens');
  };

  /** Do catálogo, com o preço dele — editável, como tudo na linha. */
  const adicionarDoCatalogo = (proc: Procedure) =>
    adicionarLinha({
      id: crypto.randomUUID(),
      titulo: proc.title,
      sessoes: String(sessoesDoProcedimento(proc)),
      valor: positivo(precoDoCatalogo(proc)),
      procedureId: proc.id,
      quantidade: 1,
    });

  /** Do estoque: uma unidade, pelo valor repassado à cliente. */
  const adicionarProduto = (produto: ProdutoDeEstoque) =>
    adicionarLinha({
      id: crypto.randomUUID(),
      titulo: produto.nome,
      sessoes: '1',
      valor: centavos(positivo(produto.valorCliente)),
      produtoId: produto.id,
      unidade: produto.unidade || 'un',
      quantidade: 1,
      valorUnitario: produto.valorCliente > 0 ? produto.valorCliente : undefined,
    });

  const escolherPaciente = (escolha: { id?: string; nome: string; contato?: string }) => {
    setPacienteId(escolha.id);
    setPacienteNome(escolha.nome);
    setPacienteContato(escolha.contato);
    limparErro('nome');
    // Escolheu do cadastro: o CPF vem junto, se ela tiver
    if (escolha.id) {
      const doCadastro = pacientes.find((p) => p.id === escolha.id);
      if (doCadastro?.cpf) setCpf(formatCpf(doCadastro.cpf));
    }
  };

  // ---------- Os comprovantes
  const comprovantesOriginais = recibo ? comprovantesDoRecibo(recibo) : [];
  const adicionarArquivos = (novos: File[]) => {
    const problemas: string[] = [];
    const validos: File[] = [];
    novos.forEach((f) => {
      const problema = problemaNoArquivoDeComprovante(f);
      if (problema) problemas.push(`${f.name}: ${problema}`);
      else validos.push(f);
    });
    const espaco = Math.max(0, MAXIMO_DE_COMPROVANTES - anexados.length - arquivos.length);
    if (validos.length > espaco) {
      problemas.push(
        `Cabem até ${MAXIMO_DE_COMPROVANTES} comprovantes por recibo — ${validos.length - espaco} ficaram de fora.`
      );
    }
    setArquivos((atual) => [...atual, ...validos.slice(0, espaco)]);
    setErro(problemas.length > 0 ? problemas.join(' ') : null);
  };

  const validar = (): boolean => {
    const novos: typeof erros = {};
    if (!pacienteNome.trim()) novos.nome = 'Informe o nome de quem pagou.';
    const digitosCpf = cpf.replace(/\D/g, '');
    if (digitosCpf && digitosCpf.length !== 11) novos.cpf = 'O CPF tem 11 dígitos.';
    if (!data) novos.data = 'Informe a data do pagamento.';
    else if (data > hojeISO()) novos.data = 'O recibo é de um pagamento que já aconteceu.';

    if (modo === 'varias') {
      if (partes.length === 0 || partes.some((p) => !(p.valor > 0)))
        novos.partes = 'Informe o valor de cada forma — ou remova a que sobrou.';
    } else if (!(valor > 0)) {
      novos.valor = 'Informe o valor recebido.';
    }
    if (modo === 'entrada' && valor > 0) {
      if (!(entradaValor > 0)) novos.entrada = 'Informe o valor da entrada.';
      else if (entradaValor >= valor) novos.entrada = 'A entrada precisa ser menor que o total recebido.';
    }
    if (progresso && totalRecebido - progresso.pendente >= 0.01) {
      const msg = `Passa do que falta pagar do orçamento (${formatBRL(progresso.pendente)}).`;
      if (modo === 'varias') novos.partes = msg;
      else novos.valor = msg;
    }

    if (itensPreenchidos.length === 0) novos.itens = 'Informe ao menos um procedimento ou produto.';
    if (desconto < 0) novos.desconto = 'O desconto não pode ser negativo.';
    else if (subtotal !== null && desconto > subtotal) novos.desconto = 'O desconto passa da soma dos itens.';
    setErros(novos);
    return Object.keys(novos).length === 0;
  };

  const salvar = async () => {
    if (!validar()) return;
    setSalvando(true);
    setErro(null);

    const id = recibo?.id ?? crypto.randomUUID();
    const enviados: QuoteComprovante[] = [];
    try {
      // Um depois do outro: se um falhar, os que já subiram são apagados e nada é emitido
      for (const arquivo of arquivos) enviados.push(await enviarComprovanteDoRecibo(id, arquivo));

      const digitosCpf = cpf.replace(/\D/g, '');
      const pagos = partesParaGravar().map((p) => ({ ...p, valor: centavos(p.valor) }));
      const principal = pagos[0];
      const comprovantes = [...anexados, ...enviados];
      const draft: ReciboDraft = {
        dataPagamento: data,
        valor: centavos(totalRecebido),
        forma: principal.forma,
        parcelas: principal.forma === 'credito' ? principal.parcelas || 1 : undefined,
        // Com uma forma só, o recibo fica como sempre foi: forma, parcelas e valor dizem tudo
        pagamentos: pagos.length > 1 ? pagos : undefined,
        pacienteId,
        pacienteNome: pacienteNome.trim(),
        pacienteCpf: digitosCpf || undefined,
        pacienteContato: pacienteContato || undefined,
        itens: itensPreenchidos.map((i) => {
          const comum = {
            id: i.id,
            titulo: i.titulo.trim(),
            valor: i.valor > 0 ? centavos(i.valor) : undefined,
            procedureId: i.procedureId,
          };
          return i.produtoId
            ? {
                ...comum,
                produtoId: i.produtoId,
                unidade: i.unidade || 'un',
                quantidade: i.quantidade > 0 ? i.quantidade : 1,
              }
            : { ...comum, sessoes: Math.max(1, Math.round(Number(i.sessoes) || 1)) };
        }),
        desconto: desconto > 0 ? centavos(desconto) : undefined,
        // O "Referente a" de texto virou a lista; a observação dos recibos antigos fica como estava.
        referente: undefined,
        observacoes: recibo?.observacoes,
        quoteId,
        quoteNumero,
        // Qual pagamento do parcelado é este — retrato da emissão; a correção mantém o que estava.
        parcelaDoOrcamento: progresso
          ? {
              ordem: progresso.proximaOrdem,
              de: Math.max(progresso.plano.pagamentos, progresso.proximaOrdem),
              entrada: progresso.plano.entrada > 0 && progresso.proximaOrdem === 1,
              saldo: Math.max(0, centavos(progresso.pendente - totalRecebido)),
            }
          : recibo?.parcelaDoOrcamento,
        // A lista livre; o comprovante único de antes, se havia, entrou nela ao abrir
        comprovantes: comprovantes.length > 0 ? comprovantes : undefined,
        comprovante: undefined,
        clinica: montarClinicaDoRecibo(clinic),
      };

      const salvo = recibo ? await atualizarRecibo(recibo, draft) : await criarRecibo(id, draft);

      // O arquivo que saiu do recibo (removido) não fica órfão no Storage.
      const ficaram = new Set(comprovantesDoRecibo(salvo).map((c) => c.url));
      comprovantesOriginais.filter((c) => !ficaram.has(c.url)).forEach((c) => void apagarComprovante(c));

      // Recibo de orçamento ainda aberto: a cliente pagou, então o orçamento passa a pago. No
      // parcelado, não: quem decide é a soma dos recibos (`sincronizarRecebimentosDoOrcamento`).
      if (orcamento && !editando && orcamento.status !== 'pago' && !ehParcelado(orcamento)) {
        await marcarQuoteComoPago(orcamento.id, diaParaISO(data)).catch((e) =>
          console.warn('Recibo emitido, mas o orçamento não foi marcado como pago:', e)
        );
      }

      // O CPF digitado aqui completa o cadastro de quem ainda não o tinha.
      const doCadastro = pacienteId ? pacientes.find((p) => p.id === pacienteId) : undefined;
      if (posso('agenda') && doCadastro && !doCadastro.cpf && digitosCpf.length === 11) {
        void savePatient({ ...doCadastro, cpf: digitosCpf }).catch((e) =>
          console.warn('O CPF não foi copiado para o cadastro:', e)
        );
      }

      onFechar();
      onSalvo(salvo);
    } catch (e) {
      // Os arquivos subiram mas o recibo não foi gravado: não deixa comprovante órfão.
      enviados.forEach((c) => void apagarComprovante(c));
      setErro((e as Error).message);
      setSalvando(false);
    }
  };

  const prefixoReais = <span className="text-[14px] font-semibold text-ink-soft shrink-0">R$</span>;
  const cartao = 'rounded-2xl bg-card border border-ink/10 p-3.5 flex flex-col gap-3';

  const cabecalho = quoteNumero ? (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-cream/8 px-3.5 py-3">
      <div className="min-w-0">
        <p className="text-[12px] font-semibold text-brand-light">
          {progresso ? 'Orçamento parcelado sem cartão' : 'Orçamento vinculado'}
        </p>
        <p className="text-[15px] font-semibold text-white tabular-nums truncate">
          Nº {quoteNumero}
          {orcamento ? ` · ${orcamento.pacienteNome}` : ''}
        </p>
      </div>
      {orcamento && (
        <p className="shrink-0 text-[18px] font-bold text-white tabular-nums">{formatBRL(orcamento.total)}</p>
      )}
      {progresso && (
        <div className="basis-full">
          <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
            <div className="h-full bg-brand-light" style={{ width: `${progresso.percentual}%` }} />
          </div>
          <p className="mt-1.5 text-[13px] text-white/80 tabular-nums">
            {progresso.proximoRotulo} · já recebido {formatBRL(progresso.recebido)} · falta{' '}
            {formatBRL(progresso.pendente)}
          </p>
        </div>
      )}
    </div>
  ) : undefined;

  /** O campo do total recebido — em "Uma forma" e em "Entrada + restante". */
  const campoDoTotal = (
    <CampoTinta
      rotulo={modo === 'entrada' ? 'Total recebido' : 'Valor recebido'}
      htmlFor="recibo-valor"
      erro={erros.valor}
      prefixo={prefixoReais}
    >
      <CampoDecimal
        id="recibo-valor"
        dinheiro
        valor={valor}
        onMudar={(n) => {
          setValor(n);
          limparErro('valor', 'entrada');
        }}
        placeholder="0,00"
        className={`${INPUT_TINTA} text-[18px] font-bold tabular-nums`}
      />
    </CampoTinta>
  );

  return (
    <SidePanel
      aberto={aberto}
      onFechar={onFechar}
      titulo={editando ? `Recibo Nº ${recibo!.numero}` : 'Nova nota de recibo'}
      sobretitulo={quoteNumero ? 'Pagamento do orçamento' : 'Recibo de pagamento'}
      subtitulo={
        editando
          ? 'O número continua o mesmo. Depois de salvar, envie o PDF novo à cliente.'
          : 'Sai em PDF, com a identidade da clínica, para enviar à cliente.'
      }
      cabecalho={cabecalho}
      bloqueado={salvando}
      alterado={arquivos.length > 0 || anexados.length !== comprovantesOriginais.length}
      rodape={
        <BotaoPrincipal onClick={salvar} disabled={salvando}>
          {salvando && <Loader2 className="w-4 h-4 animate-spin" />}
          {salvando
            ? 'Salvando…'
            : editando
            ? 'Salvar alterações'
            : `Emitir recibo${totalRecebido > 0 ? ` · ${formatBRL(totalRecebido)}` : ''}`}
        </BotaoPrincipal>
      }
    >
      <form
        className="px-5 sm:px-6 py-5 flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          salvar();
        }}
      >
        {erro && (
          <AvisoTinta tom="erro" icone={AlertCircle}>
            {erro}
          </AvisoTinta>
        )}

        {/* Quem pagou */}
        <section className="flex flex-col gap-3">
          <h3 className="font-serif-luxury text-[22px] font-semibold text-ink">Cliente</h3>
          <div>
            <PatientSearchSelect
              patients={pacientes}
              pacienteId={pacienteId}
              pacienteNome={pacienteNome}
              onSelect={escolherPaciente}
            />
            {erros.nome && <p className="mt-1 px-1 text-[13px] font-medium text-danger">{erros.nome}</p>}
          </div>
          <CampoTinta
            rotulo="CPF"
            htmlFor="recibo-cpf"
            erro={erros.cpf}
            ajuda="Sai no recibo — é com ele que a cliente comprova a despesa, no Imposto de Renda inclusive."
          >
            <input
              id="recibo-cpf"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={cpf}
              onChange={(e) => {
                setCpf(formatCpf(e.target.value));
                limparErro('cpf');
              }}
              placeholder="000.000.000-00"
              className={`${INPUT_TINTA} tabular-nums`}
            />
          </CampoTinta>
        </section>

        {/* O pagamento */}
        <section className="flex flex-col gap-3">
          <h3 className="font-serif-luxury text-[22px] font-semibold text-ink">Pagamento</h3>

          <CampoTinta rotulo="Data do pagamento" htmlFor="recibo-data" erro={erros.data} className="max-w-[260px]">
            <input
              id="recibo-data"
              type="date"
              value={data}
              max={hojeISO()}
              onChange={(e) => {
                setData(e.target.value);
                limparErro('data');
              }}
              className={`${INPUT_TINTA} tabular-nums`}
            />
          </CampoTinta>

          <div>
            <RotuloTinta>Como ela pagou?</RotuloTinta>
            <Segmentado opcoes={MODOS} valor={modo} onMudar={trocarModo} cheio rotulo="Como ela pagou?" />
          </div>

          {modo !== 'varias' && (sugestoes.length > 1 || sugestoes.some((s) => s.entrada)) && (
            <div>
              <RotuloTinta>Pelas formas do orçamento</RotuloTinta>
              <div className="flex flex-wrap gap-2">
                {sugestoes.map((s) => {
                  const ativa = sugestaoAtiva(s);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={ativa}
                      onClick={() => aplicarSugestao(s)}
                      className={`h-10 px-4 rounded-full text-[14px] font-semibold tabular-nums transition-colors ${
                        ativa ? 'bg-ink text-white' : 'bg-line-soft text-ink hover:bg-[#E6E2DA]'
                      }`}
                    >
                      {s.rotulo}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 px-1 text-[13px] text-ink-soft">
                As formas que o orçamento aceitava — um toque preenche a forma, o valor e o desconto.
              </p>
            </div>
          )}

          {/* Uma forma: o de sempre */}
          {modo === 'uma' && (
            <>
              {campoDoTotal}
              <div>
                <RotuloTinta>Forma de pagamento</RotuloTinta>
                <EscolhaDaForma
                  id="recibo-parcelas"
                  rotulo="Forma de pagamento"
                  forma={forma}
                  parcelas={parcelas}
                  valor={valor}
                  onMudar={(f, n) => {
                    setForma(f);
                    setParcelas(n);
                  }}
                />
              </div>
            </>
          )}

          {/* Entrada + restante: o total, a entrada, e o que sobrou noutra forma */}
          {modo === 'entrada' && (
            <>
              {campoDoTotal}
              <div className={cartao}>
                <p className="text-[15px] font-bold text-ink">Entrada</p>
                <CampoTinta rotulo="Valor da entrada" htmlFor="recibo-entrada" erro={erros.entrada} prefixo={prefixoReais}>
                  <CampoDecimal
                    id="recibo-entrada"
                    dinheiro
                    valor={entradaValor}
                    onMudar={(n) => {
                      setEntradaValor(n);
                      limparErro('entrada');
                    }}
                    placeholder="0,00"
                    className={`${INPUT_TINTA} tabular-nums`}
                  />
                </CampoTinta>
                <EscolhaDaForma
                  id="recibo-entrada-forma"
                  rotulo="Forma da entrada"
                  forma={entradaForma}
                  parcelas={1}
                  valor={entradaValor}
                  semParcelas
                  onMudar={(f) => setEntradaForma(f)}
                />
              </div>
              <div className={cartao}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[15px] font-bold text-ink">Restante</p>
                  <p className="text-[17px] font-bold text-ink tabular-nums">
                    {valor > 0 && entradaValor > 0 ? formatBRL(Math.max(0, restante)) : '—'}
                  </p>
                </div>
                <EscolhaDaForma
                  id="recibo-restante-parcelas"
                  rotulo="Forma do restante"
                  forma={forma}
                  parcelas={parcelas}
                  valor={Math.max(0, restante)}
                  onMudar={(f, n) => {
                    setForma(f);
                    setParcelas(n);
                  }}
                />
                <p className="text-[13px] text-ink-soft leading-snug">
                  O restante é o total recebido menos a entrada — calculado sozinho.
                </p>
              </div>
            </>
          )}

          {/* Várias formas: cada uma com o seu valor; o total é a soma */}
          {modo === 'varias' && (
            <>
              {erros.partes && (
                <AvisoTinta tom="erro" icone={AlertCircle}>
                  {erros.partes}
                </AvisoTinta>
              )}
              {partes.map((p, n) => {
                const falta = centavos(valor - partes.reduce((s, o) => s + (o.id === p.id ? 0 : positivo(o.valor)), 0));
                return (
                  <div key={p.id} className={cartao}>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[15px] font-bold text-ink">{n + 1}ª forma</p>
                      {partes.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setPartes((atual) => atual.filter((o) => o.id !== p.id))}
                          aria-label={`Remover a ${n + 1}ª forma`}
                          title="Remover"
                          className="w-9 h-9 -mr-1 rounded-full flex items-center justify-center text-ink-soft hover:text-danger hover:bg-danger-bg transition-colors"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <div>
                      <CampoTinta rotulo="Valor" htmlFor={`recibo-parte-valor-${p.id}`} prefixo={prefixoReais}>
                        <CampoDecimal
                          id={`recibo-parte-valor-${p.id}`}
                          dinheiro
                          valor={p.valor}
                          onMudar={(v) => mudarParte(p.id, { valor: v })}
                          placeholder="0,00"
                          className={`${INPUT_TINTA} tabular-nums`}
                        />
                      </CampoTinta>
                      {!(p.valor > 0) && valor > 0 && falta > 0 && (
                        <button
                          type="button"
                          onClick={() => mudarParte(p.id, { valor: falta })}
                          className="mt-1 px-1 text-[13px] font-semibold text-ink underline underline-offset-2 hover:no-underline tabular-nums"
                        >
                          Usar o que falta: {formatBRL(falta)}
                        </button>
                      )}
                    </div>
                    <EscolhaDaForma
                      id={`recibo-parte-parcelas-${p.id}`}
                      rotulo={`Forma ${n + 1}`}
                      forma={p.forma}
                      parcelas={p.parcelas}
                      valor={p.valor}
                      onMudar={(f, parc) => mudarParte(p.id, { forma: f, parcelas: parc })}
                    />
                  </div>
                );
              })}
              {partes.length < MAXIMO_DE_FORMAS && (
                <button
                  type="button"
                  onClick={() => setPartes((atual) => [...atual, parteNova('pix')])}
                  className="self-start h-10 px-4 rounded-full border border-ink/15 text-ink text-[14px] font-semibold hover:border-ink/40 transition-colors flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Adicionar forma
                </button>
              )}
              <div className="rounded-2xl bg-card border border-ink/10 p-4 flex items-baseline justify-between gap-3 tabular-nums">
                <span className="text-[14px] font-semibold text-ink-soft">Total recebido</span>
                <span className="text-[19px] font-bold text-ink">{formatBRL(somaDasPartes)}</span>
              </div>
              {valor > 0 && somaDasPartes > 0 && Math.abs(somaDasPartes - valor) >= 0.01 && (
                <AvisoTinta tom="alerta" icone={AlertCircle}>
                  A soma das formas ({formatBRL(somaDasPartes)}){' '}
                  {somaDasPartes < valor
                    ? `fica ${formatBRL(centavos(valor - somaDasPartes))} abaixo`
                    : `passa ${formatBRL(centavos(somaDasPartes - valor))}`}{' '}
                  do valor combinado ({formatBRL(valor)}). No recibo, o total é a soma.
                </AvisoTinta>
              )}
            </>
          )}
        </section>

        {/* O que foi pago — a tabela do recibo */}
        <section className="flex flex-col gap-3">
          <div>
            <h3 className="font-serif-luxury text-[22px] font-semibold text-ink">Procedimentos e produtos</h3>
            <p className="text-[13px] text-ink-soft leading-snug">
              Cada linha vira uma linha da tabela do recibo. O nome e o valor podem ser mudados — por
              exemplo, o protocolo de cada fase.
            </p>
          </div>

          {erros.itens && (
            <AvisoTinta tom="erro" icone={AlertCircle}>
              {erros.itens}
            </AvisoTinta>
          )}

          {itens.map((item, n) => (
            <div key={item.id} className="rounded-2xl bg-card border border-ink/10 p-3 flex flex-col gap-2.5">
              <div className="flex items-start gap-2.5">
                <span
                  aria-hidden
                  className="w-8 h-8 mt-3 shrink-0 rounded-full bg-ink text-brand-pale text-[14px] font-bold flex items-center justify-center tabular-nums"
                >
                  {n + 1}
                </span>
                <CampoTinta
                  rotulo={item.produtoId ? 'Produto' : 'Procedimento'}
                  htmlFor={`recibo-item-${item.id}`}
                  className="flex-1 min-w-0"
                >
                  <input
                    id={`recibo-item-${item.id}`}
                    type="text"
                    value={item.titulo}
                    maxLength={120}
                    onChange={(e) => mudarItem(item.id, { titulo: e.target.value })}
                    placeholder="Harmonização Glútea — Fases 1 e 2"
                    className={INPUT_TINTA}
                  />
                </CampoTinta>
                <button
                  type="button"
                  onClick={() => removerItem(item.id)}
                  aria-label={`Remover o item ${n + 1}`}
                  title="Remover"
                  className="w-10 h-10 mt-2 shrink-0 rounded-full flex items-center justify-center text-ink-soft hover:text-danger hover:bg-danger-bg transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:pl-[42px] sm:pr-[50px]">
                {item.produtoId ? (
                  <CampoTinta
                    rotulo={`Quantidade (${item.unidade || 'un'})`}
                    htmlFor={`recibo-item-qtd-${item.id}`}
                    ajuda={rotuloDaEmbalagem(produtos.find((p) => p.id === item.produtoId)) ?? undefined}
                  >
                    <CampoDecimal
                      id={`recibo-item-qtd-${item.id}`}
                      casas={3}
                      valor={item.quantidade}
                      onMudar={(q) => mudarQuantidade(item, q)}
                      className={`${INPUT_TINTA} tabular-nums`}
                    />
                  </CampoTinta>
                ) : (
                  <CampoTinta rotulo="Sessões" htmlFor={`recibo-item-sessoes-${item.id}`}>
                    <input
                      id={`recibo-item-sessoes-${item.id}`}
                      type="number"
                      min="1"
                      step="1"
                      inputMode="numeric"
                      value={item.sessoes}
                      onChange={(e) => mudarItem(item.id, { sessoes: e.target.value })}
                      className={`${INPUT_TINTA} tabular-nums`}
                    />
                  </CampoTinta>
                )}
                <CampoTinta rotulo="Valor (opcional)" htmlFor={`recibo-item-valor-${item.id}`} prefixo={prefixoReais}>
                  <CampoDecimal
                    id={`recibo-item-valor-${item.id}`}
                    dinheiro
                    valor={item.valor}
                    onMudar={(v) => mudarValor(item, v)}
                    placeholder="—"
                    className={`${INPUT_TINTA} tabular-nums`}
                  />
                </CampoTinta>
              </div>
            </div>
          ))}

          {itens.length < MAXIMO_DE_ITENS ? (
            <div className="flex flex-wrap items-center gap-2">
              <ProcedureSearchAdd procedures={procedimentos} onAdd={adicionarDoCatalogo} />
              <ProdutoSearchAdd produtos={produtos} onAdd={adicionarProduto} />
              <button
                type="button"
                onClick={() => setItens((atual) => [...atual, itemEmBranco()])}
                className="h-10 px-4 rounded-full border border-ink/15 text-ink text-[14px] font-semibold hover:border-ink/40 transition-colors flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Item fora do catálogo
              </button>
            </div>
          ) : (
            <p className="px-1 text-[13px] text-ink-soft">
              Até {MAXIMO_DE_ITENS} linhas — é o que cabe na folha do recibo.
            </p>
          )}

          <CampoTinta
            rotulo="Desconto (opcional)"
            htmlFor="recibo-desconto"
            erro={erros.desconto}
            prefixo={prefixoReais}
            ajuda="Sai na tabela do recibo, entre o subtotal dos itens e o total recebido."
            className="max-w-[260px]"
          >
            <CampoDecimal
              id="recibo-desconto"
              dinheiro
              valor={desconto}
              onMudar={(n) => {
                setDesconto(n);
                limparErro('desconto');
              }}
              placeholder="0,00"
              className={`${INPUT_TINTA} tabular-nums`}
            />
          </CampoTinta>

          {subtotal !== null && (
            <div className="rounded-2xl bg-card border border-ink/10 p-4 space-y-1.5 text-[14px] tabular-nums">
              <div className="flex justify-between text-ink-soft">
                <span>Subtotal</span>
                <span>{formatBRL(subtotal)}</span>
              </div>
              {desconto > 0 && (
                <div className="flex justify-between text-ink-soft">
                  <span>Desconto</span>
                  <span>− {formatBRL(desconto)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 mt-1 border-t border-ink/8 text-ink font-bold">
                <span>Total</span>
                <span className="text-[17px]">{formatBRL(totalDosItens ?? 0)}</span>
              </div>
            </div>
          )}

          {somaDiferente && totalDosItens !== null && (
            <AvisoTinta tom="alerta" icone={AlertCircle}>
              <span>
                {totalRecebido > 0
                  ? `O total dos itens (${formatBRL(totalDosItens)}) é diferente do valor recebido (${formatBRL(totalRecebido)}). No recibo, o total é o valor recebido.`
                  : `O total dos itens é ${formatBRL(totalDosItens)}.`}{' '}
                {/* Em "Várias formas" o recebido é a soma delas — não há um campo para trocar. */}
                {modo !== 'varias' && (
                  <button
                    type="button"
                    onClick={() => {
                      setValor(totalDosItens);
                      limparErro('valor');
                    }}
                    className="font-semibold underline underline-offset-2 hover:no-underline"
                  >
                    Usar {formatBRL(totalDosItens)} como valor recebido
                  </button>
                )}
              </span>
            </AvisoTinta>
          )}
        </section>

        {/* Os comprovantes, numa lista livre */}
        <section className="flex flex-col gap-2">
          <h3 className="font-serif-luxury text-[22px] font-semibold text-ink">Comprovantes</h3>
          <ListaDeComprovantes
            anexados={anexados}
            arquivos={arquivos}
            onRemoverAnexado={(i) => setAnexados((atual) => atual.filter((_, n) => n !== i))}
            onRemoverArquivo={(i) => setArquivos((atual) => atual.filter((_, n) => n !== i))}
            onAdicionar={adicionarArquivos}
            maximo={MAXIMO_DE_COMPROVANTES}
          />
          <p className="px-1 text-[13px] text-ink-soft leading-snug">
            Opcional. A captura do Pix, o papel da maquininha — quantos houver, um para cada forma de
            pagamento se ela pagou em mais de uma. Cada um entra como página anexa no PDF do recibo
            {quoteNumero ? ' e no do orçamento' : ''}.
          </p>
        </section>
      </form>
    </SidePanel>
  );
};
