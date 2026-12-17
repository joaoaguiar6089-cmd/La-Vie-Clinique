/**
 * O nome da clínica nos links da paciente: `venusjk.ai.studio/la-vie?anamnese=…`, em vez do código
 * da clínica (`?anamnese=…&c=u9JYfN`).
 *
 * Cada clínica tem um nome só, escolhido pela administradora nas Configurações — o da clínica ou o
 * da profissional (`dra-karoline`). Ele é único na plataforma: a reserva mora no servidor
 * (`server/enderecoDaClinica.ts`), que é quem grava. Um nome trocado continua reservado para a mesma
 * clínica, e os links já enviados com ele continuam abrindo.
 *
 * Puro (sem Firebase), para valer igual no painel, no servidor e nos testes.
 */

export const TAMANHO_MINIMO = 3;
export const TAMANHO_MAXIMO = 40;

/** Letras minúsculas sem acento, números e hífen, sem hífen nas pontas. */
const FORMATO = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/**
 * Nomes que nenhuma clínica pode ter: os caminhos que o site já usa (as páginas e as pastas de
 * `public/`, que o servidor entrega antes de procurar clínica) e os que confundiriam a paciente.
 */
export const ENDERECOS_RESERVADOS: ReadonlySet<string> = new Set([
  // Caminhos do site
  'api',
  'assets',
  'icones',
  'legal',
  'login',
  'privacidade',
  'termos',
  'politica-de-privacidade',
  'tratamento-de-dados',
  'manifest',
  'favicon',
  // A plataforma
  'venus',
  'venusjk',
  'venus-jk',
  'zulia',
  'plataforma',
  'admin',
  'administrador',
  'dono',
  'painel',
  'suporte',
  'ajuda',
  'cadastro',
  'cadastrar',
  'entrar',
  'sair',
  'conta',
  'contas',
  'configuracoes',
  'ajustes',
  'planos',
  'precos',
  'oauth',
  'mcp',
  'claude',
  'www',
  'app',
  'site',
  'static',
  'public',
  'index',
  'inicio',
  'home',
  'teste',
  'testes',
]);

/** Por que este nome não serve, ou `null` quando serve. A frase completa "O nome …". */
export function motivoDoEnderecoInvalido(endereco: string): string | null {
  if (endereco.length < TAMANHO_MINIMO) return `precisa ter pelo menos ${TAMANHO_MINIMO} letras ou números`;
  if (endereco.length > TAMANHO_MAXIMO) return `pode ter no máximo ${TAMANHO_MAXIMO} caracteres`;
  if (!FORMATO.test(endereco)) return 'só pode ter letras sem acento, números e hífen (sem hífen no começo ou no fim)';
  if (endereco.includes('--')) return 'não pode ter dois hífens seguidos';
  if (ENDERECOS_RESERVADOS.has(endereco)) return 'é reservado pelo sistema';
  return null;
}

/** O nome, se `valor` é um nome de link válido; senão `''`. Valor de fora nunca vira caminho sem isto. */
export const enderecoValido = (valor: unknown): string => {
  if (typeof valor !== 'string') return '';
  const v = valor.trim().toLowerCase();
  return v && motivoDoEnderecoInvalido(v) === null ? v : '';
};

const semAcento = (texto: string): string => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * O que a pessoa digita, já no formato do link, enquanto digita: minúsculas, sem acento, espaço
 * vira hífen. Mantém um hífen no fim (ela pode estar no meio de "dra-"); quem salva confere tudo.
 */
export function normalizarEnderecoDigitado(digitado: string): string {
  return semAcento(digitado)
    .toLowerCase()
    .replace(/[\s_.]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '')
    .slice(0, TAMANHO_MAXIMO);
}

/**
 * Um nome de link a partir do nome da clínica: "La Vie - Clínica de Estética Facial" → `la-vie`.
 * Fica só a parte antes de um travessão ou parêntese (o nome, sem o subtítulo), e, se ainda passar
 * do tamanho, corta numa palavra inteira. `''` quando não sobra um nome válido (quem chama escolhe
 * outro).
 */
export function enderecoDoNome(nome: string): string {
  const inteiro = (nome || '').trim();
  const principal = inteiro.split(/\s+[-–—|]\s+|\s*\(/)[0].trim();
  const escolhido = normalizarEnderecoDigitado(principal).replace(/-+$/, '').length >= TAMANHO_MINIMO ? principal : inteiro;

  let endereco = normalizarEnderecoDigitado(escolhido).replace(/-+$/, '');
  if (endereco.length > TAMANHO_MAXIMO - 3) {
    // Deixa espaço para o "-2" de quando o nome já está em uso; corta numa palavra inteira.
    const cortado = endereco.slice(0, TAMANHO_MAXIMO - 3);
    const ultimoHifen = cortado.lastIndexOf('-');
    endereco = (ultimoHifen >= TAMANHO_MINIMO ? cortado.slice(0, ultimoHifen) : cortado).replace(/-+$/, '');
  }
  if (ENDERECOS_RESERVADOS.has(endereco)) endereco = `${endereco}-clinica`;
  return enderecoValido(endereco);
}

/**
 * O nome da clínica no caminho do link (`/la-vie` ou `/la-vie/`), ou `''` quando o caminho não é
 * um nome de clínica — a raiz, um caminho com mais de um trecho, um nome inválido ou reservado.
 */
export function enderecoDoCaminho(caminho: string): string {
  const limpo = (caminho || '').replace(/^\/+|\/+$/g, '');
  if (!limpo || limpo.includes('/')) return '';
  try {
    return enderecoValido(decodeURIComponent(limpo));
  } catch {
    return '';
  }
}

/**
 * A meta que o servidor põe na página de um link com o nome da clínica (`/la-vie?…`), com o id
 * dela. É por ela que a página da paciente sabe de qual clínica é o link, antes de ler qualquer
 * coisa — o nome em si não diz o id, e só o servidor consulta a reserva.
 */
export const META_DA_CLINICA = 'venus-clinica';
