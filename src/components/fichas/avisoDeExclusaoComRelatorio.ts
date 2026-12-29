import type { Attendance } from '../../types';
import { posso } from '../../lib/estadoDaClinica';
import { acompanhamentoComRegistro } from '../../utils/fichasClinicas';
import { aviso, type ConfirmRequest } from '../ConfirmDialog';

/**
 * O atendimento com relatório ou materiais leva os dois junto ao ser excluído, e a recepção não
 * alcança nenhum: as regras recusam. Diz isso em vez de tentar e falhar. `null` quando pode.
 */
export const avisoDeExclusaoComRelatorio = (a: Attendance): ConfirmRequest | null =>
  posso('saude') || !acompanhamentoComRegistro(a)
    ? null
    : aviso(
        'Este atendimento tem relatório',
        'Excluir levaria o relatório junto. Peça a uma profissional ou à administradora.'
      );
