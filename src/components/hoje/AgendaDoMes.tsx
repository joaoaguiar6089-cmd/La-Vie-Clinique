import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { Attendance, ClinicProfile } from '../../types';
import { DataISO, ehRealizado, nomeDosProcedimentos } from '../../utils/attendances';
import { deslocarMeses, diasDoMesDe, expedienteDoDia, instanteNoDia } from '../../utils/agenda';

/**
 * O calendário grande da tela Hoje — o mês inteiro da agenda, feito para ficar aberto na recepção.
 *
 * Cada dia mostra os horários que cabem nele ("09:30 Maria S."); o dia inteiro aparece numa prévia
 * ao parar o mouse sobre ele (horário, cliente, procedimento e situação). Tocar no dia abre a
 * agenda naquele dia; tocar num horário — na célula ou na prévia — abre a agenda já nele.
 *
 * O painel é branco e opaco, e não de vidro como os outros da tela: sobre o bege do relevo é o
 * branco que dá contraste aos números. Cor, só nos pontos da situação; o dia de hoje se marca com
 * o contorno preto e um risco embaixo do número, sem preenchimento.
 *
 * Tudo sai dos atendimentos que o `App` já assina: nenhuma leitura nova.
 */

interface AgendaDoMesProps {
  atendimentos: Attendance[];
  clinic: ClinicProfile;
  hoje: DataISO;
  onAbrirDia: (data: DataISO) => void;
  onAbrirAtendimento: (a: Attendance) => void;
  onAbrirAgenda: () => void;
}

type Tom = 'ok' | 'warn' | 'danger' | 'brand' | 'neutro';

/** Em que pé está o horário — a cor do ponto e o selo da prévia. */
const situacaoDe = (a: Attendance): { rotulo: string; tom: Tom } => {
  if (a.status === 'faltou') return { rotulo: 'Faltou', tom: 'danger' };
  if (ehRealizado(a)) return { rotulo: 'Compareceu', tom: 'neutro' };
  if (a.avisoAusenciaEm) return { rotulo: 'Avisou que não vem', tom: 'warn' };
  if (a.pedidoRemarcacao) return { rotulo: 'Pediu outro horário', tom: 'warn' };
  if (a.confirmadoEm) return { rotulo: 'Confirmado', tom: 'ok' };
  return { rotulo: 'A confirmar', tom: 'brand' };
};

const PONTO: Record<Tom, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  brand: 'bg-brand',
  neutro: 'bg-ink/30',
};

const SELO: Record<Tom, string> = {
  ok: 'bg-ok-bg text-ok border-ok-line',
  warn: 'bg-warn-bg text-warn border-warn-line',
  danger: 'bg-danger-bg text-danger border-danger-line',
  brand: 'bg-brand-bg text-brand-deep border-brand/25',
  neutro: 'bg-surface-2 text-ink-soft border-line',
};

const LEGENDA: { tom: Tom; rotulo: string }[] = [
  { tom: 'brand', rotulo: 'A confirmar' },
  { tom: 'ok', rotulo: 'Confirmado' },
  { tom: 'warn', rotulo: 'Aviso da cliente' },
  { tom: 'danger', rotulo: 'Faltou' },
  { tom: 'neutro', rotulo: 'Compareceu' },
];

const SEMANA_CURTA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** "Maria S." — cabe na célula e ainda separa duas Marias no mesmo dia. */
const nomeCurto = (nome: string): string => {
  const partes = (nome || '').trim().split(/\s+/).filter(Boolean);
  if (partes.length <= 1) return partes[0] || '';
  return `${partes[0]} ${partes[partes.length - 1][0]}.`;
};

const aoMeioDia = (data: DataISO) => new Date(`${data}T12:00:00`);

const dataLonga = (data: DataISO) =>
  aoMeioDia(data).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Altura de cada linha de horário na célula, com o respiro até a seguinte — ver `cabem`. */
const ALTURA_DO_HORARIO = 21;
/** O respiro entre o número do dia e o primeiro horário. */
const RESPIRO_DO_TOPO = 6;

