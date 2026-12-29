import type { SituacaoDoDocumento } from '../../types';

/** As cores do selo de cada situação, na lista e no documento aberto. */
export const SELO_DA_SITUACAO: Record<SituacaoDoDocumento, string> = {
  rascunho: 'bg-line-soft text-[#3A3833]',
  enviado: 'bg-brand-bg text-brand-deep',
  correcao: 'bg-warn-bg text-warn',
  aceito: 'bg-ok-bg text-ok',
  cancelado: 'bg-ink text-brand-pale',
  substituido: 'bg-line-soft text-[#3A3833]',
};
