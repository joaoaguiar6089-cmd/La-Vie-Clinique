import { useEffect, useRef } from 'react';
import type { AppView } from '../types';
import { caminhoDaTela, telaDoCaminho } from '../utils/enderecoDaTela';
import { quandoOHistoricoParar, voltandoSozinho } from './useVoltarFecha';

/** A tela do endereço em que o app foi aberto. A raiz e o que não é tela abrem a Hoje. */
export const telaDoEndereco = (): AppView =>
  (typeof window === 'undefined' ? null : telaDoCaminho(window.location.pathname)) ?? 'hoje';

/**
 * Mantém o endereço do navegador igual à tela aberta, e a tela igual ao endereço quando a pessoa
 * usa o voltar ou o avançar.
 *
 * O histórico é dividido com os painéis (`useVoltarFecha`), que empilham uma entrada cada um. Duas
 * regras evitam que um atrapalhe o outro:
 *   - trocar de tela com um painel aberto **substitui** a entrada do painel em vez de empilhar por
 *     cima dela — senão sobraria no meio do caminho um "voltar" que não faz nada;
 *   - enquanto o fechamento de um painel está desempilhando a entrada dele, a troca de tela espera,
 *     e o `popstate` que isso provoca não é lido como "a pessoa quis voltar".
 *
 * @param ativo só escreve com o painel aberto: no login e nas telas de bloqueio, o endereço fica.
 */
export function useTelaNoEndereco(tela: AppView, irPara: (tela: AppView) => void, ativo: boolean): void {
  const telaRef = useRef(tela);
  telaRef.current = tela;
  const irParaRef = useRef(irPara);
  irParaRef.current = irPara;

  useEffect(() => {
    // Registrado uma vez só, antes de qualquer painel: `voltandoSozinho` ainda vale quando ele roda.
    const aoVoltar = () => {
      if (voltandoSozinho()) return;
      const destino = telaDoEndereco();
      if (destino === telaRef.current) return;
      irParaRef.current(destino);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', aoVoltar);
    return () => window.removeEventListener('popstate', aoVoltar);
  }, []);

  useEffect(() => {
    if (!ativo || telaDoEndereco() === tela) return;
    quandoOHistoricoParar(() => {
      const atual = telaRef.current;
      if (telaDoEndereco() === atual) return;
      try {
        if (window.history.state?.laviePainel) window.history.replaceState(null, '', caminhoDaTela(atual));
        else window.history.pushState(null, '', caminhoDaTela(atual));
      } catch {
        // Prévia dentro de um quadro sem permissão de histórico: a tela troca do mesmo jeito.
      }
    });
  }, [tela, ativo]);
}
