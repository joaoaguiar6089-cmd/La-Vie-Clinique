import type { Firestore } from 'firebase-admin/firestore';
import { colecaoDaClinica } from './clinicas';

/**
 * O limite de erros de quem se identifica por CPF e nascimento num link: cinco erros travam por uma
 * hora. O contador fica no banco (`access_attempts`, que só o servidor alcança), e não na memória:
 * o servidor reinicia e roda em mais de uma cópia, e em memória bastaria insistir.
 */

const TENTATIVAS = 'access_attempts';
export const MAX_DE_ERROS = 5;
export const TRAVA_MS = 60 * 60 * 1000;

const idDaChave = (chave: string): string => chave.replace(/[^\w-]/g, '_').slice(0, 300);

/**
 * Registra o resultado de uma conferência e diz se ela vale. Enquanto a chave está travada, nem o
 * dado certo passa. Tudo numa transação: vinte pedidos ao mesmo tempo não rendem vinte chances.
 */
export async function conferirComLimite(
  db: Firestore,
  clinicaId: string | null,
  chave: string,
  confere: boolean,
  agora: Date = new Date()
): Promise<'ok' | 'errado' | 'travado'> {
  const ref = colecaoDaClinica(db, clinicaId, TENTATIVAS).doc(idDaChave(chave));
  const t = agora.getTime();
  return db.runTransaction(async (tx) => {
    const dados = (await tx.get(ref)).data() as { erros?: number; ate?: number } | undefined;
    const valendo = !!dados && Number(dados.ate) > t;
    const erros = valendo ? Number(dados.erros) || 0 : 0;
    if (erros >= MAX_DE_ERROS) return 'travado';
    if (confere) {
      if (dados) tx.delete(ref);
      return 'ok';
    }
    // A hora conta a partir do último erro: quem está testando números não ganha uma chance nova
    // só porque o primeiro erro ficou velho.
    tx.set(ref, { erros: erros + 1, ate: t + TRAVA_MS });
    return erros + 1 >= MAX_DE_ERROS ? 'travado' : 'errado';
  });
}

/** Some com o contador, junto com o que ele protegia. */
export const esquecerTentativas = (db: Firestore, clinicaId: string | null, chave: string): Promise<unknown> =>
  colecaoDaClinica(db, clinicaId, TENTATIVAS).doc(idDaChave(chave)).delete();
