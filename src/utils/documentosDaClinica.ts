import type {
  ClienteDoDocumento,
  ClinicProfile,
  DocumentoDaClinica,
  NivelDoAceite,
  Patient,
  Quote,
  ReciboClinica,
  SituacaoDoDocumento,
  TipoDeDocumento,
} from '../types';
import { formatarTelefone, formatBRL, formatCpf, formatDateOnly } from './formatters';
import {
  calcularOrcamento,
  calcularParcelamento,
  descricaoDaFormaDePagamento,
  itemEhProduto,
  itemQuantidade,
  itemSessoes,
  resumoDoParcelamento,
} from './quoteCalc';
import { dataPorExtenso, formatCnpj, valorPorExtenso } from './recibos';

/**
 * Os documentos da clínica: contrato, garantia, termo do procedimento, orientações.
 *
 * Aqui mora o que não depende de banco nem de tela, porque o painel e o servidor precisam chegar ao
 * **mesmo** texto: a equipe confere a prévia montada no navegador, e quem congela o texto e calcula
 * o código dele é o servidor (`server/documentos.ts`), com estas mesmas funções. Se os dois textos
 * não baterem, o envio é recusado — o que vai para a cliente é o que foi conferido.
 */

// ==========================================
// NOMES
// ==========================================

export const TIPOS_DE_DOCUMENTO: Record<TipoDeDocumento, string> = {
  contrato: 'Contrato',
  garantia: 'Garantia',
  termo: 'Termo do procedimento',
  orientacoes: 'Orientações',
  outro: 'Outro',
};

export const NIVEIS_DO_ACEITE: Record<NivelDoAceite, { rotulo: string; descricao: string }> = {
  simples: { rotulo: 'Simples', descricao: 'Ela confirma quem é e marca “li e aceito”. Bom para orientações e avisos.' },
  reforcado: {
    rotulo: 'Reforçado',
    descricao: 'Além disso, digita o nome completo e assina com o dedo. Indicado para contrato, garantia e termo.',
  },
  papel: { rotulo: 'No papel', descricao: 'Você imprime, ela assina à mão e a equipe anexa a foto ou o PDF assinado.' },
};

export const ROTULO_DA_SITUACAO: Record<SituacaoDoDocumento, string> = {
  rascunho: 'Rascunho',
  enviado: 'Aguardando aceite',
  correcao: 'Correção pedida',
  aceito: 'Aceito',
  cancelado: 'Cancelado',
  substituido: 'Substituído',
};

/** "Aguardando assinatura" no que vai ser assinado no papel. */
export const situacaoLegivel = (d: Pick<DocumentoDaClinica, 'situacao' | 'nivel'>): string =>
  d.situacao === 'enviado' && d.nivel === 'papel' ? 'Aguardando assinatura' : ROTULO_DA_SITUACAO[d.situacao] || d.situacao;

// ==========================================
// CAMPOS
// ==========================================

export type CampoDoDocumento =
  | 'nome'
  | 'cpf'
  | 'nascimento'
  | 'endereco'
  | 'telefone'
  | 'procedimentos'
  | 'valor'
  | 'pagamento'
  | 'data'
  | 'clinica'
  | 'cnpj'
  | 'endereco da clinica'
  | 'cidade';

interface DescricaoDoCampo {
  campo: CampoDoDocumento;
  /** Como ele é escrito no texto, com acento: `{endereço}`. */
  escrito: string;
  rotulo: string;
  /** De onde vem o valor — é o que a tela diz quando ele falta. */
  origem: 'cadastro' | 'documento' | 'clinica' | 'dia';
}

export const CAMPOS_DO_DOCUMENTO: DescricaoDoCampo[] = [
  { campo: 'nome', escrito: 'nome', rotulo: 'Nome da cliente', origem: 'cadastro' },
  { campo: 'cpf', escrito: 'CPF', rotulo: 'CPF', origem: 'cadastro' },
  { campo: 'nascimento', escrito: 'nascimento', rotulo: 'Data de nascimento', origem: 'cadastro' },
  { campo: 'endereco', escrito: 'endereço', rotulo: 'Endereço da cliente', origem: 'cadastro' },
  { campo: 'telefone', escrito: 'telefone', rotulo: 'Telefone da cliente', origem: 'cadastro' },
  { campo: 'procedimentos', escrito: 'procedimentos', rotulo: 'Procedimentos', origem: 'documento' },
  { campo: 'valor', escrito: 'valor', rotulo: 'Valor', origem: 'documento' },
  { campo: 'pagamento', escrito: 'pagamento', rotulo: 'Forma de pagamento', origem: 'documento' },
  { campo: 'data', escrito: 'data', rotulo: 'Data do envio', origem: 'dia' },
  { campo: 'clinica', escrito: 'clínica', rotulo: 'Nome da clínica', origem: 'clinica' },
  { campo: 'cnpj', escrito: 'CNPJ', rotulo: 'CNPJ da clínica', origem: 'clinica' },
  { campo: 'endereco da clinica', escrito: 'endereço da clínica', rotulo: 'Endereço da clínica', origem: 'clinica' },
  { campo: 'cidade', escrito: 'cidade', rotulo: 'Cidade da clínica', origem: 'clinica' },
];

