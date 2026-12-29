import React, { useMemo, useRef, useState } from 'react';
import { MapPin, Plus, RotateCcw } from 'lucide-react';
import type { ClinicProfile } from '../../types';
import { deslocarDias } from '../../utils/agenda';
import { hojeISO } from '../../utils/attendances';
import { mensagemDoLink } from '../../utils/agendamentoLink';
import {
  CampoDaMensagem,
  MENSAGENS,
  MODELO_MAX_CARACTERES,
  TIPOS_DE_MENSAGEM,
  TextosDoPerfil,
  TipoDeMensagem,
  camposDesconhecidos,
  linkDoGoogleMaps,
  montarMensagem,
  rotuloDoLink,
  usaCampo,
} from '../../utils/mensagensDoWhatsApp';
import { formatBRL } from '../../utils/formatters';
import { buildPublicLink } from '../../utils/publicLinks';
import { AvisoTinta, CampoTinta, Chip, INPUT_TINTA, RotuloTinta } from '../common/Tinta';

/**
 * Ajustes → Mensagens: os textos que a clínica manda pelo WhatsApp — a confirmação do agendamento,
 * a ficha de anamnese, o orçamento, o documento para aceite e o recibo.
 *
 * A prévia é montada pela mesma função do envio (`montarMensagem`), com uma cliente de exemplo: o
 * que aparece ali é o que chega. Nada é gravado até o "Salvar" da página.
 */

/** O negrito do WhatsApp: `*assim*`. */
const comNegrito = (texto: string): React.ReactNode[] =>
  texto
    .split(/(\*[^*\n]+\*)/)
    .map((parte, i) => (/^\*[^*\n]+\*$/.test(parte) ? <strong key={i}>{parte.slice(1, -1)}</strong> : parte));

/** A mensagem de exemplo, com os dados de uma cliente fictícia. */
const mensagemDeExemplo = (tipo: TipoDeMensagem, perfil: ClinicProfile): string => {
  const clinica = perfil.name || 'sua clínica';
  const nome = 'Maria';
  const procedimento = 'Limpeza de pele';
  switch (tipo) {
    case 'confirmacao':
      return mensagemDoLink(
        { ...perfil, name: clinica },
        { pacienteNome: nome, data: deslocarDias(hojeISO(), 1), hora: '14:30', procedimentoNome: procedimento },
        buildPublicLink(perfil, { agendamento: 'exemplo' })
      );
    case 'anamnese':
      return montarMensagem('anamnese', perfil, {
        nome,
        procedimento,
        profissional: perfil.professionals?.[0]?.name || 'profissional',
        clinica,
        link: buildPublicLink(perfil, { anamnese: 'exemplo' }),
      });
    case 'orcamento':
      return montarMensagem('orcamento', perfil, {
        nome,
        numero: `${hojeISO().slice(0, 4)}-0148`,
        clinica,
        link: buildPublicLink(perfil, { orcamento: 'exemplo' }),
      });
    case 'documento':
      return montarMensagem('documento', perfil, {
        nome,
        documento: 'Contrato de prestação de serviços',
        clinica,
        link: buildPublicLink(perfil, { documento: 'exemplo' }),
      });
    case 'recibo':
      return montarMensagem('recibo', perfil, {
        nome,
        valor: formatBRL(350),
        numero: `${hojeISO().slice(0, 4)}-0007`,
        clinica,
      });
  }
};

