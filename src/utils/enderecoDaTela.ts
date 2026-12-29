import type { AppView } from '../types';

/**
 * O endereço de cada tela do painel: `/painel/agenda`, `/painel/pacientes`…
 *
 * Com ele dá para guardar uma tela nos favoritos, recarregar a página sem voltar para a Hoje e
 * usar o voltar do navegador para ir à tela anterior. "painel" é nome reservado
 * (`enderecoNoLink.ts`), então nunca é confundido com o nome de uma clínica nos links da paciente.
 *
 * Os nomes ficam gravados nos favoritos de quem usa: não troque um que já foi publicado.
 */
const NOME_DA_TELA: Record<AppView, string> = {
  hoje: 'hoje',
  agenda: 'agenda',
  procedures: 'procedimentos',
  patients: 'pacientes',
  anamnesis: 'anamneses',
  acompanhamento: 'relatorios',
  estoque: 'estoque',
  quotes: 'orcamentos',
  documentos: 'documentos',
  financeiro: 'financeiro',
  settings: 'ajustes',
};

export const caminhoDaTela = (tela: AppView): string => `/painel/${NOME_DA_TELA[tela]}`;

/** A tela de um caminho, ou `null` quando ele não é de tela nenhuma (a raiz, um nome que não existe). */
export function telaDoCaminho(caminho: string): AppView | null {
  const nome = /^\/painel\/([a-z-]+)\/?$/.exec(caminho || '')?.[1];
  if (!nome) return null;
  const achada = Object.entries(NOME_DA_TELA).find(([, n]) => n === nome);
  return achada ? (achada[0] as AppView) : null;
}
