import { ehZulia } from './projetoFirebase';
import { clinicaDoLink, idDeClinicaValido } from '../utils/clinicas';
import { META_DA_CLINICA, enderecoDoCaminho, enderecoValido } from '../utils/enderecoNoLink';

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
