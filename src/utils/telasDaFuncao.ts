import type { AppView } from '../types';
import type { Permissao } from './funcoes';

/**
 * O que cada tela e cada "criar do zero" exige da função do login (ver `funcoes.ts`). O menu, a
 * busca, os atalhos da Hoje e o endereço da tela perguntam aqui: assim uma tela que saiu do menu
 * também não abre pelo favorito.
 *
 * `null` é de toda a equipe — cada uma esconde por dentro o que a função não alcança.
 */
export const PERMISSAO_DA_TELA: Record<AppView, Permissao | null> = {
  hoje: null,
  agenda: null,
  patients: null,
  procedures: null,
  settings: null,
  anamnesis: 'saude',
  acompanhamento: 'saude',
  estoque: 'custos',
  quotes: 'vendas',
  documentos: 'vendas',
  financeiro: 'custos',
};

/** O que se cria do zero, pelo "+", pelo botão Criar da Hoje e pela busca. */
export type AcaoDeCriacao = 'agendamento' | 'paciente' | 'orcamento' | 'documento' | 'anamnese' | 'avaliacao' | 'relatorio';

export const PERMISSAO_DE_CRIAR: Record<AcaoDeCriacao, Permissao> = {
  agendamento: 'agenda',
  paciente: 'agenda',
  avaliacao: 'agenda',
  orcamento: 'vendas',
  documento: 'vendas',
  anamnese: 'saude',
  relatorio: 'saude',
};
