import type { ClinicProfile } from '../types';

/**
 * Os textos que a clínica manda às clientes pelo WhatsApp e edita em Ajustes → Mensagens.
 *
 * O texto guardado é um modelo com campos entre chaves (`{nome}`, `{data}`…), preenchidos na hora
 * do envio. Tudo aqui é puro: o painel, a prévia dos Ajustes e o conector do Claude (no servidor)
 * montam a mesma mensagem.
 */

/** Os campos que cada mensagem aceita. */
interface CamposPorMensagem {
  confirmacao: 'nome' | 'procedimento' | 'data' | 'hora' | 'clinica' | 'link' | 'maps';
  anamnese: 'nome' | 'procedimento' | 'profissional' | 'clinica' | 'link';
  orcamento: 'nome' | 'numero' | 'clinica' | 'link';
  documento: 'nome' | 'documento' | 'clinica' | 'link';
  recibo: 'nome' | 'valor' | 'numero' | 'clinica';
}

export type TipoDeMensagem = keyof CamposPorMensagem;
export type CampoDaMensagem = CamposPorMensagem[TipoDeMensagem];
export type ValoresDaMensagem<T extends TipoDeMensagem> = Record<CamposPorMensagem[T], string>;

/** Onde o texto de cada mensagem mora no perfil da clínica. */
type CampoDoPerfil =
  | 'mensagemDeConfirmacao'
  | 'mensagemDaAnamnese'
  | 'mensagemDoOrcamento'
  | 'mensagemDoDocumento'
  | 'mensagemDoRecibo';
export type TextosDoPerfil = Pick<ClinicProfile, CampoDoPerfil>;

interface ModeloDaMensagem<T extends TipoDeMensagem> {
  noPerfil: CampoDoPerfil;
  /** O nome da mensagem nos Ajustes. */
  titulo: string;
  /** Quando ela sai — a frase de apoio dos Ajustes. */
  quando: string;
  /** Os campos, com o nome que o botão dos Ajustes mostra. */
  campos: { campo: CamposPorMensagem[T]; rotulo: string }[];
  /** O texto de quem nunca editou. */
  padrao: string;
}

