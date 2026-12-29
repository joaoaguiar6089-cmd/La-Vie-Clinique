import React, { useState } from 'react';
import { X, Copy, Check, MessageCircle, Lock } from 'lucide-react';
import { ClinicProfile, Quote } from '../../types';
import { buildPublicLink } from '../../utils/publicLinks';
import { primeiroNomeDe } from '../../utils/agendamentoLink';
import { montarMensagem } from '../../utils/mensagensDoWhatsApp';
import { formatarTelefone } from '../../utils/formatters';

interface QuoteShareModalProps {
  quote: Quote | null;
  /** O endereço público decide a base do link; o texto da mensagem é o dos Ajustes. */
  clinic?: Pick<ClinicProfile, 'publicBaseUrl' | 'name' | 'mensagemDoOrcamento'>;
  onClose: () => void;
  /** Marca como enviado na primeira vez que o link sai daqui — o que trava a edição. */
  onCompartilhado: (quote: Quote) => void;
}

const montarLink = (quoteId: string, clinic?: Pick<ClinicProfile, 'publicBaseUrl'>): string =>
  buildPublicLink(clinic, { orcamento: quoteId });

const linkWhatsApp = (telefone: string | undefined, texto: string): string => {
  const digitos = (telefone || '').replace(/\D/g, '');
  if (!digitos) return `https://wa.me/?text=${encodeURIComponent(texto)}`;
  const numero = digitos.length >= 12 ? digitos : `55${digitos}`;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
};

export const QuoteShareModal: React.FC<QuoteShareModalProps> = ({
  quote,
  clinic,
  onClose,
  onCompartilhado,
}) => {
  const [copiado, setCopiado] = useState(false);

  if (!quote) return null;

  const link = montarLink(quote.id, clinic);
  const primeiraVez = quote.status === 'rascunho';
  const mensagem = montarMensagem('orcamento', clinic || {}, {
    nome: primeiroNomeDe(quote.pacienteNome),
    numero: quote.numero,
    clinica: clinic?.name || '',
    link,
  });

  const registrarEnvio = () => onCompartilhado(quote);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
      registrarEnvio();
    } catch {
      // Sem permissão de área de transferência: o link continua visível para copiar à mão
      setCopiado(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center sm:p-4 animate-veu">
      <div className="w-full sm:max-w-md max-h-[88vh] overflow-y-auto bg-surface rounded-t-2xl sm:rounded-card shadow-2xl sm:border sm:border-line animate-slideUpSheet sm:animate-none pb-area-segura sm:pb-0">
        <div className="bg-ink px-6 py-4 flex items-start justify-between">
          <div>
            <p className="text-label font-semibold uppercase tracking-widest text-brand">
              Compartilhar
            </p>
            <h2 className="text-lg text-white font-serif-luxury tabular-nums">
              Nº {quote.numero}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="text-white/60 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-xs text-gray-600 leading-relaxed">
            A cliente abre esse link no celular, sem login e sem instalar nada. O link é secreto:
            só quem recebe consegue abrir.
          </p>

          <div className="flex items-stretch gap-2">
            <input
              type="text"
              readOnly
              value={link}
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 glass-input px-3 py-2 rounded-sm text-xs text-gray-600 focus:outline-hidden"
            />
            <button
              type="button"
              onClick={copiar}
              className="px-3 bg-white/70 border border-line rounded-sm text-ink hover:bg-white transition-colors"
              aria-label="Copiar link"
            >
              {copiado ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
            </button>
          </div>

          <a
            href={linkWhatsApp(quote.pacienteContato, mensagem)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={registrarEnvio}
            className="w-full px-5 py-3 bg-brand text-white text-xs font-semibold uppercase tracking-widest rounded-sm hover:bg-brand-hover transition-colors flex items-center justify-center gap-2"
          >
            <MessageCircle className="w-4 h-4" />
            Enviar no WhatsApp
            {quote.pacienteContato ? ` · ${formatarTelefone(quote.pacienteContato)}` : ''}
          </a>

          {primeiraVez && (
            <div className="text-body leading-relaxed text-brand-hover bg-brand/10 border border-brand/25 rounded-sm px-3 py-2 flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {/* O texto precisa ser um único filho do flex, senão o <strong> vira outra coluna */}
              <span>
                Ao compartilhar, este orçamento passa de rascunho para <strong>enviado</strong> e
                não poderá mais ser editado — a partir daí, ajustes viram uma substituição.
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
