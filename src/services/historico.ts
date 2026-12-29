import {
  doc,
  getDocFromCache,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth } from '../lib/firebase';
import { colecao } from '../lib/clinicaAtual';
import { baseComFuncoes } from '../lib/estadoDaClinica';
import {
  entradaParaGravar,
  type AreaDoHistorico,
  type EntradaDoHistorico,
  type MudancaDoHistorico,
  type RegistroDoHistorico,
} from '../utils/historico';

/**
 * O histórico de alterações, do lado do painel. O registro entra **no mesmo lote** (ou transação)
 * da mudança: ou vão os dois, ou nenhum — não existe mudança sem registro por causa de uma internet
 * que caiu no meio. As regras só aceitam o registro no nome do próprio login, com a hora do
 * servidor, e não deixam ninguém editar nem apagar.
 */

export const COLECAO_DO_HISTORICO = 'audit_log';

let nomeDoAutor = '';

/** O nome de quem está no painel, para o registro (o do cadastro da equipe). */
export function definirAutorDoHistorico(nome: string): void {
  nomeDoAutor = nome.trim();
}

/** O que um lote e uma transação têm em comum. */
interface ComSet {
  set(ref: DocumentReference<DocumentData>, dados: DocumentData): unknown;
}

/**
 * Põe o registro na mesma gravação da mudança. Não faz nada com `null` (nada mudou), sem login ou
 * enquanto o banco da clínica não foi preparado para o histórico (`baseComFuncoes`).
 */
export function registrarNoHistorico(gravacao: ComSet, ...entradas: (EntradaDoHistorico | null | undefined)[]): void {
  const usuario = auth.currentUser;
  if (!baseComFuncoes() || !usuario) return;
  entradas.forEach((entrada) => {
    if (!entrada) return;
    gravacao.set(doc(colecao(COLECAO_DO_HISTORICO)), {
      ...entradaParaGravar(entrada),
      em: serverTimestamp(),
      porUid: usuario.uid,
      porNome: (nomeDoAutor || usuario.displayName || usuario.email || 'Sem nome').slice(0, 200),
    });
  });
}

/**
 * O documento como estava, para dizer o que mudou. Só do cache do aparelho — o painel assina essas
 * coleções inteiras, então quase sempre está lá — porque o histórico não pode custar uma ida ao
 * servidor antes de cada gravação. `null`: não estava, e o registro diz só que gravou.
 */
export async function comoEstava<T>(ref: DocumentReference): Promise<T | null> {
  if (!baseComFuncoes()) return null;
  try {
    const snap = await getDocFromCache(ref);
    return snap.exists() ? ({ ...(snap.data() as object), id: snap.id } as T) : null;
  } catch {
    return null;
  }
}

export interface PaginaDoHistorico {
  registros: RegistroDoHistorico[];
  /** Passe em `depoisDe` para a próxima página. `null`: acabou. */
  proxima: QueryDocumentSnapshot | null;
}

const TAMANHO_DA_PAGINA = 100;

/** Os registros, do mais novo para o mais antigo. Só a administradora consegue ler. */
export async function lerHistorico(depoisDe?: QueryDocumentSnapshot | null): Promise<PaginaDoHistorico> {
  const snap = await getDocs(
    query(
      colecao(COLECAO_DO_HISTORICO),
      orderBy('em', 'desc'),
      ...(depoisDe ? [startAfter(depoisDe)] : []),
      limit(TAMANHO_DA_PAGINA)
    )
  );
  const registros = snap.docs.map((d): RegistroDoHistorico => {
    const b = d.data();
    return {
      id: d.id,
      em: b.em instanceof Timestamp ? b.em.toDate().toISOString() : String(b.em || ''),
      porUid: String(b.porUid || ''),
      porNome: String(b.porNome || ''),
      area: b.area as AreaDoHistorico,
      acao: String(b.acao || ''),
      alvoId: String(b.alvoId || ''),
      alvoNome: b.alvoNome ? String(b.alvoNome) : undefined,
      pacienteId: b.pacienteId ? String(b.pacienteId) : undefined,
      resumo: String(b.resumo || ''),
      mudancas: Array.isArray(b.mudancas) ? (b.mudancas as MudancaDoHistorico[]) : undefined,
    };
  });
  return { registros, proxima: snap.docs.length === TAMANHO_DA_PAGINA ? snap.docs[snap.docs.length - 1] : null };
}
