import React, { useEffect, useId, useState } from 'react';
import { CheckCircle2, Link2, Loader2 } from 'lucide-react';
import {
  mensagemDoErroDoEndereco,
  trocarEnderecoDaClinica,
  useEnderecoDaClinica,
} from '../../services/enderecoDaClinica';
import { motivoDoEnderecoInvalido, normalizarEnderecoDigitado } from '../../utils/enderecoNoLink';
import { AvisoTinta, BotaoPilula, CampoTinta, INPUT_TINTA } from '../common/Tinta';

/**
 * Configurações → o nome da clínica nos links que vão para a paciente: ficha de anamnese,
 * orçamento e confirmação do agendamento (`venusjk.ai.studio/<nome>?…`). Só na plataforma.
 *
 * O nome é único entre as clínicas; quem confere e grava é o servidor. A admin troca; o resto da
 * equipe só vê. Os links já enviados com um nome anterior continuam abrindo.
 */
export const NomeNosLinks: React.FC<{ ehAdmin: boolean; base: string }> = ({ ehAdmin, base }) => {
  const atual = useEnderecoDaClinica();
  const [rascunho, setRascunho] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);
  const id = useId();

  // O campo começa com o nome de agora (e acompanha, enquanto ninguém mexe nele).
  const [mexeu, setMexeu] = useState(false);
  useEffect(() => {
    if (!mexeu) setRascunho(atual || '');
  }, [atual, mexeu]);

  const host = (() => {
    try {
      const url = new URL(base);
      return `${url.host}${url.pathname}`.replace(/\/+$/, '');
    } catch {
      return base;
    }
  })();

  const limpo = rascunho.replace(/-+$/, '');
  const motivo = limpo ? motivoDoEnderecoInvalido(limpo) : 'precisa ter pelo menos 3 letras ou números';
  const mudou = !!limpo && limpo !== atual;

  const salvar = async () => {
    if (!mudou || motivo) return;
    setSalvando(true);
    setErro(null);
    setSalvo(false);
    try {
      const gravado = await trocarEnderecoDaClinica(limpo);
      setRascunho(gravado);
      setMexeu(false);
      setSalvo(true);
    } catch (e) {
      setErro(mensagemDoErroDoEndereco(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <section className="rounded-2xl bg-card border border-line p-4 sm:p-5 space-y-3">
      <h3 className="flex items-center gap-2 text-[16px] font-semibold text-ink">
        <Link2 className="w-[18px] h-[18px] shrink-0" />
        Nome da clínica nos links
      </h3>
      <p className="text-[14px] text-ink-soft leading-relaxed">
        É o que aparece no endereço da ficha de anamnese, do orçamento e da confirmação do agendamento que a cliente
        recebe. Pode ser o nome da clínica ou o seu — por exemplo, <strong className="whitespace-nowrap">dra-karoline</strong>.
      </p>

      {atual === null && !mexeu ? (
        <p className="flex items-center gap-2 text-[14px] text-ink-soft">
          <Loader2 className="w-4 h-4 animate-spin" /> Buscando o nome…
        </p>
      ) : ehAdmin ? (
        <>
          <CampoTinta
            rotulo="Nome no link"
            htmlFor={id}
            prefixo={<span className="text-[16px] font-medium text-muted whitespace-nowrap">{host}/</span>}
            erro={mexeu && rascunho && motivo ? `Este nome não serve: ele ${motivo}.` : undefined}
            ajuda="Letras sem acento, números e hífen. Os links já enviados com o nome anterior continuam abrindo."
          >
            <input
              id={id}
              value={rascunho}
              onChange={(e) => {
                setMexeu(true);
                setSalvo(false);
                setErro(null);
                setRascunho(normalizarEnderecoDigitado(e.target.value));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void salvar();
                }
              }}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="nome-da-clinica"
              className={INPUT_TINTA}
            />
          </CampoTinta>
          <div className="flex flex-wrap items-center gap-3">
            <BotaoPilula onClick={() => void salvar()} disabled={!mudou || !!motivo || salvando}>
              {salvando ? 'Salvando…' : 'Salvar nome'}
            </BotaoPilula>
            {salvo && (
              <span className="flex items-center gap-1.5 text-[14px] font-medium text-ok">
                <CheckCircle2 className="w-4 h-4" /> Salvo. Os próximos links já saem com ele.
              </span>
            )}
          </div>
          {erro && <AvisoTinta tom="erro">{erro}</AvisoTinta>}
        </>
      ) : (
        <p className="text-[14px] text-ink">
          <strong>
            {host}/{atual}
          </strong>
          <span className="block text-ink-soft mt-1">Só a administradora da clínica troca este nome.</span>
        </p>
      )}

      {atual && (
        <p className="text-[13px] text-ink-soft break-all">
          Exemplo de link: {host}/{atual}?anamnese=…
        </p>
      )}
    </section>
  );
};
