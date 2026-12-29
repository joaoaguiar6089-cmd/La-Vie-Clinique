import { ehZulia } from './projetoFirebase';
import { clinicaDoLink, idDeClinicaValido } from '../utils/clinicas';
import { META_DA_CLINICA, enderecoDoCaminho, enderecoValido } from '../utils/enderecoNoLink';
import { podeFazer, type Papel, type Permissao } from '../utils/funcoes';
import type { AppView } from '../types';
import { PERMISSAO_DA_TELA, PERMISSAO_DE_CRIAR, type AcaoDeCriacao } from '../utils/telasDaFuncao';

/**
 * A clínica do login (ou do link da paciente) — o estado de `src/lib/clinicaAtual.ts`, num módulo
 * sem o SDK do Firebase, para quem só precisa saber *qual* clínica: as assinaturas compartilhadas
 * (`sharedSubscription`), as chaves do `localStorage`, os links que saem para a paciente.
 *
 * Sem clínica definida é o modo legado: tudo na raiz, as chaves de sempre.
 */

let clinicaId: string | null = null;
/** O nome da clínica nos links (`venusjk.ai.studio/<nome>`), quando já é conhecido. */
let endereco: string | null = null;

/** Define a clínica do login. `null` volta ao modo legado (raiz). Outra clínica esquece o nome. */
export function definirClinicaAtual(id: string | null): void {
  const nova = id && id.trim() ? id.trim() : null;
  if (nova !== clinicaId) endereco = null;
  clinicaId = nova;
}

/** A clínica do login, ou `null` no modo legado. */
export function clinicaAtual(): string | null {
  return clinicaId;
}

/**
 * O nome da clínica nos links (ver `src/utils/enderecoNoLink.ts`), ou `null` enquanto não é
 * conhecido — aí os links saem com o código da clínica (`c=`), que também abre.
 */
export function enderecoDaClinica(): string | null {
  return endereco;
}

/** Guarda o nome da clínica atual nos links. Só vale com uma clínica definida. */
export function definirEnderecoDaClinica(novo: string | null): void {
  endereco = clinicaId ? enderecoValido(novo) || null : null;
}

// ==========================================
// A FUNÇÃO DO LOGIN
// ==========================================

let papel: Papel | null = null;

/** A função do login na clínica, definida ao entrar — antes de qualquer leitura do painel. */
export function definirPapelAtual(novo: Papel | null): void {
  papel = novo;
}

export function papelAtual(): Papel | null {
  return papel;
}

/**
 * O login desta aba pode fazer isto? É o que as telas usam para esconder o que a função não
 * alcança. Quem confere de verdade são as regras do banco (ver `src/utils/funcoes.ts`).
 *
 * Uma função comum, e não um contexto do React, porque os serviços também perguntam: a função só
 * muda com a página recarregando, então não há tela para atualizar.
 *
 * No legado não há funções: a equipe alcança tudo, como sempre (o painel financeiro de lá segue
 * pela marca de admin do perfil).
 */
export const posso = (permissao: Permissao): boolean => !ehZulia || podeFazer(papel, permissao);

export const possoAbrir = (tela: AppView): boolean => {
  // Os documentos com aceite só existem na plataforma: no legado não há papéis nem as coleções deles.
  if (tela === 'documentos' && !ehZulia) return false;
  const exige = PERMISSAO_DA_TELA[tela];
  return !exige || posso(exige);
};

export const possoCriar = (acao: AcaoDeCriacao): boolean =>
  (acao !== 'documento' || ehZulia) && posso(PERMISSAO_DE_CRIAR[acao]);

// ==========================================
// A VERSÃO DA BASE DA CLÍNICA
// ==========================================

/** Custos e fotos em coleções próprias, funções novas na equipe e histórico de alterações. */
export const BASE_COM_FUNCOES = 2;

let versao = 1;

/**
 * Até onde o banco desta clínica já foi preparado (`clinicas/{c}.versaoDaBase`, que só o servidor
 * grava — `scripts/ligar-funcoes.ts`). O app publicado e o banco não mudam no mesmo instante:
 * enquanto a versão nova da base não foi ligada, o painel grava e lê do jeito antigo, e publicar o
 * site antes de preparar o banco não quebra nada.
 */
export function definirVersaoDaBase(nova: unknown): void {
  versao = typeof nova === 'number' && nova >= 1 ? nova : 1;
}

export const versaoDaBase = (): number => versao;

export const baseComFuncoes = (): boolean => versao >= BASE_COM_FUNCOES;

/** O id que o servidor pôs na página de um link com o nome da clínica (`META_DA_CLINICA`). */
const clinicaMarcadaNaPagina = (): string | null =>
  typeof document === 'undefined'
    ? null
    : document.querySelector(`meta[name="${META_DA_CLINICA}"]`)?.getAttribute('content') ?? null;

const caminhoDaJanela = (): string => (typeof window === 'undefined' ? '/' : window.location.pathname);

/**
 * Para as páginas da paciente (ficha, orçamento, agendamento), antes de qualquer leitura: define a
 * clínica do link. Devolve se dá para saber a clínica. No modo legado, sempre `true` e nada muda
 * (raiz).
 *
 *   - `venusjk.ai.studio/la-vie?…`: o nome da clínica no caminho. O id vem da meta que o servidor
 *     pôs na página depois de consultar a reserva do nome; sem ela (nome que não existe), não dá.
 *   - `?…&c=<id>`: o código da clínica, como nos links de antes do nome.
 *   - nenhum dos dois: a clínica dos links antigos da La Vie.
 *
 * `caminho` e `marcadaNaPagina` só existem para os testes; na página, valem os da janela.
 */
export function definirClinicaDoLink(
  search: string,
  caminho: string = caminhoDaJanela(),
  marcadaNaPagina: () => string | null = clinicaMarcadaNaPagina
): boolean {
  if (!ehZulia) return true;
  const c = new URLSearchParams(search).get('c');
  const nome = enderecoDoCaminho(caminho);
  if (nome && !c) {
    const id = idDeClinicaValido(marcadaNaPagina()) || null;
    definirClinicaAtual(id);
    definirEnderecoDaClinica(id ? nome : null);
    return !!id;
  }
  const id = clinicaDoLink(c);
  definirClinicaAtual(id);
  return !!id;
}

/**
 * A chave de `localStorage` desta clínica. No legado, a própria `base` (as chaves de sempre). Na
 * Zulia, `base@<clinicaId>` — duas clínicas abertas no mesmo navegador não compartilham cache nem
 * marca de "já fiz" —, ou `null` enquanto a clínica não é conhecida (antes do login), e aí quem
 * chamou não lê nem grava nada: o cache antigo da La Vie no mesmo endereço não pode aparecer para
 * outra clínica.
 */
export function chaveLocal(base: string): string | null {
  if (!ehZulia) return base;
  return clinicaId ? `${base}@${clinicaId}` : null;
}

/** `localStorage.getItem` na chave desta clínica (ver `chaveLocal`). Nunca lança. */
export function lerLocal(base: string): string | null {
  const chave = chaveLocal(base);
  if (!chave) return null;
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}

/**
 * `localStorage.setItem` na chave desta clínica. Lança como o original (cota cheia, storage
 * bloqueado) — quem chama já trata —, e não grava nada enquanto a clínica não é conhecida.
 */
export function gravarLocal(base: string, valor: string): void {
  const chave = chaveLocal(base);
  if (chave) localStorage.setItem(chave, valor);
}
