/**
 * O texto da confirmação do agendamento no WhatsApp, que a clínica edita em Ajustes → Mensagens.
 *
 * O texto guardado é um modelo com campos entre chaves (`{nome}`, `{data}`…), preenchidos na hora
 * do envio. Tudo aqui é puro: o painel, a prévia dos Ajustes e o conector do Claude (no servidor)
 * montam a mesma mensagem.
 */

export type CampoDaMensagem = 'nome' | 'procedimento' | 'data' | 'hora' | 'clinica' | 'link' | 'maps';

/** Os campos que o modelo aceita, com o nome que o botão dos Ajustes mostra. */
export const CAMPOS_DA_MENSAGEM: { campo: CampoDaMensagem; rotulo: string }[] = [
  { campo: 'nome', rotulo: 'Nome da cliente' },
  { campo: 'procedimento', rotulo: 'Procedimento' },
  { campo: 'data', rotulo: 'Data' },
  { campo: 'hora', rotulo: 'Hora' },
  { campo: 'clinica', rotulo: 'Nome da clínica' },
  { campo: 'link', rotulo: 'Link de confirmação' },
  { campo: 'maps', rotulo: 'Google Maps' },
];

/** O texto de quem nunca editou. O link vem antes do mapa: o WhatsApp faz a prévia do primeiro. */
export const MENSAGEM_DE_CONFIRMACAO_PADRAO =
  'Oi, {nome}! Separamos os detalhes do seu horário na {clinica}: {data} às {hora} — {procedimento}.\n\n' +
  'Por aqui você confirma a presença, avisa se não puder vir ou pede outro horário:\n{link}\n\n' +
  'LINK DO GOOGLE MAPS: {maps}';

export const MODELO_MAX_CARACTERES = 1500;

const CAMPO = /\{([^{}\n]*)\}/g;

/** `{Clínica}` e `{ clinica }` valem o mesmo que `{clinica}`: quem digita à mão não erra por acento. */
const campoDe = (escrito: string): CampoDaMensagem | null => {
  const limpo = escrito
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  return CAMPOS_DA_MENSAGEM.find((c) => c.campo === limpo)?.campo ?? null;
};

export const usaCampo = (modelo: string, campo: CampoDaMensagem): boolean =>
  [...modelo.matchAll(CAMPO)].some((m) => campoDe(m[1]) === campo);

/** O que está entre chaves e não é campo nenhum — sairia escrito assim mesmo para a cliente. */
export const camposDesconhecidos = (modelo: string): string[] => [
  ...new Set([...modelo.matchAll(CAMPO)].filter((m) => !campoDe(m[1])).map((m) => m[0])),
];

/** Sem o link do mapa, a linha dele sai inteira — e o título, quando ele está sozinho na de cima. */
const semAsLinhasDoMapa = (modelo: string): string => {
  const linhas: string[] = [];
  for (const linha of modelo.split('\n')) {
    if (!usaCampo(linha, 'maps')) {
      linhas.push(linha);
      continue;
    }
    // Uma linha que também leva o link de confirmação fica: só o campo do mapa some dela.
    if (usaCampo(linha, 'link')) {
      linhas.push(linha);
      continue;
    }
    const soOCampo = linha.replace(CAMPO, '').trim() === '';
    if (soOCampo && /:\s*$/.test(linhas[linhas.length - 1] || '')) linhas.pop();
  }
  return linhas.join('\n');
};

/**
 * O modelo com os campos preenchidos.
 *
 * - Vazio ou só com espaços = o texto padrão.
 * - Sem `{link}`, o link vai no fim: sem ele a cliente não tem como responder, e a agenda nunca
 *   ficaria sabendo.
 * - Campo vazio (cliente sem nome, horário sem hora) some com a vírgula ou o "às" que o antecede.
 * - Uma passada só: um valor que contenha chaves não é preenchido de novo.
 */
export const preencherMensagem = (
  modelo: string | undefined,
  valores: Record<CampoDaMensagem, string>
): string => {
  let texto = (modelo || '').replace(/\r\n?/g, '\n').trim() || MENSAGEM_DE_CONFIRMACAO_PADRAO;
  if (!usaCampo(texto, 'link')) texto = `${texto}\n\n{link}`;
  if (!valores.maps) texto = semAsLinhasDoMapa(texto);

  return texto
    .replace(/(,?(?:[ \t]+às)?[ \t]*)\{([^{}\n]*)\}/gi, (tudo, antes: string, escrito: string) => {
      const campo = campoDe(escrito);
      if (!campo) return tudo;
      const valor = valores[campo];
      return valor ? `${antes}${valor}` : '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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