export const MENSAGENS: { [T in TipoDeMensagem]: ModeloDaMensagem<T> } = {
  confirmacao: {
    noPerfil: 'mensagemDeConfirmacao',
    titulo: 'Confirmação do agendamento',
    quando: 'Abre no WhatsApp da cliente quando você envia a confirmação do agendamento.',
    campos: [
      { campo: 'nome', rotulo: 'Nome da cliente' },
      { campo: 'procedimento', rotulo: 'Procedimento' },
      { campo: 'data', rotulo: 'Data' },
      { campo: 'hora', rotulo: 'Hora' },
      { campo: 'clinica', rotulo: 'Nome da clínica' },
      { campo: 'link', rotulo: 'Link de confirmação' },
      { campo: 'maps', rotulo: 'Google Maps' },
    ],
    // O link vem antes do mapa: o WhatsApp faz a prévia do primeiro.
    padrao:
      'Oi, {nome}! Separamos os detalhes do seu horário na {clinica}: {data} às {hora} — {procedimento}.\n\n' +
      'Por aqui você confirma a presença, avisa se não puder vir ou pede outro horário:\n{link}\n\n' +
      'LINK DO GOOGLE MAPS: {maps}',
  },
  anamnese: {
    noPerfil: 'mensagemDaAnamnese',
    titulo: 'Ficha de anamnese',
    quando: 'Abre no WhatsApp da cliente quando você envia o link da ficha para ela preencher.',
    campos: [
      { campo: 'nome', rotulo: 'Nome da cliente' },
      { campo: 'procedimento', rotulo: 'Procedimento' },
      { campo: 'profissional', rotulo: 'Profissional' },
      { campo: 'clinica', rotulo: 'Nome da clínica' },
      { campo: 'link', rotulo: 'Link da ficha' },
    ],
    padrao:
      'Olá, {nome}! Segue o link da sua Ficha de Anamnese oficial da *{clinica}* para o procedimento *{procedimento}*:\n\n' +
      '🔗 {link}\n\n' +
      'Por favor, preencha as respostas e, como combinamos, faça o envio de uma foto sua nítida da região para que a ' +
      '{profissional} realize o planejamento estético e anotações personalizadas na sua imagem.\n\n' +
      'Qualquer dúvida estamos à disposição!',
  },
  orcamento: {
    noPerfil: 'mensagemDoOrcamento',
    titulo: 'Orçamento',
    quando: 'Abre no WhatsApp da cliente quando você envia o link do orçamento.',
    campos: [
      { campo: 'nome', rotulo: 'Nome da cliente' },
      { campo: 'numero', rotulo: 'Número do orçamento' },
      { campo: 'clinica', rotulo: 'Nome da clínica' },
      { campo: 'link', rotulo: 'Link do orçamento' },
    ],
    padrao: 'Olá, {nome}! Preparamos o seu orçamento (nº {numero}). É só abrir aqui: {link}',
  },
  documento: {
    noPerfil: 'mensagemDoDocumento',
    titulo: 'Documento para aceite',
    quando: 'Abre no WhatsApp da cliente quando você envia um contrato, uma garantia ou um termo.',
    campos: [
      { campo: 'nome', rotulo: 'Nome da cliente' },
      { campo: 'documento', rotulo: 'Nome do documento' },
      { campo: 'clinica', rotulo: 'Nome da clínica' },
      { campo: 'link', rotulo: 'Link do documento' },
    ],
    padrao:
      'Oi, {nome}! Preparamos o documento *{documento}*, da {clinica}.\n\n' +
      'Abra o link, confirme os seus dados e, se estiver tudo certo, dê o aceite por lá. ' +
      'Se algo estiver errado, dá para pedir a correção na mesma página:\n{link}',
  },
  recibo: {
    noPerfil: 'mensagemDoRecibo',
    titulo: 'Recibo',
    quando: 'Acompanha o PDF do recibo quando você toca em "Enviar à cliente".',
    campos: [
      { campo: 'nome', rotulo: 'Nome da cliente' },
      { campo: 'valor', rotulo: 'Valor pago' },
      { campo: 'numero', rotulo: 'Número do recibo' },
      { campo: 'clinica', rotulo: 'Nome da clínica' },
    ],
    padrao:
      'Olá, {nome}! Segue o recibo do seu pagamento de {valor} (Nº {numero}). Agradecemos a confiança! — {clinica}',
  },
};

/** Na ordem em que aparecem nos Ajustes. */
export const TIPOS_DE_MENSAGEM = Object.keys(MENSAGENS) as TipoDeMensagem[];

export const MODELO_MAX_CARACTERES = 1500;

const CAMPO = /\{([^{}\n]*)\}/g;

const camposDoTipo = (tipo: TipoDeMensagem): { campo: CampoDaMensagem; rotulo: string }[] => MENSAGENS[tipo].campos;

/** `{Clínica}` e `{ clinica }` valem o mesmo que `{clinica}`: quem digita à mão não erra por acento. */
const campoDe = (tipo: TipoDeMensagem, escrito: string): CampoDaMensagem | null => {
  const limpo = escrito
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  return camposDoTipo(tipo).find((c) => c.campo === limpo)?.campo ?? null;
};

export const usaCampo = (tipo: TipoDeMensagem, modelo: string, campo: CampoDaMensagem): boolean =>
  [...modelo.matchAll(CAMPO)].some((m) => campoDe(tipo, m[1]) === campo);

/** O rótulo do campo de link da mensagem, ou `null` na que não leva link (o recibo vai em PDF). */
export const rotuloDoLink = (tipo: TipoDeMensagem): string | null =>
  camposDoTipo(tipo).find((c) => c.campo === 'link')?.rotulo ?? null;

/** O que está entre chaves e não é campo desta mensagem — sairia escrito assim mesmo para a cliente. */
export const camposDesconhecidos = (tipo: TipoDeMensagem, modelo: string): string[] => [
  ...new Set([...modelo.matchAll(CAMPO)].filter((m) => !campoDe(tipo, m[1])).map((m) => m[0])),
];