export type ValoresDoDocumento = Partial<Record<CampoDoDocumento, string>>;

export const descricaoDoCampo = (campo: CampoDoDocumento): DescricaoDoCampo =>
  CAMPOS_DO_DOCUMENTO.find((c) => c.campo === campo)!;

const CAMPO = /\{([^{}\n]{1,60})\}/g;

export const semAcentos = (texto: string): string => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** `{Endereço}` e `{ endereco }` são o mesmo campo: quem digita à mão não erra por acento. */
const campoDe = (escrito: string): CampoDoDocumento | null => {
  const limpo = semAcentos(escrito).replace(/\s+/g, ' ').trim().toLowerCase();
  return CAMPOS_DO_DOCUMENTO.find((c) => c.campo === limpo)?.campo ?? null;
};

/** Os campos que o texto usa, na ordem em que aparecem, sem repetir. */
export const camposUsados = (texto: string): CampoDoDocumento[] => [
  ...new Set([...texto.matchAll(CAMPO)].map((m) => campoDe(m[1])).filter((c): c is CampoDoDocumento => !!c)),
];

/** O que está entre chaves e não é campo: sairia escrito assim mesmo para a cliente. */
export const camposDesconhecidos = (texto: string): string[] => [
  ...new Set([...texto.matchAll(CAMPO)].filter((m) => !campoDe(m[1])).map((m) => m[0])),
];

const LACUNA = /\[\s*preencher[^\]]*\]/gi;

/** As lacunas que os modelos prontos deixam para a clínica: `[preencher: prazo da garantia]`. */
export const lacunasDoTexto = (texto: string): string[] => [...new Set(texto.match(LACUNA) || [])];

export interface TextoPreenchido {
  texto: string;
  /** Campos usados e sem valor: continuam entre chaves no texto. */
  faltando: CampoDoDocumento[];
}

/** O texto com os campos trocados. Uma passada só: um valor que tenha chaves não é preenchido de novo. */
export const preencherDocumento = (textoBase: string, valores: ValoresDoDocumento): TextoPreenchido => {
  const faltando = new Set<CampoDoDocumento>();
  const texto = normalizarTexto(textoBase).replace(CAMPO, (tudo, escrito: string) => {
    const campo = campoDe(escrito);
    if (!campo) return tudo;
    const valor = (valores[campo] || '').trim();
    if (valor) return valor;
    faltando.add(campo);
    return tudo;
  });
  return { texto, faltando: [...faltando] };
};

/** Quebras de linha de um jeito só e sem espaço sobrando no fim da linha: o código depende disso. */
export const normalizarTexto = (texto: string): string =>
  texto
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .trim();

// ==========================================
// DE ONDE VÊM OS VALORES
// ==========================================

const soDigitos = (texto?: string | null): string => (texto || '').replace(/\D/g, '');

/** O retrato da cliente que fica no documento. */
export const clienteDoCadastro = (p: Partial<Patient>): ClienteDoDocumento => {
  const cpf = soDigitos(p.cpf);
  const limpo = (v?: string) => (v || '').trim() || undefined;
  return {
    nome: (p.nome || '').trim(),
    cpf: cpf.length === 11 ? cpf : undefined,
    dataNascimento: /^\d{4}-\d{2}-\d{2}$/.test(p.dataNascimento || '') ? p.dataNascimento : undefined,
    endereco: limpo(p.endereco),
    contato: limpo(p.contato),
    email: limpo(p.email),
  };
};

const valoresDaCliente = (c: ClienteDoDocumento): ValoresDoDocumento => ({
  nome: c.nome,
  cpf: c.cpf ? formatCpf(c.cpf) : '',
  nascimento: formatDateOnly(c.dataNascimento),
  endereco: c.endereco,
  telefone: formatarTelefone(c.contato),
});

