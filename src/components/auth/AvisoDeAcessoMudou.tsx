import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { lerAcessoDaPlataforma, type User } from '../../services/authService';
import { assinarMudancaDeAcesso } from '../../services/planoDaClinica';

/**
 * A função deste login mudou (ou o banco da clínica foi preparado para as funções) com o painel
 * aberto. O que a tela lê e mostra é decidido ao entrar, então só recarregando fica certo — e quem
 * escolhe a hora é a pessoa, que pode estar no meio de um formulário.
 */
export const AvisoDeAcessoMudou: React.FC<{ user: User }> = ({ user }) => {
  const [mudou, setMudou] = useState<'funcao' | 'base' | null>(null);
  const [atualizando, setAtualizando] = useState(false);

  useEffect(() => assinarMudancaDeAcesso(user.uid, setMudou), [user.uid]);

  if (!mudou) return null;

  const atualizar = async () => {
    setAtualizando(true);
    // O token novo primeiro: sem ele, a página recarregada ainda entraria com a função antiga.
    await lerAcessoDaPlataforma(user, true).catch(() => undefined);
    window.location.reload();
  };

  return (
    <div
      role="status"
      className="bg-brand-bg border-b border-brand/25 px-5 py-3 sm:px-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-body text-ink"
    >
      <span className="min-w-0">
        {mudou === 'funcao'
          ? 'A sua função na clínica mudou. Salve o que estiver fazendo e atualize a página.'
          : 'O sistema da clínica foi atualizado. Salve o que estiver fazendo e atualize a página.'}
      </span>
      <button
        type="button"
        onClick={atualizar}
        disabled={atualizando}
        className="h-11 px-5 shrink-0 rounded-full bg-ink text-white font-semibold flex items-center gap-2 disabled:opacity-60"
      >
        <RefreshCw className={`w-4 h-4 ${atualizando ? 'animate-spin' : ''}`} aria-hidden />
        Atualizar página
      </button>
    </div>
  );
};
