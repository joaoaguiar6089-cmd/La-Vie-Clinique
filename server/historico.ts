import { FieldValue, type DocumentData, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { BASE_COM_FUNCOES } from '../src/lib/estadoDaClinica';
import { entradaParaGravar, type EntradaDoHistorico } from '../src/utils/historico';

/**
 * O histórico de alterações (`clinicas/{c}/audit_log`) do que é feito pelo servidor: os logins da
 * equipe, a ficha que a cliente envia pelo link, o que o assistente agenda. O que é feito no painel
 * é ele quem registra (`src/services/historico.ts`), e as regras conferem.
 */

/** O banco desta clínica já foi preparado para as funções e o histórico? Ver `scripts/ligar-funcoes.ts`. */
export const baseComFuncoes = (clinica: DocumentData | undefined): boolean =>
  Number(clinica?.versaoDaBase) >= BASE_COM_FUNCOES;

export interface AutorDoRegistro {
  uid: string;
  nome: string;
}

/** O documento novo do histórico e os dados dele, para ir no mesmo lote (ou transação) da mudança. */
export const registroDoHistorico = (
  db: Firestore,
  clinicaId: string,
  autor: AutorDoRegistro,
  entrada: EntradaDoHistorico
): [DocumentReference, DocumentData] => [
  db.collection(`clinicas/${clinicaId}/audit_log`).doc(),
  {
    ...entradaParaGravar(entrada),
    em: FieldValue.serverTimestamp(),
    porUid: autor.uid,
    porNome: (autor.nome || 'Sem nome').slice(0, 200),
  },
];