/** O retrato da clínica que sai no cabeçalho do documento. */
export const clinicaDoPerfil = (perfil: Partial<ClinicProfile>): ReciboClinica => {
  const limpo = (v?: string) => (v || '').trim() || undefined;
  return {
    name: (perfil.name || '').trim(),
    tagline: limpo(perfil.tagline),
    cityState: limpo(perfil.cityState),
    address: limpo(perfil.address),
    phone: limpo(perfil.phone),
    email: limpo(perfil.email),
    instagram: limpo(perfil.instagram),
    cnpj: soDigitos(perfil.cnpj) || undefined,
  };
};

const valoresDaClinica = (c: ReciboClinica): ValoresDoDocumento => ({
  clinica: c.name,
  cnpj: formatCnpj(c.cnpj),
  'endereco da clinica': c.address,
  cidade: c.cityState,
});

/** Procedimentos, valor e pagamento de um orçamento, em texto corrido. A equipe pode mudar os três. */
export const valoresDoOrcamento = (
  quote: Pick<Quote, 'itens' | 'temDescontoCombinado' | 'descontoCombinadoPercentual' | 'pagamento' | 'total'>
): Pick<ValoresDoDocumento, 'procedimentos' | 'valor' | 'pagamento'> => {
  const totais = calcularOrcamento(quote);
  const total = totais.total || quote.total || 0;
  const procedimentos = (quote.itens || [])
    .map((i) => {
      const titulo = (i.titulo || '').trim();
      if (!titulo) return '';
      if (itemEhProduto(i)) return itemQuantidade(i) > 1 ? `${titulo} (${itemQuantidade(i)} unidades)` : titulo;
      return itemSessoes(i) > 1 ? `${titulo} (${itemSessoes(i)} sessões)` : titulo;
    })
    .filter(Boolean)
    .join('; ');

  const plano = calcularParcelamento(total, quote.pagamento?.parcelamento);
  // Orçamento sem valor nos itens (os antigos, só com o total): sem conta, a equipe escreve a forma.
  const pagamento = totais.total <= 0
    ? ''
    : plano
    ? resumoDoParcelamento(plano, formatBRL)
    : totais.opcoesPagamento
        .map((o) => {
          const d = descricaoDaFormaDePagamento(o, quote.pagamento.opcoes.find((x) => x.id === o.id));
          return `${d.rotulo}, ${d.valor}${d.notas.length ? ` (${d.notas.join(', ')})` : ''}`;
        })
        .join('; ou ');
  return {
    procedimentos,
    valor: total > 0 ? `${formatBRL(total)} (${valorPorExtenso(total)})` : '',
    pagamento: semEspacoInseparavel(pagamento),
  };
};

const semEspacoInseparavel = (texto: string): string => texto.replace(/\u00a0/g, ' ');

/** Hoje no fuso da clínica, em YYYY-MM-DD — igual no navegador e no servidor (que roda em UTC). */
export const hojeNaClinica = (agora: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);

export interface FontesDoDocumento {
  cliente: ClienteDoDocumento;
  clinica: ReciboClinica;
  /** YYYY-MM-DD */
  hoje: string;
}

/**
 * O texto final de um documento. O que é da cliente, da clínica e do dia vem sempre das fontes, e
 * nunca do rascunho; do rascunho só entram os três campos que a equipe preenche.
 */
export const textoDoDocumento = (
  rascunho: Pick<DocumentoDaClinica, 'textoBase' | 'valores'>,
  fontes: FontesDoDocumento
): TextoPreenchido =>
  preencherDocumento(rascunho.textoBase || '', {
    procedimentos: rascunho.valores?.procedimentos,
    valor: rascunho.valores?.valor,
    pagamento: rascunho.valores?.pagamento,
    ...valoresDaCliente(fontes.cliente),
    ...valoresDaClinica(fontes.clinica),
    data: dataPorExtenso(fontes.hoje),
  });

/** Ainda não fez 18 anos em `hoje` (as duas em YYYY-MM-DD). */
export const ehMenorDeIdade = (nascimento: string | undefined, hoje: string): boolean =>
  !!nascimento && `${Number(nascimento.slice(0, 4)) + 18}${nascimento.slice(4)}` > hoje;

export const TEXTO_MAX = 60_000;
export const TITULO_MAX = 160;

export type ImpedimentoDoEnvio =
  | { tipo: 'titulo' }
  | { tipo: 'texto-vazio' }
  | { tipo: 'texto-longo' }
  | { tipo: 'campos'; campos: CampoDoDocumento[] }
  | { tipo: 'desconhecidos'; escritos: string[] }
  | { tipo: 'lacunas'; lacunas: string[] }
  /** Menor de 18 anos não contrata sozinha: quem assina é o responsável, no papel. */
  | { tipo: 'menor' };