/** Sem o link do mapa, a linha dele sai inteira — e o título, quando ele está sozinho na de cima. */
const semAsLinhasDoMapa = (tipo: TipoDeMensagem, modelo: string): string => {
  const linhas: string[] = [];
  for (const linha of modelo.split('\n')) {
    // Uma linha que também leva o link de confirmação fica: só o campo do mapa some dela.
    if (!usaCampo(tipo, linha, 'maps') || usaCampo(tipo, linha, 'link')) {
      linhas.push(linha);
      continue;
    }
    const soOCampo = linha.replace(CAMPO, '').trim() === '';
    if (soOCampo && /:\s*$/.test(linhas[linhas.length - 1] || '')) linhas.pop();
  }
  return linhas.join('\n');
};

/**
 * A mensagem pronta: o texto da clínica (ou o padrão) com os campos preenchidos.
 *
 * - Vazio ou só com espaços = o texto padrão.
 * - Sem `{link}`, o link vai no fim: sem ele a cliente não abre a ficha nem o orçamento, e não tem
 *   como responder à confirmação.
 * - Campo vazio (cliente sem nome, horário sem hora) some com a vírgula ou o "às" que o antecede.
 * - Uma passada só: um valor que contenha chaves não é preenchido de novo.
 */
export const montarMensagem = <T extends TipoDeMensagem>(
  tipo: T,
  perfil: TextosDoPerfil,
  valores: ValoresDaMensagem<T>
): string => {
  const { noPerfil, padrao } = MENSAGENS[tipo];
  const valorDe = (campo: CampoDaMensagem): string => (valores as Partial<Record<CampoDaMensagem, string>>)[campo] || '';

  let texto = (perfil[noPerfil] || '').replace(/\r\n?/g, '\n').trim() || padrao;
  if (rotuloDoLink(tipo) && !usaCampo(tipo, texto, 'link')) texto = `${texto}\n\n{link}`;
  if (!valorDe('maps')) texto = semAsLinhasDoMapa(tipo, texto);

  return texto
    .replace(/(,?(?:[ \t]+às)?[ \t]*)\{([^{}\n]*)\}/gi, (tudo, antes: string, escrito: string) => {
      const campo = campoDe(tipo, escrito);
      if (!campo) return tudo;
      const valor = valorDe(campo);
      return valor ? `${antes}${valor}` : '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

/** O perfil para o formulário: a mensagem sem texto mostra o padrão, pronto para editar. */
export const comTextosPadrao = <P extends TextosDoPerfil>(perfil: P): P => {
  const novo = { ...perfil };
  for (const tipo of TIPOS_DE_MENSAGEM) {
    const { noPerfil, padrao } = MENSAGENS[tipo];
    if (!novo[noPerfil]?.trim()) novo[noPerfil] = padrao;
  }
  return novo;
};

/**
 * O contrário, para gravar: o texto padrão vai como vazio, e não por extenso — quem nunca editou
 * acompanha o padrão. String vazia, não `undefined`: o perfil é salvo com `merge`, que manteria o
 * texto antigo.
 */
export const semTextosPadrao = <P extends TextosDoPerfil>(perfil: P): P => {
  const novo = { ...perfil };
  for (const tipo of TIPOS_DE_MENSAGEM) {
    const { noPerfil, padrao } = MENSAGENS[tipo];
    const texto = (novo[noPerfil] || '').trim();
    novo[noPerfil] = texto === padrao ? '' : texto;
  }
  return novo;
};

/**
 * O link do Google Maps no meio do que foi colado. O "Compartilhar" do celular costuma copiar o
 * nome e o endereço junto do link, então vale o primeiro endereço http(s) do texto. Devolve `''`
 * quando não há link que abra no celular da cliente.
 */
export const linkDoGoogleMaps = (colado?: string): string => {
  const texto = (colado || '').trim();
  const achado =
    texto.match(/https?:\/\/[^\s"'<>]+/i)?.[0] ||
    // Copiado da barra do navegador, que esconde o "https://".
    texto.match(/^(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)\/?[^\s"'<>]*/i)?.[0];
  if (!achado) return '';
  const link = (/^https?:/i.test(achado) ? achado : `https://${achado}`).replace(/[.,;]+$/, '');
  // O endereço do código de "Incorporar um mapa" só abre dentro de um site.
  return /\/maps\/embed\b/i.test(link) ? '' : link;
};
