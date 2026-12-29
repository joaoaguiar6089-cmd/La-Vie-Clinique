import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { documentoDaPlataforma } from '../lib/clinicaAtual';
import { BASE_COM_FUNCOES, baseComFuncoes, papelAtual } from '../lib/estadoDaClinica';
import { papelValido, type Papel } from '../utils/funcoes';
import { usoDe, type UsoDaClinica } from '../utils/planos';

/** O plano e o uso da clínica, como o painel vê (`clinicas/{c}`). */
export interface PlanoDaClinica {
  plano: unknown;
  cortesia: boolean;
  uso: UsoDaClinica;
  /** Logins ativos da equipe (o índice `clinicas/{c}.equipe`). */
  logins: number;
}

/**
 * Acompanha o plano e o uso da clínica. No modo legado (sem documento da clínica) entrega `null`:
 * sem plano, sem limite. Sem conseguir ler, também `null` — a tela não bloqueia por isso; quem
 * confere de verdade são as regras e o servidor.
 */
export function assinarPlanoDaClinica(onUpdate: (plano: PlanoDaClinica | null) => void): () => void {
  const ref = documentoDaPlataforma();
  if (!ref) {
    onUpdate(null);
    return () => {};
  }
  return onSnapshot(
    ref,
    (snap) => {
      const dados = snap.data();
      onUpdate(
        dados
          ? {
              plano: dados.plano,
              cortesia: dados.cortesia === true,
              uso: usoDe(dados),
              logins: Object.keys((dados.equipe || {}) as Record<string, unknown>).length,
            }
          : null
      );
    },
    () => onUpdate(null)
  );
}

/**
 * Avisa quando o acesso desta aba ficou para trás: a administradora mudou a função deste login, ou
 * o banco da clínica foi preparado (`versaoDaBase`) com o painel aberto. As duas coisas são lidas
 * uma vez, ao entrar — trocar no meio deixaria metade da tela de um jeito e metade do outro —, então
 * quem chama pede para recarregar.
 */
export function assinarMudancaDeAcesso(uid: string, onUpdate: (mudou: 'funcao' | 'base' | null) => void): () => void {
  const ref = documentoDaPlataforma();
  if (!ref) return () => {};
  return onSnapshot(
    ref,
    (snap) => {
      const dados = snap.data();
      const papel = papelValido((dados?.equipe as Record<string, unknown> | undefined)?.[uid]);
      if (papel && papel !== (papelAtual() ?? 'profissional')) return onUpdate('funcao');
      onUpdate(Number(dados?.versaoDaBase) >= BASE_COM_FUNCOES && !baseComFuncoes() ? 'base' : null);
    },
    () => onUpdate(null)
  );
}

/** A função de cada login ativo da equipe (o índice `clinicas/{c}.equipe`, que só o servidor grava). */
export function useFuncoesDosLogins(): Record<string, Papel> | null {
  const [funcoes, setFuncoes] = useState<Record<string, Papel> | null>(null);
  useEffect(() => {
    const ref = documentoDaPlataforma();
    if (!ref) return;
    return onSnapshot(
      ref,
      (snap) => {
        const equipe = (snap.data()?.equipe || {}) as Record<string, unknown>;
        setFuncoes(
          Object.fromEntries(Object.entries(equipe).map(([uid, papel]) => [uid, papelValido(papel) ?? 'profissional']))
        );
      },
      () => setFuncoes(null)
    );
  }, []);
  return funcoes;
}

/** O plano e o uso da clínica para um componente (`null` enquanto não chega, no legado ou sem leitura). */
export function usePlanoDaClinica(): PlanoDaClinica | null {
  const [plano, setPlano] = useState<PlanoDaClinica | null>(null);
  useEffect(() => assinarPlanoDaClinica(setPlano), []);
  return plano;
}