/**
 * O que impede de enviar. Pelo link, a cliente se identifica com CPF e nascimento: os dois são
 * exigidos mesmo que o texto não os use. No papel, só o que o texto usa.
 */
export const impedimentosDoEnvio = (
  rascunho: Pick<DocumentoDaClinica, 'textoBase' | 'valores' | 'titulo' | 'nivel' | 'tipo'>,
  fontes: FontesDoDocumento
): ImpedimentoDoEnvio[] => {
  const { texto, faltando } = textoDoDocumento(rascunho, fontes);
  const campos = new Set(faltando);
  if (!fontes.cliente.nome) campos.add('nome');
  if (rascunho.nivel !== 'papel') {
    if (!fontes.cliente.cpf) campos.add('cpf');
    if (!fontes.cliente.dataNascimento) campos.add('nascimento');
  }
  const impedimentos: ImpedimentoDoEnvio[] = [];
  if (!rascunho.titulo.trim()) impedimentos.push({ tipo: 'titulo' });
  if (!texto) impedimentos.push({ tipo: 'texto-vazio' });
  if (texto.length > TEXTO_MAX) impedimentos.push({ tipo: 'texto-longo' });
  if (campos.size) impedimentos.push({ tipo: 'campos', campos: [...campos] });
  const escritos = camposDesconhecidos(rascunho.textoBase || '');
  if (escritos.length) impedimentos.push({ tipo: 'desconhecidos', escritos });
  const lacunas = lacunasDoTexto(texto);
  if (lacunas.length) impedimentos.push({ tipo: 'lacunas', lacunas });
  if (
    rascunho.nivel !== 'papel' &&
    (rascunho.nivel === 'reforcado' || rascunho.tipo === 'contrato' || rascunho.tipo === 'termo') &&
    ehMenorDeIdade(fontes.cliente.dataNascimento, fontes.hoje)
  ) {
    impedimentos.push({ tipo: 'menor' });
  }
  return impedimentos;
};

// ==========================================
// O CÓDIGO QUE PROVA O TEXTO
// ==========================================

/**
 * O que entra no SHA-256. Mudar uma vírgula do texto, o título ou a versão muda o código. **Não
 * altere este formato**: os códigos já gravados deixariam de conferir.
 */
export const textoDoCodigo = (d: { titulo: string; versao: number; texto: string }): string =>
  `${d.titulo.trim()}\n\nVersão ${d.versao}\n\n${d.texto}`;

