import React, { useMemo, useRef } from 'react';
import { MapPin, Plus, RotateCcw } from 'lucide-react';
import type { ClinicProfile } from '../../types';
import { deslocarDias } from '../../utils/agenda';
import { hojeISO } from '../../utils/attendances';
import { mensagemDoLink } from '../../utils/agendamentoLink';
import {
  CAMPOS_DA_MENSAGEM,
  CampoDaMensagem,
  MENSAGEM_DE_CONFIRMACAO_PADRAO,
  MODELO_MAX_CARACTERES,
  camposDesconhecidos,
  linkDoGoogleMaps,
  usaCampo,
} from '../../utils/mensagemDeConfirmacao';
import { buildPublicLink } from '../../utils/publicLinks';
import { AvisoTinta, CampoTinta, INPUT_TINTA, RotuloTinta } from '../common/Tinta';

/**
 * Ajustes → Mensagens: o texto que acompanha o link de confirmação do agendamento no WhatsApp.
 *
 * A prévia é montada pela mesma função do envio (`mensagemDoLink`), com uma cliente de exemplo: o
 * que aparece ali é o que chega. Nada é gravado até o "Salvar" da página.
 */

/** O negrito do WhatsApp: `*assim*`. */
const comNegrito = (texto: string): React.ReactNode[] =>
  texto
    .split(/(\*[^*\n]+\*)/)
    .map((parte, i) => (/^\*[^*\n]+\*$/.test(parte) ? <strong key={i}>{parte.slice(1, -1)}</strong> : parte));

export const SecaoMensagens: React.FC<{
  perfil: ClinicProfile;
  onMudar: (texto: string) => void;
  /** Leva à seção Contato, onde se cola o link do Google Maps. */
  onIrParaContato: () => void;
}> = ({ perfil, onMudar, onIrParaContato }) => {
  const id = React.useId();
  const campoRef = useRef<HTMLTextAreaElement>(null);
  const texto = perfil.mensagemDeConfirmacao ?? MENSAGEM_DE_CONFIRMACAO_PADRAO;
  const modelo = texto.trim() ? texto : MENSAGEM_DE_CONFIRMACAO_PADRAO;
  const temMapa = !!linkDoGoogleMaps(perfil.googleMapsUrl);
  const desconhecidos = camposDesconhecidos(texto);

  const previa = useMemo(
    () =>
      mensagemDoLink(
        { ...perfil, name: perfil.name || 'sua clínica' },
        {
          pacienteNome: 'Maria',
          data: deslocarDias(hojeISO(), 1),
          hora: '14:30',
          procedimentoNome: 'Limpeza de pele',
        },
        buildPublicLink(perfil, { agendamento: 'exemplo' })
      ),
    [perfil]
  );

  /** Põe o campo onde está o cursor e devolve o cursor para logo depois dele. */
  const inserir = (campo: CampoDaMensagem) => {
    const area = campoRef.current;
    const inicio = area?.selectionStart ?? texto.length;
    const fim = area?.selectionEnd ?? texto.length;
    const marca = `{${campo}}`;
    const novo = texto.slice(0, inicio) + marca + texto.slice(fim);
    if (novo.length > MODELO_MAX_CARACTERES) return;
    onMudar(novo);
    requestAnimationFrame(() => {
      area?.focus();
      area?.setSelectionRange(inicio + marca.length, inicio + marca.length);
    });
  };

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
      <section className="space-y-4 min-w-0">
        <p className="text-[14px] text-ink-soft">
          É a mensagem que abre no WhatsApp da cliente quando você envia a confirmação do agendamento.
        </p>

        <CampoTinta rotulo="Mensagem de confirmação do agendamento" htmlFor={id}>
          <textarea
            id={id}
            ref={campoRef}
            rows={11}
            value={texto}
            maxLength={MODELO_MAX_CARACTERES}
            onChange={(e) => onMudar(e.target.value)}
            placeholder="Em branco, vai o texto padrão."
            className={`${INPUT_TINTA} resize-y leading-relaxed`}
          />
        </CampoTinta>

        <div>
          <RotuloTinta>Incluir no texto</RotuloTinta>
          <p className="text-[13px] text-ink-soft -mt-1 mb-2">
            O que está entre chaves é trocado pelo dado de cada agendamento. Toque para pôr onde está o cursor.
          </p>
          <div className="flex flex-wrap gap-2">
            {CAMPOS_DA_MENSAGEM.map(({ campo, rotulo }) => (
              <button
                key={campo}
                type="button"
                onClick={() => inserir(campo)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-ink/15 text-[13px] font-semibold text-ink hover:border-ink/40 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                {rotulo}
              </button>
            ))}
          </div>
        </div>

        {desconhecidos.length > 0 && (
          <AvisoTinta tom="alerta">
            {desconhecidos.join(', ')} não é um campo e vai escrito assim para a cliente. Use os botões acima.
          </AvisoTinta>
        )}
        {!usaCampo(modelo, 'link') && (
          <AvisoTinta>
            O texto está sem o link de confirmação. Ele vai no fim da mensagem, porque é por ele que a cliente responde.
          </AvisoTinta>
        )}
        {!temMapa ? (
          <AvisoTinta icone={MapPin}>
            Falta o link do Google Maps da clínica; sem ele, a linha do mapa não vai.{' '}
            <button type="button" onClick={onIrParaContato} className="font-semibold underline underline-offset-2">
              Colar o link em Contato e endereço
            </button>
          </AvisoTinta>
        ) : (
          !usaCampo(modelo, 'maps') && (
            <AvisoTinta icone={MapPin}>
              O texto está sem o link do Google Maps, então ele não vai na mensagem.{' '}
              <button
                type="button"
                onClick={() => onMudar(`${modelo.trimEnd()}\n\nLINK DO GOOGLE MAPS: {maps}`)}
                className="font-semibold underline underline-offset-2"
              >
                Pôr no fim do texto
              </button>
            </AvisoTinta>
          )
        )}

        {texto !== MENSAGEM_DE_CONFIRMACAO_PADRAO && (
          <button
            type="button"
            onClick={() => onMudar(MENSAGEM_DE_CONFIRMACAO_PADRAO)}
            className="inline-flex items-center gap-1.5 min-h-[44px] text-[14px] font-semibold text-muted hover:text-ink transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Voltar ao texto padrão
          </button>
        )}
      </section>

      <section className="min-w-0 xl:sticky xl:top-6">
        <RotuloTinta>Como a cliente recebe</RotuloTinta>
        <div className="rounded-2xl border border-line bg-line-soft p-4">
          <div
            data-previa-da-mensagem
            className="rounded-2xl rounded-tr-md bg-[#DCF3D0] px-3.5 py-3 text-[14px] leading-relaxed text-ink whitespace-pre-wrap [overflow-wrap:anywhere]"
          >
            {comNegrito(previa)}
          </div>
        </div>
        <p className="mt-2 text-[13px] text-ink-soft">
          Exemplo com uma cliente fictícia. Para negrito, escreva *entre asteriscos*.
        </p>
      </section>
    </div>
  );
};