export const SecaoMensagens: React.FC<{
  perfil: ClinicProfile;
  onMudar: (campo: keyof TextosDoPerfil, texto: string) => void;
  /** Leva à seção Contato, onde se cola o link do Google Maps. */
  onIrParaContato: () => void;
}> = ({ perfil, onMudar, onIrParaContato }) => {
  const id = React.useId();
  const campoRef = useRef<HTMLTextAreaElement>(null);
  const [tipo, setTipo] = useState<TipoDeMensagem>('confirmacao');
  const { noPerfil, titulo, quando, padrao } = MENSAGENS[tipo];
  const campos: { campo: CampoDaMensagem; rotulo: string }[] = MENSAGENS[tipo].campos;
  const texto = perfil[noPerfil] ?? padrao;
  const modelo = texto.trim() ? texto : padrao;
  const mudar = (novo: string) => onMudar(noPerfil, novo);
  const linkDaMensagem = rotuloDoLink(tipo);
  const temMapa = !!linkDoGoogleMaps(perfil.googleMapsUrl);
  const desconhecidos = camposDesconhecidos(tipo, texto);

  const previa = useMemo(() => mensagemDeExemplo(tipo, perfil), [tipo, perfil]);

  /** Põe o campo onde está o cursor e devolve o cursor para logo depois dele. */
  const inserir = (campo: CampoDaMensagem) => {
    const area = campoRef.current;
    const inicio = area?.selectionStart ?? texto.length;
    const fim = area?.selectionEnd ?? texto.length;
    const marca = `{${campo}}`;
    const novo = texto.slice(0, inicio) + marca + texto.slice(fim);
    if (novo.length > MODELO_MAX_CARACTERES) return;
    mudar(novo);
    requestAnimationFrame(() => {
      area?.focus();
      area?.setSelectionRange(inicio + marca.length, inicio + marca.length);
    });
  };

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
      <section className="space-y-4 min-w-0">
        <div role="group" aria-label="Qual mensagem editar" className="flex flex-wrap gap-2">
          {TIPOS_DE_MENSAGEM.map((t) => (
            <Chip key={t} ativo={t === tipo} onClick={() => setTipo(t)}>
              {MENSAGENS[t].titulo}
            </Chip>
          ))}
        </div>
        <p className="text-[14px] text-ink-soft">{quando}</p>

        <CampoTinta rotulo={`Texto: ${titulo}`} htmlFor={id}>
          <textarea
            key={tipo}
            id={id}
            ref={campoRef}
            rows={11}
            value={texto}
            maxLength={MODELO_MAX_CARACTERES}
            onChange={(e) => mudar(e.target.value)}
            placeholder="Em branco, vai o texto padrão."
            className={`${INPUT_TINTA} resize-y leading-relaxed`}
          />
        </CampoTinta>

        <div>
          <RotuloTinta>Incluir no texto</RotuloTinta>
          <p className="text-[13px] text-ink-soft -mt-1 mb-2">
            O que está entre chaves é trocado pelo dado de cada cliente. Toque para pôr onde está o cursor.
          </p>
          <div className="flex flex-wrap gap-2">
            {campos.map(({ campo, rotulo }) => (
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
        {linkDaMensagem && !usaCampo(tipo, modelo, 'link') && (
          <AvisoTinta>
            O texto está sem o campo "{linkDaMensagem}". O link vai no fim da mensagem, porque é por ele que a cliente abre
            a página.
          </AvisoTinta>
        )}
        {/* O mapa é só da confirmação. */}
        {tipo !== 'confirmacao' ? null : !temMapa ? (
          <AvisoTinta icone={MapPin}>
            Falta o link do Google Maps da clínica; sem ele, a linha do mapa não vai.{' '}
            <button type="button" onClick={onIrParaContato} className="font-semibold underline underline-offset-2">
              Colar o link em Contato e endereço
            </button>
          </AvisoTinta>
        ) : (
          !usaCampo(tipo, modelo, 'maps') && (
            <AvisoTinta icone={MapPin}>
              O texto está sem o link do Google Maps, então ele não vai na mensagem.{' '}
              <button
                type="button"
                onClick={() => mudar(`${modelo.trimEnd()}\n\nLINK DO GOOGLE MAPS: {maps}`)}
                className="font-semibold underline underline-offset-2"
              >
                Pôr no fim do texto
              </button>
            </AvisoTinta>
          )
        )}

        {texto !== padrao && (
          <button
            type="button"
            onClick={() => mudar(padrao)}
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
