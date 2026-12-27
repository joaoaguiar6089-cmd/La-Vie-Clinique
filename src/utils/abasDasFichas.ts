import { AppView } from '../types';

/**
 * As abas da tela Fichas — anamnese (o histórico de saúde) e relatório (o registro de cada
 * atendimento, inclusive o da Avaliação, que deixou de ter ficha própria).
 *
 * Continuam sendo telas separadas para o app. No trilho do computador e do tablet viraram um item
 * só, "Fichas", que acende em qualquer uma delas; no "Mais" do celular, onde há lugar, cada uma tem
 * o seu link.
 */
export type AbaDasFichas = Extract<AppView, 'anamnesis' | 'acompanhamento'>;

export const ehAbaDasFichas = (view: AppView): view is AbaDasFichas =>
  view === 'anamnesis' || view === 'acompanhamento';
