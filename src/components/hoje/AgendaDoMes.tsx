import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Attendance, ClinicProfile } from '../../types';
import { DataISO, ehRealizado, nomeDosProcedimentos } from '../../utils/attendances';
import { deslocarMeses, diasDoMesDe, expedienteDoDia, instanteNoDia } from '../../utils/agenda';
import { useVoltarFecha } from '../../hooks/useVoltarFecha';

/**
 * O calendário grande da tela Hoje — o mês inteiro da agenda, feito para ficar aberto na recepção.
 *
 * Cada dia mostra os horários que cabem nele ("09:30 Maria S."); o dia inteiro aparece numa prévia
 * ao parar o mouse sobre ele (horário, cliente, procedimento e situação). Clicar no dia abre a
 * agenda naquele dia; clicar num horário — na célula ou na prévia — abre a agenda já nele.
 *
 * No celular não há mouse para parar: tocar num dia com atendimento abre a mesma prévia num quadro
 * ao lado dele, e é o botão do quadro que leva à agenda. O dia vazio, que não tem o que resumir,
 * continua abrindo a agenda direto.
 *
 * O painel é branco e opaco, e não de vidro como os outros da tela: sobre o bege do relevo é o
 * branco que dá contraste aos números. Cor, só nos pontos da situação. O contorno preto é o dia
 * selecionado (o de hoje, ou o do quadro aberto no celular) e o risco embaixo do número é sempre
 * hoje, sem preenchimento.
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

const quantosHorarios = (n: number) => `${n} ${n === 1 ? 'horário' : 'horários'}`;

/** Os atendimentos do dia, por extenso — o miolo da prévia do mouse e do quadro do celular. */
const ListaDoDia: React.FC<{
  lista: Attendance[];
  onAbrirAtendimento: (a: Attendance) => void;
  className?: string;
}> = ({ lista, onAbrirAtendimento, className = '' }) => (
  <ul data-lista className={`overflow-y-auto overscroll-contain py-1 ${className}`}>
    {lista.map((a) => {
      const { tom, rotulo } = situacaoDe(a);
      return (
        <li key={a.id}>
          <button
            type="button"
            onClick={() => onAbrirAtendimento(a)}
            className="w-full text-left px-4 py-2.5 flex gap-3 hover:bg-brand-bg/80 active:bg-brand-bg/80 focus-visible:bg-brand-bg/80 focus-visible:outline-none transition-colors"
          >
            <span className="w-12 shrink-0 pt-px text-[15px] font-bold tabular-nums">{a.hora || '—'}</span>
            <span className="min-w-0 flex-1">
              <span
                className={`block text-[15px] font-semibold truncate ${
                  tom === 'danger' ? 'line-through decoration-1 text-ink-soft' : ''
                }`}
              >
                {a.pacienteNome}
              </span>
              <span className="block text-[13px] text-ink-soft truncate">{nomeDosProcedimentos(a)}</span>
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
);

/**
 * Onde tocar no dia abre o quadro, e não a agenda: sem mouse (celular e tablet) ou em tela estreita,
 * em que a prévia não existe. Lido na hora do toque, então vale também para o celular deitado.
 */
const semPrevia = () => window.matchMedia('(hover: none), (max-width: 639px)').matches;

const LARGURA_DO_QUADRO = 320;
/** Passa disso, a lista rola por dentro: é um resumo, não uma tela. */
const ALTURA_MAXIMA_DO_QUADRO = 420;
/** Menor que isso não cabe nem um horário inteiro; aí é melhor rolar a página. */
const ALTURA_MINIMA_DO_QUADRO = 240;
/** Entre o quadro e o dia — onde fica o bico. */
const FOLGA_DO_QUADRO = 10;
/** Do quadro até a borda da tela ou a barra de baixo. */
const MARGEM_DO_QUADRO = 8;

/**
 * O quadro do dia no celular — a prévia do computador, aberta pelo toque.
 *
 * Abre embaixo do dia ou, se ali não couber, em cima, com um bico apontando para ele. Fica preso à
 * grade (e não à tela), então rola junto com o calendário. Remontado a cada dia (`key`).
 */
const QuadroDoDia: React.FC<{
  dia: DataISO;
  lista: Attendance[];
  grade: { current: HTMLDivElement | null };
  onFechar: () => void;
  onAbrirDia: (data: DataISO) => void;
  onAbrirAtendimento: (a: Attendance) => void;
}> = ({ dia, lista, grade, onFechar, onAbrirDia, onAbrirAtendimento }) => {
  const quadroRef = useRef<HTMLDivElement>(null);
  const [lugar, setLugar] = useState<{
    esquerda: number;
    largura: number;
    bico: number;
    altura: number;
    embaixo: boolean;
    distancia: number;
  } | null>(null);

  useLayoutEffect(() => {
    const quadro = quadroRef.current;
    const miolo = quadro?.querySelector<HTMLElement>('[data-lista]');
    const celula = grade.current?.querySelector(`[data-celula="${dia}"]`) as HTMLElement | null;
    if (!grade.current || !quadro || !miolo || !celula) return;

    const larguraDaGrade = grade.current.clientWidth;
    const largura = Math.min(LARGURA_DO_QUADRO, larguraDaGrade);
    const centro = celula.offsetLeft + celula.offsetWidth / 2;
    const esquerda = Math.min(Math.max(centro - largura / 2, 0), larguraDaGrade - largura);

    const natural = Math.min(
      quadro.offsetHeight - miolo.clientHeight + miolo.scrollHeight,
      ALTURA_MAXIMA_DO_QUADRO
    );
    const naTela = celula.getBoundingClientRect();
    // A barra de baixo é medida, e não uma constante: no iPhone ela sobe com a faixa do gesto, e do
    // tablet em diante nem aparece.
    const barra = document.querySelector('[data-barra-inferior]')?.getBoundingClientRect();
    const fimDaTela = barra?.height ? barra.top : window.innerHeight;
    const abaixo = fimDaTela - MARGEM_DO_QUADRO - naTela.bottom - FOLGA_DO_QUADRO;
    const acima = naTela.top - MARGEM_DO_QUADRO - FOLGA_DO_QUADRO;
    const embaixo = natural <= abaixo || abaixo >= acima || acima < ALTURA_MINIMA_DO_QUADRO;

    setLugar({
      esquerda,
      largura,
      bico: centro - esquerda,
      altura: Math.min(
        ALTURA_MAXIMA_DO_QUADRO,
        Math.max(embaixo ? abaixo : acima, ALTURA_MINIMA_DO_QUADRO)
      ),
      embaixo,
      distancia:
        FOLGA_DO_QUADRO +
        (embaixo
          ? celula.offsetTop + celula.offsetHeight
          : grade.current.clientHeight - celula.offsetTop),
    });
  }, [dia, grade, lista.length]);

  // O foco entra no quadro para o leitor de tela seguir para dentro dele.
  useEffect(() => {
    quadroRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const larguraInicial = window.innerWidth;
    const noTeclado = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFechar();
    };
    // Só a largura: no iPhone a altura muda sozinha, com a barra do navegador que recolhe ao rolar.
    const aoGirar = () => {
      if (window.innerWidth !== larguraInicial) onFechar();
    };
    window.addEventListener('keydown', noTeclado);
    window.addEventListener('resize', aoGirar);
    return () => {
      window.removeEventListener('keydown', noTeclado);
      window.removeEventListener('resize', aoGirar);
    };
  }, [onFechar]);

  return (
    <div
      className="absolute z-30"
      style={
        lugar
          ? {
              left: lugar.esquerda,
              width: lugar.largura,
              [lugar.embaixo ? 'top' : 'bottom']: lugar.distancia,
            }
          : { left: 0, top: 0, width: `min(100%, ${LARGURA_DO_QUADRO}px)`, visibility: 'hidden' }
      }
    >
      <div
        ref={quadroRef}
        role="dialog"
        aria-label={`${dataLonga(dia)}, ${quantosHorarios(lista.length)}`}
        tabIndex={-1}
        style={{ maxHeight: lugar?.altura }}
        className="flex flex-col rounded-[20px] bg-card text-ink border border-ink/12 shadow-[0_26px_60px_-18px_rgba(60,40,20,.55)] overflow-hidden focus:outline-none animate-surgirNoCentro"
      >
        <div className="shrink-0 pl-4 pr-1.5 py-1 border-b border-ink/8 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[15px] leading-tight font-bold first-letter:uppercase">{dataLonga(dia)}</p>
            <p className="mt-0.5 text-[13px] leading-tight font-medium text-muted tabular-nums">
              {quantosHorarios(lista.length)}
            </p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar"
            className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-ink-soft hover:bg-surface-2 active:bg-surface-2 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <ListaDoDia lista={lista} onAbrirAtendimento={onAbrirAtendimento} className="lista-que-continua flex-1 min-h-0" />
        <div className="shrink-0 p-2.5 border-t border-ink/8">
          <button
            type="button"
            onClick={() => onAbrirDia(dia)}
            className="w-full h-11 rounded-full bg-ink text-cream text-[14px] font-semibold flex items-center justify-center gap-2 hover:bg-black active:scale-[.98] transition"
          >
            Abrir o dia na agenda
            <ArrowRight className="w-4 h-4" aria-hidden />
          </button>
        </div>
      </div>
      {lugar && (
        <span
          aria-hidden
          style={{ left: lugar.bico }}
          className={`absolute w-3 h-3 -translate-x-1/2 rotate-45 bg-card border-ink/12 animate-fadeIn ${
            lugar.embaixo ? '-top-1.5 border-t border-l rounded-tl-[3px]' : '-bottom-1.5 border-b border-r rounded-br-[3px]'
          }`}
        />
      )}
    </div>
  );
};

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

  /** O dia do quadro aberto pelo toque. Se o último horário dele sai (remarcado), o quadro fecha. */
  const [diaTocado, setDiaTocado] = useState<DataISO | null>(null);
  const listaTocada = diaTocado ? porDia.get(diaTocado) : undefined;
  const diaAberto = listaTocada ? diaTocado : null;

  const fecharQuadro = useCallback(() => setDiaTocado(null), []);
  useVoltarFecha(!!diaAberto, fecharQuadro);

  const mudarDeMes = (para: (d: number) => number) => {
    setDiaTocado(null);
    setDeslocamento(para);
  };

  const tocarNoDia = (dia: DataISO) => {
    if (!semPrevia()) return onAbrirDia(dia);
    if (dia !== diaAberto && porDia.has(dia)) return setDiaTocado(dia);
    // Com um quadro aberto, tocar no próprio dia ou num dia vazio é tocar fora: só fecha.
    if (diaAberto) return setDiaTocado(null);
    onAbrirDia(dia);
  };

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
      className={`painel-do-calendario relative rounded-[26px] lg:rounded-[34px] p-3 pb-4 sm:p-5 lg:px-6 flex flex-col lg:h-[calc(100dvh-244px)] lg:min-h-[580px] ${
        diaAberto ? 'z-30' : 'z-10'
      }`}
    >
      {/* Com o quadro aberto, um toque em qualquer outro lugar da tela só o fecha. As setas do mês e
          os dias ficam por cima desta camada: trocar de dia não pede dois toques. */}
      {diaAberto && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          onClick={fecharQuadro}
          className="fixed inset-0 z-10 cursor-default"
        />
      )}

      {/* Cabeçalho. No celular as setas ficam nas pontas e o mês no meio; do tablet em diante elas
          vêm juntas, antes do mês. Nos dois, a seta não sai do lugar quando o nome do mês muda de
          tamanho — dá para tocar várias vezes seguidas. */}
      <div className={`flex items-center justify-between gap-3 ${diaAberto ? 'relative z-20' : ''}`}>
        <div className="min-w-0 flex-1 md:flex-none flex items-center justify-between sm:justify-start sm:gap-2">
          <button
            type="button"
            onClick={() => mudarDeMes((d) => d - 1)}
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
            onClick={() => mudarDeMes((d) => d + 1)}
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
              onClick={() => mudarDeMes(() => 0)}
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
        className="relative z-30 animate-fadeIn grid grid-cols-7 gap-1 sm:gap-1.5 lg:gap-2 auto-rows-[minmax(52px,auto)] sm:auto-rows-[minmax(104px,auto)] lg:flex-1 lg:min-h-0 lg:[grid-template-rows:repeat(var(--semanas),minmax(0,1fr))]"
      >
        {dias.map((dia, indice) => {
          const doMes = dia.slice(0, 7) === mesDaReferencia;
          const ehHoje = dia === hoje;
          const selecionado = dia === (diaAberto || hoje);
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
          const caixa = selecionado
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
              data-celula={dia}
              className={`dia-do-calendario group relative min-w-0 flex flex-col rounded-xl sm:rounded-2xl border px-1 pt-2 pb-1.5 sm:p-2 lg:p-2.5 transition-colors duration-150 hover:z-20 focus-within:z-20 ${caixa}`}
            >
              {/* O dia inteiro é o botão (ver `tocarNoDia`); os horários sobem por cima dele. */}
              <button
                type="button"
                onClick={() => tocarNoDia(dia)}
                aria-label={rotuloDoDia}
                aria-current={ehHoje ? 'date' : undefined}
                aria-expanded={dia === diaAberto || undefined}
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
                        {quantosHorarios(total)}
                      </span>
                    </div>
                    <ListaDoDia
                      lista={lista}
                      onAbrirAtendimento={onAbrirAtendimento}
                      className="max-h-[300px]"
                    />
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

        {diaAberto && listaTocada && (
          <QuadroDoDia
            key={diaAberto}
            dia={diaAberto}
            lista={listaTocada}
            grade={gradeRef}
            onFechar={fecharQuadro}
            onAbrirDia={onAbrirDia}
            onAbrirAtendimento={onAbrirAtendimento}
          />
        )}
      </div>

      {/* Legenda das cores — só onde os horários aparecem por escrito. */}
      <ul className="hidden sm:flex flex-wrap items-center gap-x-4 gap-y-1 mt-2.5 px-1 text-[13px] leading-5 text-ink-soft">
        {LEGENDA.map(({ tom, rotulo }) => (
          <li key={tom} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`w-2 h-2 rounded-full ${PONTO[tom]}`} />
            {rotulo}
          </li>
        ))}
        <li className="hidden lg:pointer-fine:inline ml-auto text-muted">Pare o mouse num dia para ver os horários</li>
      </ul>

      {/* No celular o "Voltar a hoje" vem embaixo da grade: em cima ele pediria uma faixa vazia o
          tempo todo, ou empurraria os dias ao trocar de mês. */}
      {!noMesAtual && (
        <button
          type="button"
          onClick={() => mudarDeMes(() => 0)}
          className={`inline-flex md:hidden self-center mt-3 ${VOLTAR_A_HOJE}`}
        >
          Voltar a hoje
        </button>
      )}
    </section>
  );
};