/** "3f2b 77c1 …": o código em grupos de quatro, para dar para comparar com os olhos. */
/** "Chrome no Android", do que o navegador diz de si. Vazio quando não dá para reconhecer. */
export const aparelhoLegivel = (aparelho?: string): string => {
  const ua = aparelho || '';
  const achar = (pares: [RegExp, string][]) => pares.find(([r]) => r.test(ua))?.[1];
  const sistema = achar([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Mac OS X|Macintosh/, 'Mac'],
    [/Linux/, 'Linux'],
  ]);
  // A ordem importa: o Edge, o Opera e o Samsung também se dizem Chrome, e o Chrome, Safari.
  const navegador = achar([
    [/WhatsApp/, 'WhatsApp'],
    [/Instagram/, 'Instagram'],
    [/Edg[A-Z]?[a-z]*\//, 'Edge'],
    [/OPR\//, 'Opera'],
    [/SamsungBrowser/, 'Samsung Internet'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ]);
  return navegador && sistema ? `${navegador} no ${sistema}` : navegador || sistema || '';
};

export const codigoLegivel = (codigo?: string): string => (codigo || '').replace(/(.{4})(?=.)/g, '$1 ');

// ==========================================
// O TEXTO EM BLOCOS (tela e PDF)
// ==========================================

export interface Trecho {
  texto: string;
  negrito?: boolean;
}

export type BlocoDoTexto =
  | { tipo: 'titulo'; nivel: 1 | 2 | 3; trechos: Trecho[] }
  | { tipo: 'paragrafo'; linhas: Trecho[][]; continua?: boolean }
  | { tipo: 'item'; trechos: Trecho[]; recuado?: boolean };

const trechosDe = (texto: string): Trecho[] =>
  texto
    .split(/(\*\*[^*\n]+\*\*)/)
    .filter(Boolean)
    .map((t) => (/^\*\*[^*]+\*\*$/.test(t) ? { texto: t.slice(2, -2), negrito: true } : { texto: t }));

/** Um parágrafo maior que isto não cabe inteiro numa folha: é dividido no fim de uma frase. */
const MAX_DO_PARAGRAFO = 2200;

const dividirParagrafo = (texto: string): string[] => {
  const partes: string[] = [];
  let resto = texto;
  while (resto.length > MAX_DO_PARAGRAFO) {
    const janela = resto.slice(0, MAX_DO_PARAGRAFO);
    const frase = Math.max(janela.lastIndexOf('. '), janela.lastIndexOf('; '), janela.lastIndexOf('\n'));
    const corte = frase > MAX_DO_PARAGRAFO / 2 ? frase + 1 : janela.lastIndexOf(' ') > 0 ? janela.lastIndexOf(' ') : MAX_DO_PARAGRAFO;
    partes.push(resto.slice(0, corte).trimEnd());
    resto = resto.slice(corte).trimStart();
  }
  partes.push(resto);
  return partes;
};

/**
 * O texto em blocos: títulos (`#`, `##`, `###`), listas com `- `, **negrito** e parágrafos, em que
 * a quebra de linha vale como foi digitada. Nada vira HTML: a tela desenha os blocos como texto.
 */
export const blocosDoTexto = (texto: string): BlocoDoTexto[] => {
  const blocos: BlocoDoTexto[] = [];
  let paragrafo: string[] = [];
  const fecharParagrafo = () => {
    if (!paragrafo.length) return;
    dividirParagrafo(paragrafo.join('\n')).forEach((parte, i) =>
      blocos.push({
        tipo: 'paragrafo',
        linhas: parte.split('\n').map(trechosDe),
        ...(i > 0 ? { continua: true } : {}),
      })
    );
    paragrafo = [];
  };
  normalizarTexto(texto)
    .split('\n')
    .forEach((linha) => {
      const titulo = /^(#{1,3})\s+(.+)$/.exec(linha);
      const item = /^(\s*)[-•]\s+(.+)$/.exec(linha);
      if (!linha.trim()) fecharParagrafo();
      else if (titulo) {
        fecharParagrafo();
        blocos.push({ tipo: 'titulo', nivel: titulo[1].length as 1 | 2 | 3, trechos: trechosDe(titulo[2].trim()) });
      } else if (item) {
        fecharParagrafo();
        blocos.push({ tipo: 'item', trechos: trechosDe(item[2].trim()), ...(item[1].length >= 2 ? { recuado: true } : {}) });
      } else paragrafo.push(linha.trim());
    });
  fecharParagrafo();
  return blocos;
};

// ==========================================
// O QUE SE PODE FAZER COM CADA UM
// ==========================================

type ComSituacao = Pick<DocumentoDaClinica, 'situacao' | 'nivel'>;

/** Dá para mandar o link: foi enviado para aceite online e ainda vale (ou já foi aceito). */
export const temLinkParaACliente = (d: ComSituacao): boolean =>
  d.nivel !== 'papel' && (d.situacao === 'enviado' || d.situacao === 'aceito');

export const podeCorrigir = (d: ComSituacao): boolean => d.situacao === 'enviado' || d.situacao === 'correcao';
export const podeCancelar = podeCorrigir;
export const podeAnexarAssinado = (d: ComSituacao): boolean => d.situacao === 'enviado';

export type FiltroDeDocumentos = 'todos' | 'aguardando' | 'correcao' | 'aceitos' | 'rascunhos' | 'encerrados';

export const noFiltro = (d: ComSituacao, filtro: FiltroDeDocumentos): boolean => {
  switch (filtro) {
    case 'todos':
      return d.situacao !== 'substituido' && d.situacao !== 'cancelado';
    case 'aguardando':
      return d.situacao === 'enviado';
    case 'correcao':
      return d.situacao === 'correcao';
    case 'aceitos':
      return d.situacao === 'aceito';
    case 'rascunhos':
      return d.situacao === 'rascunho';
    case 'encerrados':
      return d.situacao === 'cancelado' || d.situacao === 'substituido';
  }
};

/** O rascunho da próxima versão, a partir do que a cliente recebeu. O link antigo só cai no envio. */
export const novaVersaoDe = (
  d: DocumentoDaClinica,
  id: string,
  agora: string,
  uid?: string
): DocumentoDaClinica => ({
  id,
  titulo: d.titulo,
  tipo: d.tipo,
  nivel: d.nivel,
  situacao: 'rascunho',
  versao: (d.versao || 1) + 1,
  versaoAnteriorId: d.id,
  modeloId: d.modeloId,
  pacienteId: d.pacienteId,
  pacienteNome: d.pacienteNome,
  orcamentoId: d.orcamentoId,
  orcamentoNumero: d.orcamentoNumero,
  textoBase: d.textoBase,
  valores: { ...d.valores },
  createdAt: agora,
  updatedAt: agora,
  criadoPorUid: uid,
});