const SETA =
  'w-10 h-10 shrink-0 rounded-full border border-line text-ink flex items-center justify-center hover:bg-surface-2 active:bg-surface-2 transition-colors';

const VOLTAR_A_HOJE =
  'items-center h-10 px-4 shrink-0 rounded-full border border-ink text-ink text-[14px] font-semibold whitespace-nowrap hover:bg-surface-2 active:bg-surface-2 transition-colors animate-fadeIn';

export const AgendaDoMes: React.FC<AgendaDoMesProps> = ({
  atendimentos,
  clinic,
  hoje,
  onAbrirDia,
  onAbrirAtendimento,
  onAbrirAgenda,
}) => {
  /**
   * Quantos meses a partir do mês de hoje — e não a data mostrada: deixada aberta na recepção, a
   * tela vira o mês sozinha à meia-noite do dia 1º, em vez de ficar presa no mês em que abriu.
   */
  const [deslocamento, setDeslocamento] = useState(0);
  const referencia = deslocarMeses(`${hoje.slice(0, 7)}-01`, deslocamento);
  const mesDaReferencia = referencia.slice(0, 7);

  const dias = useMemo(() => diasDoMesDe(referencia), [referencia]);
  const semanas = Math.ceil(dias.length / 7);

  const doDia = (lista: Attendance[]) =>
    lista.sort((a, b) => instanteNoDia(a) - instanteNoDia(b));

  /** Os horários de cada dia da grade, em ordem. O remarcado sai: aquele horário foi devolvido. */
  const porDia = useMemo(() => {
    const inicio = dias[0];
    const fim = dias[dias.length - 1];
    const mapa = new Map<DataISO, Attendance[]>();
    atendimentos.forEach((a) => {
      if (!a.data || a.status === 'remarcado' || a.data < inicio || a.data > fim) return;
      const lista = mapa.get(a.data);
      if (lista) lista.push(a);
      else mapa.set(a.data, [a]);
    });
    mapa.forEach(doDia);
    return mapa;
  }, [atendimentos, dias]);

  // "Novembro 2026" — o ano vem sempre: na parede da recepção ninguém confere em que ano está.
  const nomeDoMes = aoMeioDia(referencia).toLocaleDateString('pt-BR', { month: 'long' });
  const ano = referencia.slice(0, 4);
  const noMesAtual = deslocamento === 0;

  /**
   * Quantos horários cabem numa célula. A altura das células muda com a janela (no computador o
   * calendário ocupa a tela), então ela é medida: mostrar um horário cortado ao meio seria pior
   * do que mostrar "+2".
   */
  const gradeRef = useRef<HTMLDivElement>(null);
  const [cabem, setCabem] = useState(2);
  useLayoutEffect(() => {
    const grade = gradeRef.current;
    if (!grade) return;
    const medir = () => {
      const celula = grade.querySelector<HTMLElement>('[data-celula]');
      const topo = celula?.querySelector<HTMLElement>('[data-topo]');
      if (!celula || !topo) return;
      const livre =
        celula.clientHeight -
        parseFloat(getComputedStyle(celula).paddingBottom || '0') -
        (topo.offsetTop + topo.offsetHeight) -
        RESPIRO_DO_TOPO;
      // A última linha não precisa do respiro de baixo.
      setCabem(Math.max(0, Math.floor((livre + 2) / ALTURA_DO_HORARIO)));
    };
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(medir);
    observador.observe(grade);
    return () => observador.disconnect();
  }, [referencia]);

  return (
    <section
      aria-labelledby="hoje-agenda-titulo"
      className="painel-do-calendario relative z-10 rounded-[26px] lg:rounded-[34px] p-3 pb-4 sm:p-5 lg:px-6 flex flex-col lg:h-[calc(100dvh-244px)] lg:min-h-[580px]"
    >
      {/* Cabeçalho. No celular as setas ficam nas pontas e o mês no meio; do tablet em diante elas
          vêm juntas, antes do mês. Nos dois, a seta não sai do lugar quando o nome do mês muda de
          tamanho — dá para tocar várias vezes seguidas. */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1 md:flex-none flex items-center justify-between sm:justify-start sm:gap-2">
          <button
            type="button"
            onClick={() => setDeslocamento((d) => d - 1)}
            aria-label="Mês anterior"
            className={SETA}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h2
            id="hoje-agenda-titulo"
            className="min-w-0 sm:order-last sm:ml-2 font-marca text-[18px] sm:text-[22px] lg:text-[28px] leading-none text-ink whitespace-nowrap"
          >
            <span className="capitalize">{nomeDoMes}</span>{' '}
            <span className="text-muted">{ano}</span>
          </h2>
          <button
            type="button"
            onClick={() => setDeslocamento((d) => d + 1)}
            aria-label="Próximo mês"
            className={SETA}
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="hidden sm:flex shrink-0 items-center gap-2">
          {!noMesAtual && (
            <button
              type="button"
              onClick={() => setDeslocamento(0)}
              className={`hidden md:inline-flex ${VOLTAR_A_HOJE}`}
            >
              Voltar a hoje
            </button>
          )}
          <button
            type="button"
            onClick={onAbrirAgenda}
            className="inline-flex items-center gap-2 h-10 px-4 shrink-0 rounded-full bg-ink text-cream text-[14px] font-semibold whitespace-nowrap hover:bg-black transition-colors"
          >
            Abrir agenda
            <ArrowRight className="w-4 h-4" aria-hidden />
          </button>
        </div>
      </div>

      {/* Dias da semana */}
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5 lg:gap-2 mt-4 mb-2 lg:mt-5" aria-hidden>
        {SEMANA.map((d, i) => (
          <span
            key={i}
            className="text-center text-[12px] lg:text-[13px] font-semibold uppercase sm:tracking-[.12em] text-muted"
          >
            <span className="sm:hidden">{SEMANA_CURTA[i]}</span>
            <span className="hidden sm:inline">{d}</span>
          </span>
        ))}
      </div>

      {/* A grade. No computador as semanas dividem a altura do painel; abaixo disso cada linha tem
          uma altura mínima e o painel cresce com ela. */}
      <div
        key={referencia}
        ref={gradeRef}
        role="group"
        aria-label={`Agenda de ${nomeDoMes} de ${ano}`}
        style={{ '--semanas': semanas } as React.CSSProperties}
        className="animate-fadeIn grid grid-cols-7 gap-1 sm:gap-1.5 lg:gap-2 auto-rows-[minmax(52px,auto)] sm:auto-rows-[minmax(104px,auto)] lg:flex-1 lg:min-h-0 lg:[grid-template-rows:repeat(var(--semanas),minmax(0,1fr))]"
      >
        {dias.map((dia, indice) => {
          const doMes = dia.slice(0, 7) === mesDaReferencia;
          const ehHoje = dia === hoje;
          const passou = dia < hoje;
          const fechado = !expedienteDoDia(clinic, dia);
          const lista = porDia.get(dia) || [];
          const total = lista.length;
          // Os que não cabem viram um "+N" na ponta da última linha (sem gastar uma linha só com ele).
          const mostrados = lista.slice(0, cabem);
          const resto = total - mostrados.length;

          const coluna = indice % 7;
          const linha = Math.floor(indice / 7);
          const horizontal =
            coluna <= 1 ? 'left-0' : coluna >= 5 ? 'right-0' : 'left-1/2 -translate-x-1/2';
          const vertical = linha >= semanas - 2 ? 'bottom-full pb-2' : 'top-full pt-2';

          // No celular os dias são só números sobre o branco: 42 caixinhas numa tela estreita viram
          // ruído. Do tablet em diante a linha fina volta, porque ali o dia guarda uma lista.
          const caixa = ehHoje
            ? 'border-ink shadow-[inset_0_0_0_.5px_var(--color-ink)]'
            : doMes
            ? 'border-transparent sm:border-line hover:border-ink/35 active:border-ink/35'
            : 'border-transparent sm:border-line-soft hover:border-ink/35 active:border-ink/35';
          // Três níveis e nada mais: hoje, o mês, e o que recua (dia fechado ou de outro mês).
          const corDoNumero = ehHoje
            ? 'font-bold text-ink'
            : !doMes
            ? 'font-medium text-gray-300'
            : fechado
            ? 'font-semibold text-muted'
            : 'font-semibold text-ink';

          const rotuloDoDia = `${dataLonga(dia)}${ehHoje ? ', hoje' : ''}${
            total ? `, ${total} ${total === 1 ? 'atendimento' : 'atendimentos'}` : ', sem atendimento'
          }${fechado && doMes ? ', clínica fechada' : ''}`;

          return (
            <div
              key={dia}
              data-celula
              className={`dia-do-calendario group relative min-w-0 flex flex-col rounded-xl sm:rounded-2xl border px-1 pt-2 pb-1.5 sm:p-2 lg:p-2.5 transition-colors duration-150 hover:z-20 focus-within:z-20 ${caixa}`}
            >
              {/* O dia inteiro é o botão que abre a agenda nele; os horários sobem por cima dele. */}
              <button
                type="button"
                onClick={() => onAbrirDia(dia)}
                aria-label={rotuloDoDia}
                aria-current={ehHoje ? 'date' : undefined}
                className="absolute inset-0 rounded-[inherit] focus-visible:outline-2 focus-visible:outline-brand focus-visible:outline-offset-2"
              />

              {/* O número tem posição própria (por causa do risco) e ficaria por cima do botão do dia:
                  `pointer-events-none` deixa o toque nele passar. */}
              <div data-topo className="pointer-events-none flex items-center justify-center sm:justify-between gap-1 h-5">
                <span
                  className={`relative leading-none text-[16px] sm:text-[17px] lg:text-[19px] ${corDoNumero}`}
                >
                  {Number(dia.slice(8, 10))}
                  {ehHoje && (
                    <span aria-hidden className="absolute inset-x-0 -bottom-1 h-0.5 rounded-full bg-ink" />
                  )}
                </span>
                {total > 0 && (
                  <span
                    className={`hidden sm:inline text-[12px] font-semibold tabular-nums ${doMes ? 'text-muted' : 'text-gray-400'}`}
                  >
                    {total}
                  </span>
                )}
              </div>

              {/* Celular: um ponto por horário, até três. */}
              {total > 0 && (
                <span className="sm:hidden mt-auto mx-auto flex gap-[3px]" aria-hidden>
                  {lista.slice(0, 3).map((a) => (
                    <span key={a.id} className={`w-1.5 h-1.5 rounded-full ${PONTO[situacaoDe(a).tom]}`} />
                  ))}
                </span>
              )}

              {/* Do tablet em diante: os horários que cabem, cada um abrindo a agenda nele. */}
              {total > 0 && cabem > 0 && (
                <ul className="hidden sm:flex mt-1.5 flex-col gap-px min-h-0 overflow-hidden -mx-1">
                  {mostrados.map((a, i) => {
                    const { tom, rotulo } = situacaoDe(a);
                    const ultimo = i === mostrados.length - 1;
                    return (
                      <li key={a.id} className="min-w-0 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onAbrirAtendimento(a)}
                          aria-label={`${a.hora || 'Sem horário'} — ${a.pacienteNome}, ${nomeDosProcedimentos(a)} (${rotulo.toLowerCase()})`}
                          className={`relative z-10 min-w-0 flex-1 h-5 flex items-center gap-1.5 px-1 rounded-md text-[12.5px] lg:text-[13px] leading-none text-left transition-colors hover:bg-surface-2 ${
                            tom === 'danger'
                              ? 'line-through decoration-1 text-muted'
                              : passou || !doMes
                              ? 'text-ink-soft'
                              : 'text-ink'
                          }`}
                        >
                          <span aria-hidden className={`w-1.5 h-1.5 rounded-full shrink-0 ${PONTO[tom]}`} />
                          {a.hora && <span className="font-bold tabular-nums shrink-0">{a.hora}</span>}
                          {/* Abaixo de 1280px a célula só tem lugar para a hora; o nome fica na prévia. */}
                          <span className="hidden xl:inline truncate">{nomeCurto(a.pacienteNome)}</span>
                        </button>
                        {ultimo && resto > 0 && (
                          <span
                            title={`Mais ${resto} ${resto === 1 ? 'horário' : 'horários'} neste dia`}
                            className="shrink-0 pr-1 text-[12px] font-bold tabular-nums text-ink-soft"
                          >
                            +{resto}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* A prévia do dia, ao parar o mouse. */}
              {total > 0 && (
                <div className={`previa-do-dia hidden sm:block absolute z-30 w-[320px] ${horizontal} ${vertical}`}>
                  <div className="rounded-2xl bg-[#FFFCF7] text-ink border border-white shadow-[0_26px_60px_-22px_rgba(60,40,20,.5),0_0_0_1px_rgba(110,73,36,.08)] overflow-hidden">
                    <div className="px-4 pt-3.5 pb-2.5 border-b border-ink/8 flex items-baseline justify-between gap-3">
                      <p className="text-[15px] font-bold first-letter:uppercase">{dataLonga(dia)}</p>
                      <span className="shrink-0 text-[13px] font-semibold text-brand-deep tabular-nums">
                        {total} {total === 1 ? 'horário' : 'horários'}
                      </span>
                    </div>
                    <ul className="max-h-[300px] overflow-y-auto overscroll-contain py-1">
                      {lista.map((a) => {
                        const { tom, rotulo } = situacaoDe(a);
                        return (
                          <li key={a.id}>
                            <button
                              type="button"
                              onClick={() => onAbrirAtendimento(a)}
                              className="w-full text-left px-4 py-2.5 flex gap-3 hover:bg-brand-bg/80 focus-visible:bg-brand-bg/80 focus-visible:outline-none transition-colors"
                            >
                              <span className="w-12 shrink-0 pt-px text-[15px] font-bold tabular-nums">
                                {a.hora || '—'}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span
                                  className={`block text-[15px] font-semibold truncate ${
                                    tom === 'danger' ? 'line-through decoration-1 text-ink-soft' : ''
                                  }`}
                                >
                                  {a.pacienteNome}
                                </span>
                                <span className="block text-[13px] text-ink-soft truncate">
                                  {nomeDosProcedimentos(a)}
                                </span>
                                <span className="mt-1 flex items-center gap-1.5 min-w-0">
                                  <span
                                    className={`shrink-0 inline-flex items-center h-5 px-1.5 rounded-md border text-[11px] font-bold uppercase tracking-wider ${SELO[tom]}`}
                                  >
                                    {rotulo}
                                  </span>
                                  {a.profissionalNome && (
                                    <span className="text-[12px] text-muted truncate">{a.profissionalNome}</span>
                                  )}
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    <button
                      type="button"
                      onClick={() => onAbrirDia(dia)}
                      className="w-full px-4 py-2.5 border-t border-ink/8 flex items-center justify-between text-[13px] font-semibold text-brand-deep hover:bg-brand-bg/70 transition-colors"
                    >
                      Abrir o dia na agenda
                      <ArrowRight className="w-4 h-4" aria-hidden />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Legenda das cores — só onde os horários aparecem por escrito. */}
      <ul className="hidden sm:flex flex-wrap items-center gap-x-4 gap-y-1 mt-2.5 px-1 text-[13px] leading-5 text-ink-soft">
        {LEGENDA.map(({ tom, rotulo }) => (
          <li key={tom} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`w-2 h-2 rounded-full ${PONTO[tom]}`} />
            {rotulo}
          </li>
        ))}
        <li className="hidden lg:inline ml-auto text-muted">Pare o mouse num dia para ver os horários</li>
      </ul>

      {/* No celular o "Voltar a hoje" vem embaixo da grade: em cima ele pediria uma faixa vazia o
          tempo todo, ou empurraria os dias ao trocar de mês. */}
      {!noMesAtual && (
        <button
          type="button"
          onClick={() => setDeslocamento(0)}
          className={`inline-flex md:hidden self-center mt-3 ${VOLTAR_A_HOJE}`}
        >
          Voltar a hoje
        </button>
      )}
    </section>
  );
};
