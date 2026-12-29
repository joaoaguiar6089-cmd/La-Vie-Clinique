import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import {
  Attendance,
  ClinicProfile,
  Patient,
  Procedure,
  PedidoDeNavegacao,
  Professional,
  Quote,
  SessionPlan,
} from '../../types';
import {
  aprovarPedidoDeRemarcacao,
  deleteAttendance,
  marcarConfirmacao,
  recusarPedidoDeRemarcacao,
  remarcarAtendimento,
  salvarVisita,
  subscribeToQuotes,
  subscribeToSessionPlans,
} from '../../services/databaseService';
import { salvarAtendimento } from '../../services/attendanceWorkflow';
import { posso } from '../../lib/estadoDaClinica';
import {
  AgendaVisao,
  AGENDA_VISAO_STORAGE_KEY,
  aConfirmarAmanha,
  agendamentosAtrasados,
  conflitosDe,
  conflitosDeSala,
  dataCurta,
  diasComAtendimento,
  nomeDaSala,
  salasDaClinica,
  deslocarDias,
  deslocarMeses,
  avisoDosDiasOcultos,
  diasDaSemanaDe,
  diasDoMesDe,
  diasVisiveisDaSemana,
} from '../../utils/agenda';
import { respostasParaResolver } from '../../utils/agendamentoLink';
import {
  DataISO,
  ehRealizado,
  hojeISO,
  progressoDoPlano,
  numeroDaSessao,
  planosDoAtendimento,
} from '../../utils/attendances';
import { aviso, ConfirmDialog, ConfirmRequest } from '../ConfirmDialog';
import { AttendanceFormModal, ModoDoFormulario } from '../patients/AttendanceFormModal';
import { avisoDeExclusaoComRelatorio } from '../fichas/avisoDeExclusaoComRelatorio';
import { AgendaToolbar } from './AgendaToolbar';
import { AgendaGradeView } from './AgendaGradeView';
import { AgendaMesView } from './AgendaMesView';
import { AgendaPendencias } from './AgendaPendencias';
import { AgendaAConfirmar } from './AgendaAConfirmar';
import { AgendaSemanaStrip } from './AgendaSemanaStrip';
import { AgendaDiaMobile } from './AgendaDiaMobile';
import { AgendaFiltros } from './AgendaFiltros';
import { AgendaDetalheModal } from './AgendaDetalheModal';
import { AgendaRespostasClientes } from './AgendaRespostasClientes';
import { FichaFillModal } from '../fichas/FichaFillModal';
import { EscolhaDoRelatorio } from '../fichas/EscolhaDoRelatorio';
import { membrosDaVisita, umPorVisita, visitaComoUmAtendimento } from '../../utils/visitas';
import { perguntaDoAcompanhamento } from '../fichas/perguntaDoAcompanhamento';
import { alvoDoAtendimento, dependentesDoAtendimento } from '../../utils/fichasClinicas';
import { SkeletonAgenda } from '../common/Skeleton';
import { gravarLocal, lerLocal } from '../../lib/estadoDaClinica';

/**
 * A agenda da clínica.
 *
 * Não é um módulo de dados novo: `attendances` já é a coleção dos agendamentos, já vem assinada no
 * `App` e já nasceu como coleção raiz **por causa desta tela** — o comentário em
 * `databaseService.ts` diz isso com todas as letras. O que existe aqui é uma leitura nova dos
 * mesmos documentos, e é por isso que a agenda não custa uma leitura a mais do Firestore.
 *
 * O formulário é o mesmo da aba do paciente (`AttendanceFormModal`). A única diferença é a ordem:
 * lá a paciente vem primeiro e o horário depois; aqui o horário vem do clique na grade e a paciente
 * é escolhida dentro do formulário.
 */

interface AgendaModuleProps {
  clinic: ClinicProfile;
  catalogProcedures: Procedure[];
  /** Assinados no App — a agenda não abre assinatura própria para eles. */
  atendimentos: Attendance[];
  pacientes: Patient[];
  professionals: Professional[];
  /**
   * Profissional logada — entra pré-selecionada no formulário. **Não** filtra a grade por padrão:
   * quem abre a agenda precisa ver a clínica inteira para saber se a sala está livre.
   */
  currentProfessionalId?: string;
  /** Primeira resposta de `attendances` ainda não chegou — a grade nasce em skeleton. */
  carregando?: boolean;
  /** Pedido vindo da busca global ou da tela Hoje: abrir um dia, começar um agendamento. */
  pedido?: PedidoDeNavegacao | null;
  onPedidoAtendido?: () => void;
  /** Sai da agenda para a página da paciente — o link no detalhe do agendamento. */
  onAbrirPaciente?: (pacienteId: string) => void;
}

/** O que o formulário está fazendo agora. */
interface EstadoDoFormulario {
  modo: ModoDoFormulario;
  atendimento?: Attendance | null;
  semente?: { data: DataISO; hora?: string };
  /** A visita pedida pelo painel da avaliação: só o que já aconteceu, e salva abre o acompanhamento. */
  paraAcompanhar?: boolean;
}

const visaoInicial = (): AgendaVisao => {
  try {
    const guardada = lerLocal(AGENDA_VISAO_STORAGE_KEY);
    if (guardada === 'dia' || guardada === 'semana' || guardada === 'mes') return guardada;
  } catch {
    // Navegador com armazenamento bloqueado: cai no padrão por tamanho de tela.
  }
  // No celular a semana não cabe sem rolar — quem abre no balcão quer o dia mesmo.
  return typeof window !== 'undefined' && window.innerWidth < 640 ? 'dia' : 'semana';
};

export const AgendaModule: React.FC<AgendaModuleProps> = ({
  clinic,
  catalogProcedures,
  atendimentos,
  pacientes,
  professionals,
  currentProfessionalId,
  carregando,
  pedido,
  onPedidoAtendido,
  onAbrirPaciente,
}) => {
  const hoje = hojeISO();
  /** O financeiro vê a agenda sem mexer nela. */
  const podeMexer = posso('agenda');

  const [visao, setVisao] = useState<AgendaVisao>(visaoInicial);
  const [dataFoco, setDataFoco] = useState<DataISO>(hoje);
  const [filtroProfissionalId, setFiltroProfissionalId] = useState('');
  /** Sala/equipamento. Só existe quando a clínica cadastrou salas nas Configurações. */
  const [filtroSalaId, setFiltroSalaId] = useState('');

  const [planos, setPlanos] = useState<SessionPlan[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);

  const [formulario, setFormulario] = useState<EstadoDoFormulario | null>(null);
  const [pacienteDoForm, setPacienteDoForm] = useState<Patient | null>(null);
  const [detalhe, setDetalhe] = useState<Attendance | null>(null);
  const [acompanhando, setAcompanhando] = useState<Attendance | null>(null);
  /**
   * A visita com mais de um procedimento que acabou de ser confirmada: a janela que oferece o
   * relatório de cada um. Fica por baixo enquanto um relatório está aberto, e volta quando ele fecha.
   */
  const [relatoriosDaVisita, setRelatoriosDaVisita] = useState<Attendance[] | null>(null);
  const [arrastando, setArrastando] = useState<Attendance | null>(null);
  const [confirmacao, setConfirmacao] = useState<ConfirmRequest | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  // Os planos alimentam o "3ª de 10" do cartão, então são precisos o tempo todo.
  useEffect(() => subscribeToSessionPlans(setPlanos, (e) => setErro(e.message)), []);

  /**
   * Os orçamentos servem a **uma** coisa: sugerir o total de sessões quando alguém liga um plano
   * novo no formulário. Quem abriu a agenda só para olhar o dia não deve pagar a leitura da coleção
   * inteira, então ela só é assinada enquanto o formulário está aberto.
   */
  const formularioAberto = !!formulario;
  useEffect(() => {
    if (!formularioAberto) return;
    return subscribeToQuotes(setQuotes);
  }, [formularioAberto]);

  useEffect(() => {
    try {
      gravarLocal(AGENDA_VISAO_STORAGE_KEY, visao);
    } catch {
      // Sem armazenamento, a preferência vale só para esta sessão. Não é motivo para quebrar nada.
    }
  }, [visao]);

  // ==========================================
  // O QUE A TELA MOSTRA
  // ==========================================

  const visiveis = useMemo(
    () =>
      atendimentos.filter(
        (a) =>
          (!filtroProfissionalId || a.professionalId === filtroProfissionalId) &&
          (!filtroSalaId || a.salaId === filtroSalaId)
      ),
    [atendimentos, filtroProfissionalId, filtroSalaId]
  );

  /** Os dias que têm algo marcado — o pontinho da faixa semanal do celular. */
  const diasComAlgo = useMemo(() => diasComAtendimento(visiveis), [visiveis]);

  /**
   * Abaixo de 640px a visão de dia é uma lista, não uma grade proporcional.
   *
   * A troca é por largura de janela e não por `sm:hidden`/`sm:block`: as duas versões montariam
   * juntas, e a grade esconde dezenas de cartões absolutos que custam layout mesmo invisíveis.
   */
  const [ehCelular, setEhCelular] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 640
  );
  useEffect(() => {
    const consulta = window.matchMedia('(max-width: 639px)');
    const aoMudar = (e: MediaQueryListEvent) => setEhCelular(e.matches);
    consulta.addEventListener('change', aoMudar);
    return () => consulta.removeEventListener('change', aoMudar);
  }, []);

  const dias = useMemo(() => {
    if (visao === 'dia') return [dataFoco];
    if (visao === 'mes') return diasDoMesDe(dataFoco);
    // Domingo fechado e vazio não rouba largura das colunas que interessam.
    return diasVisiveisDaSemana(diasDaSemanaDe(dataFoco), visiveis, clinic);
  }, [visao, dataFoco, visiveis, clinic]);
  const diasOcultos =
    visao === 'semana'
      ? avisoDosDiasOcultos(diasDaSemanaDe(dataFoco), dias, !!(filtroProfissionalId || filtroSalaId))
      : '';

  /**
   * "3ª de 10" por atendimento.
   *
   * O número nunca é gravado — é a posição da visita entre as realizadas do mesmo plano. Para o que
   * ainda está agendado não existe posição, então mostramos a que ele **vai** ocupar.
   */
  const rotulosDePlano = useMemo(() => {
    const rotulos = new Map<string, string>();
    const porPlano = new Map<string, Attendance[]>();
    atendimentos.forEach((a) => {
      planosDoAtendimento(a).forEach((planoId) => {
        const lista = porPlano.get(planoId) || [];
        lista.push(a);
        porPlano.set(planoId, lista);
      });
    });

    planos.forEach((plano) => {
      const doPlano = porPlano.get(plano.id) || [];
      const progresso = progressoDoPlano(plano, doPlano);
      doPlano.forEach((a) => {
        const numero = numeroDaSessao(a, doPlano) ?? (a.status === 'agendado' ? progresso.realizadas + 1 : undefined);
        if (!numero) return;
        // Visita de dois planos (um por procedimento) leva os dois números: "4ª de 10 · 2ª de 6".
        const anterior = rotulos.get(a.id);
        const rotulo = `${numero}ª de ${plano.totalSessoes}`;
        rotulos.set(a.id, anterior ? `${anterior} · ${rotulo}` : rotulo);
      });
    });
    return rotulos;
  }, [atendimentos, planos]);

  // As listas da recepção têm uma linha por visita: a cliente recebe uma mensagem só pela visita,
  // e resolver um atendimento dela resolve todos (`utils/visitas.ts`).
  const pendentes = useMemo(() => umPorVisita(agendamentosAtrasados(visiveis)), [visiveis]);

  /**
   * A confirmar amanhã. Sai de `atendimentos` (a clínica inteira) e não de `visiveis`, que é o
   * recorte da visão atual: quem está olhando a semana passada continua precisando saber o que
   * falta confirmar para amanhã. O filtro por profissional, esse sim, é respeitado — quem filtrou
   * a grade está trabalhando a agenda de uma pessoa só.
   */
  const aConfirmar = useMemo(
    () =>
      umPorVisita(
        aConfirmarAmanha(
          filtroProfissionalId
            ? atendimentos.filter((a) => a.professionalId === filtroProfissionalId)
            : atendimentos
        )
      ),
    [atendimentos, filtroProfissionalId]
  );

  /**
   * O que as clientes responderam pelo link e ainda pede decisão. Vem de `atendimentos` (a clínica
   * inteira), sem o filtro de profissional: um pedido de outro horário não deve sumir porque
   * alguém está olhando a agenda de uma pessoa só.
   */
  const respostasDasClientes = useMemo(
    () => umPorVisita(respostasParaResolver(atendimentos)),
    [atendimentos]
  );

  /**
   * O detalhe guarda uma **cópia** do agendamento de quando foi aberto — é o que deixa o selo de
   * "confirmado" virar no toque (ver `alternarConfirmacao`). As respostas da cliente chegam
   * enquanto ele está aberto, então esses três campos, e só eles, vêm sempre da lista viva.
   */
  const detalheAoVivo = useMemo(() => {
    if (!detalhe) return null;
    const vivo = atendimentos.find((a) => a.id === detalhe.id);
    if (!vivo) return detalhe;
    return {
      ...detalhe,
      linkToken: vivo.linkToken,
      avisoAusenciaEm: vivo.avisoAusenciaEm,
      pedidoRemarcacao: vivo.pedidoRemarcacao,
    };
  }, [detalhe, atendimentos]);


  // ==========================================
  // NAVEGAÇÃO
  // ==========================================

  const passo = visao === 'mes' ? 0 : visao === 'semana' ? 7 : 1;
  const andar = (sentido: 1 | -1) =>
    setDataFoco((atual) =>
      visao === 'mes' ? deslocarMeses(atual, sentido) : deslocarDias(atual, passo * sentido)
    );

  const irParaDia = (data: DataISO) => {
    setDataFoco(data);
    setVisao('dia');
  };

  // ==========================================
  // O PACIENTE DO FORMULÁRIO
  // ==========================================

  /**
   * O cadastro por trás de um atendimento. Quando ele não existe mais (ou nunca existiu, no caso de
   * quem só aparece como nome), monta-se um provisório com o **mesmo id** que o atendimento já
   * aponta — assim salvar recria o cadastro sem órfão nem id novo.
   */
  const pacienteDe = (a: Attendance): Patient =>
    pacientes.find((p) => p.id === a.pacienteId) || {
      id: a.pacienteId,
      nome: a.pacienteNome,
      createdAt: a.createdAt || new Date().toISOString(),
    };

  const cadastroSeraCriado =
    !!pacienteDoForm && !pacientes.some((p) => p.id === pacienteDoForm.id);

  const doPacienteDoForm = useMemo(() => {
    if (!pacienteDoForm) return { atendimentos: [], planos: [], quotes: [] };
    return {
      atendimentos: atendimentos.filter((a) => a.pacienteId === pacienteDoForm.id),
      planos: planos.filter((p) => p.pacienteId === pacienteDoForm.id),
      quotes: quotes.filter((q) => q.pacienteId === pacienteDoForm.id),
    };
  }, [pacienteDoForm, atendimentos, planos, quotes]);

  const fecharFormulario = () => {
    setFormulario(null);
    setPacienteDoForm(null);
  };

  // ==========================================
  // ABRIR O FORMULÁRIO
  // ==========================================

  const abrirNovo = (semente?: { data: DataISO; hora?: string }) => {
    setErro(null);
    setDetalhe(null);
    setPacienteDoForm(null);
    setFormulario({ modo: 'novo', semente });
  };

  const abrirEdicao = (a: Attendance) => {
    setErro(null);
    setDetalhe(null);
    setPacienteDoForm(pacienteDe(a));
    setFormulario({ modo: 'edicao', atendimento: a });
  };

  /**
   * Atende o pedido de quem chegou de fora — a busca global ("Novo agendamento") ou um card da
   * tela Hoje ("ver o dia 24"). Consome e avisa, para o mesmo pedido não ser atendido de novo a
   * cada render.
   */
  useEffect(() => {
    if (!pedido) return;
    if (pedido.data) irParaDia(pedido.data as DataISO);
    if (pedido.criarNovo && pedido.sementeDoAtendimento) {
      // Do painel da linha do tempo: a paciente e o procedimento já escolhidos.
      setErro(null);
      setDetalhe(null);
      const semente = pedido.sementeDoAtendimento;
      const cadastrada = semente.pacienteId
        ? pacientes.find((p) => p.id === semente.pacienteId)
        : undefined;
      // Só o nome (o "Novo relatório" de quem ainda não tem cadastro): o cadastro nasce ao salvar,
      // como na escolha de um nome solto no próprio formulário.
      setPacienteDoForm(
        cadastrada ||
          (!semente.pacienteId && semente.pacienteNome.trim()
            ? {
                id: `pat-${Date.now()}`,
                nome: semente.pacienteNome.trim(),
                createdAt: new Date().toISOString(),
              }
            : null)
      );
      setFormulario({
        modo: 'novo',
        atendimento: pedido.sementeDoAtendimento,
        paraAcompanhar: pedido.paraAcompanhar,
      });
    } else if (pedido.criarNovo) {
      // Sem dia no pedido (o "+" da barra de baixo, a busca), vale o dia que a agenda está mostrando.
      abrirNovo({ data: (pedido.data as DataISO) || dataFoco, hora: pedido.hora });
    }
    if (pedido.atendimentoId) {
      const alvo = atendimentos.find((a) => a.id === pedido.atendimentoId);
      if (alvo) setDetalhe(alvo);
    }
    onPedidoAtendido?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido?.nonce]);

  const abrirConfirmacao = (a: Attendance) => {
    setErro(null);
    setDetalhe(null);
    setPacienteDoForm(pacienteDe(a));
    setFormulario({ modo: 'confirmacao', atendimento: a });
  };

  // ==========================================
  // DESFECHOS
  // ==========================================

  /** Os atendimentos da visita de `a` — Compareceu, Faltou, Remarcar e Editar valem para todos. */
  const visitaDe = (a: Attendance) => membrosDaVisita(a, atendimentos);

  const marcarStatus = async (a: Attendance, status: Attendance['status']) => {
    try {
      setErro(null);
      await salvarVisita(visitaDe(a).map((m) => ({ ...m, status })));
      setDetalhe(null);
    } catch (e) {
      setErro(`Não foi possível atualizar o agendamento: ${(e as Error).message}`);
    }
  };

  /**
   * Remarcar pelo botão: marca o antigo como remarcado e abre um agendamento novo já com o
   * procedimento, a profissional e o plano da visita que caiu — a data fica em branco de propósito,
   * porque é justamente o que precisa ser decidido. Mesmo comportamento da aba do paciente.
   */
  const abrirRemarcacao = async (a: Attendance) => {
    try {
      setErro(null);
      const membros = visitaDe(a);
      await salvarVisita(membros.map((m) => ({ ...m, status: 'remarcado' })));
      setDetalhe(null);
      setPacienteDoForm(pacienteDe(a));
      // A visita inteira volta ao formulário, com todos os procedimentos, como semente de uma
      // visita nova (outro grupo) — a data em branco, que é o que precisa ser decidido.
      setFormulario({
        modo: 'novo',
        atendimento: { ...visitaComoUmAtendimento(membros), grupoId: undefined, data: '', hora: undefined },
      });
    } catch (e) {
      setErro(`Não foi possível remarcar: ${(e as Error).message}`);
    }
  };

  /**
   * Remarcar arrastando.
   *
   * Vale a mesma regra do botão — o antigo morre como `remarcado` e nasce um novo ao lado —, mas
   * aqui as duas gravações acontecem juntas, num batch, porque o destino já é conhecido. Pergunta
   * antes: arrastar é fácil demais de fazer sem querer para mexer na agenda calado.
   */
  const soltarEm = (a: Attendance, data: DataISO, hora: string) => {
    setArrastando(null);
    if (a.data === data && a.hora === hora) return;

    setConfirmacao({
      titulo: 'Remarcar agendamento',
      tom: 'neutro',
      textoConfirmar: 'Remarcar',
      mensagem:
        `${a.pacienteNome} passa de ${dataCurta(a.data)}${a.hora ? ' às ' + a.hora : ''} ` +
        `para ${dataCurta(data)} às ${hora}. O agendamento atual fica marcado como remarcado e ` +
        'um novo é criado no horário de destino.',
      onConfirmar: async () => {
        try {
          setErro(null);
          await remarcarAtendimento(a, { data, hora });
        } catch (e) {
          setErro(`Não foi possível remarcar: ${(e as Error).message}`);
        }
      },
    });
  };

  /**
   * Liga/desliga o "confirmado". Sem confirmação em diálogo: é reversível no mesmo botão, e a
   * recepção faz isto com a paciente na linha — um "tem certeza?" aqui só atrasaria.
   */
  const alternarConfirmacao = async (a: Attendance, confirmado: boolean) => {
    // Otimista na tela do detalhe, para o selo virar no toque; a lista real vem da assinatura.
    setDetalhe((atual) =>
      atual && atual.id === a.id
        ? { ...atual, confirmadoEm: confirmado ? new Date().toISOString() : undefined }
        : atual
    );
    try {
      setErro(null);
      // A visita inteira: a cliente confirmou o horário, e não um procedimento.
      await Promise.all(visitaDe(a).map((m) => marcarConfirmacao(m.id, confirmado)));
    } catch (e) {
      setDetalhe((atual) =>
        atual && atual.id === a.id ? { ...atual, confirmadoEm: a.confirmadoEm } : atual
      );
      setErro(`Não foi possível ${confirmado ? 'confirmar' : 'desmarcar'}: ${(e as Error).message}`);
    }
  };

  // ==========================================
  // PEDIDOS DE OUTRO HORÁRIO (link da cliente)
  // ==========================================

  /**
   * Aprova o horário que a cliente pediu. É uma remarcação como a do arrasto, então pergunta antes
   * — e confere o que a agenda sabe e a cliente não: a sala ocupada **impede** (mesma regra do
   * formulário), a profissional ocupada só **avisa**.
   */
  const pedirAprovacao = (a: Attendance) => {
    const pedido = a.pedidoRemarcacao;
    if (!pedido) return;
    setDetalhe(null);

    if (pedido.data < hoje) {
      setConfirmacao(
        aviso(
          'Esse horário já passou',
          `A cliente pediu ${dataCurta(pedido.data)} às ${pedido.hora}, mas o pedido ficou parado e a ` +
            'data já passou. Recuse o pedido ou remarque à mão para uma data futura.'
        )
      );
      return;
    }

    const candidato = {
      id: a.id,
      data: pedido.data,
      hora: pedido.hora,
      duracaoMin: a.duracaoMin,
      procedureId: a.procedureId,
      procedimentosAdicionais: a.procedimentosAdicionais,
      professionalId: a.professionalId,
      salaId: a.salaId,
    };

    const salaOcupada = conflitosDeSala(candidato, atendimentos, catalogProcedures);
    if (salaOcupada.length > 0) {
      setConfirmacao(
        aviso(
          'Sala ocupada nesse horário',
          `${nomeDaSala(a.salaId, clinic) || 'A sala'} já está reservada em ${dataCurta(pedido.data)} ` +
            `às ${pedido.hora} (${salaOcupada.map((o) => o.pacienteNome).join(', ')}). Recuse o pedido ` +
            'ou remarque à mão para outro horário.',
          'perigo'
        )
      );
      return;
    }

    const conflitos = conflitosDe(candidato, atendimentos, catalogProcedures);
    const alerta =
      conflitos.length > 0
        ? `\n\nAtenção: ${a.profissionalNome || 'a profissional'} já tem ` +
          conflitos.map((c) => `${c.pacienteNome}${c.hora ? ' às ' + c.hora : ''}`).join(' e ') +
          ' nesse horário.'
        : '';

    setConfirmacao({
      titulo: 'Aprovar novo horário',
      tom: 'neutro',
      textoConfirmar: 'Aprovar',
      mensagem:
        `${a.pacienteNome} passa de ${dataCurta(a.data)}${a.hora ? ' às ' + a.hora : ''} ` +
        `para ${dataCurta(pedido.data)} às ${pedido.hora}. O agendamento atual fica marcado como ` +
        'remarcado e um novo é criado já confirmado — o link da cliente passa a mostrar o novo ' +
        `horário.${alerta}`,
      onConfirmar: async () => {
        try {
          setErro(null);
          await aprovarPedidoDeRemarcacao(a);
        } catch (e) {
          setErro(`Não foi possível aprovar o novo horário: ${(e as Error).message}`);
        }
      },
    });
  };

  const pedirRecusa = (a: Attendance) => {
    const pedido = a.pedidoRemarcacao;
    if (!pedido) return;
    setConfirmacao({
      titulo: 'Recusar novo horário',
      tom: 'neutro',
      textoConfirmar: 'Recusar',
      mensagem:
        `${a.pacienteNome} continua em ${dataCurta(a.data)}${a.hora ? ' às ' + a.hora : ''}. A ` +
        'página dela vai avisar que a clínica não conseguiu o horário pedido, e ela pode propor ' +
        'outro. Se preferir, fale com ela pelo WhatsApp antes de recusar.',
      onConfirmar: async () => {
        try {
          setErro(null);
          await recusarPedidoDeRemarcacao(a);
        } catch (e) {
          setErro(`Não foi possível recusar o pedido: ${(e as Error).message}`);
        }
      },
    });
  };

  const pedirExclusao = (a: Attendance) => {
    setDetalhe(null);
    const impedida = avisoDeExclusaoComRelatorio(a);
    if (impedida) {
      setConfirmacao(impedida);
      return;
    }
    setConfirmacao({
      titulo: 'Excluir atendimento',
      textoConfirmar: 'Excluir',
      mensagem:
        `O registro de ${a.pacienteNome} em ${dataCurta(a.data)} será apagado` +
        dependentesDoAtendimento(a) +
        '. Não tem volta.',
      onConfirmar: async () => {
        try {
          setErro(null);
          await deleteAttendance(a);
        } catch (e) {
          setErro(`Não foi possível excluir: ${(e as Error).message}`);
        }
      },
    });
  };

  /**
   * O mesmo caminho do módulo de pacientes — cadastro, plano, atendimento e fechamento das
   * anamneses, nesta ordem. As fichas não são passadas: agendamento futuro não fecha ficha nenhuma,
   * e nos outros casos o workflow busca só as da paciente em questão.
   */
  const handleSalvar = async (
    registros: Attendance[],
    planoNovo?: SessionPlan,
    opcoes?: { limparConfirmacao?: boolean; removidos?: Attendance[] }
  ) => {
    await salvarAtendimento({
      registros,
      removidos: opcoes?.removidos,
      planoNovo,
      pacienteACriar: cadastroSeraCriado ? pacienteDoForm || undefined : undefined,
      limparConfirmacao: opcoes?.limparConfirmacao,
    });
    const [registro] = registros;
    // Pedida pelo painel da anamnese "Sem avaliação": a visita existia só para levar o relatório.
    if (formulario?.paraAcompanhar && ehRealizado(registro)) {
      if (registros.length > 1) setRelatoriosDaVisita(registros);
      else setAcompanhando(registro);
    }
    // Compareceu: o relatório é o passo seguinte, e é agora que a profissional lembra. Com mais de
    // um procedimento, a janela oferece o relatório de cada um.
    if (formulario?.modo === 'confirmacao' && posso('saude')) {
      if (registros.length > 1) {
        setRelatoriosDaVisita(registros);
      } else {
        const pergunta = perguntaDoAcompanhamento(formulario.atendimento, registro, setAcompanhando);
        if (pergunta) setConfirmacao(pergunta);
      }
    }
  };

  return (
    <div className="max-w-7xl mx-auto sm:px-6 lg:px-8 sm:py-8 pb-4 space-y-4 sm:space-y-5">
      <AgendaToolbar
        visao={visao}
        onTrocarVisao={setVisao}
        dataFoco={dataFoco}
        onAnterior={() => andar(-1)}
        onProximo={() => andar(1)}
        onHoje={() => setDataFoco(hoje)}
        // O dia em foco, e não hoje: quem tocou num dia e depois em "Agendar" quer aquele dia.
        onNovo={podeMexer ? () => abrirNovo({ data: dataFoco }) : undefined}
        semana={
          /* Faixa da semana — só no celular, e só na visão de dia: na semana e no mês o próprio
             calendário já é a navegação. */
          ehCelular && visao === 'dia' ? (
            <AgendaSemanaStrip
              dataFoco={dataFoco}
              hoje={hoje}
              clinic={clinic}
              diasComAlgo={diasComAlgo}
              onEscolherDia={setDataFoco}
            />
          ) : undefined
        }
      />

      <div className="px-5 sm:px-0 space-y-4 sm:space-y-5">
      {erro && (
        <div className="px-4 py-3 rounded-[14px] bg-danger-bg text-[14px] text-danger flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
          {erro}
        </div>
      )}

      {/* No topo: é a cliente esperando resposta, e a decisão é rápida. */}
      {podeMexer && <AgendaRespostasClientes
        respostas={respostasDasClientes}
        onAbrir={setDetalhe}
        onAprovar={pedirAprovacao}
        onRecusar={pedirRecusa}
        onRemarcar={abrirRemarcacao}
        onExcluir={pedirExclusao}
      />}

      {podeMexer && <AgendaAConfirmar
        aConfirmar={aConfirmar}
        clinic={clinic}
        catalogo={catalogProcedures}
        pacientes={pacientes}
        onAbrirAtendimento={setDetalhe}
        onConfirmar={(a) => alternarConfirmacao(a, true)}
      />}

      <AgendaFiltros
        professionals={professionals}
        clinic={clinic}
        filtroProfissionalId={filtroProfissionalId}
        filtroSalaId={filtroSalaId}
        onFiltrarProfissional={setFiltroProfissionalId}
        onFiltrarSala={setFiltroSalaId}
      />

      {diasOcultos && !carregando && <p className="text-[13px] text-muted">{diasOcultos}</p>}

      {carregando ? (
        <SkeletonAgenda />
      ) : ehCelular && visao === 'dia' ? (
        <AgendaDiaMobile
          data={dataFoco}
          hoje={hoje}
          atendimentos={visiveis}
          clinic={clinic}
          catalogo={catalogProcedures}
          pacientes={pacientes}
          professionals={professionals}
          rotulosDePlano={rotulosDePlano}
          onAbrirAtendimento={setDetalhe}
          onNovoEm={podeMexer ? (data, hora) => abrirNovo({ data, hora }) : undefined}
          onConfirmar={podeMexer ? (a) => alternarConfirmacao(a, !a.confirmadoEm) : undefined}
          onErro={setErro}
        />
      ) : visao === 'mes' ? (
        <AgendaMesView
          dias={dias}
          referencia={dataFoco}
          atendimentos={visiveis}
          clinic={clinic}
          hoje={hoje}
          onAbrirDia={irParaDia}
          onAbrirAtendimento={setDetalhe}
        />
      ) : (
        <AgendaGradeView
          dias={dias}
          atendimentos={visiveis}
          clinic={clinic}
          catalogo={catalogProcedures}
          professionals={professionals}
          rotulosDePlano={rotulosDePlano}
          hoje={hoje}
          onAbrirAtendimento={setDetalhe}
          onNovoEm={podeMexer ? (data, hora) => abrirNovo({ data, hora }) : undefined}
          onSoltarEm={soltarEm}
          arrastando={arrastando}
          onArrastarInicio={setArrastando}
          onArrastarFim={() => setArrastando(null)}
          // No computador o quadro cabe inteiro na tela; no celular, a escala fixa de sempre.
          ajustarATela={!ehCelular}
        />
      )}

      {podeMexer && <p className="text-[13px] text-ink-soft text-center">
        {ehCelular
          ? 'Toque num horário livre para agendar.'
          : 'Clique num horário vazio para agendar. Arraste um agendamento para remarcá-lo.'}
      </p>}

      {/* Ao final, e não no topo: é trabalho represado de outros dias, e quem abre a agenda
          quer ver o dia de hoje antes de qualquer outra coisa. */}
      {podeMexer && <AgendaPendencias
        pendentes={pendentes}
        onIrParaData={irParaDia}
        onCompareceu={abrirConfirmacao}
        onFaltou={(a) => marcarStatus(a, 'faltou')}
        onRemarcar={abrirRemarcacao}
      />}
      </div>

      {detalheAoVivo && (
        <AgendaDetalheModal
          atendimento={detalheAoVivo}
          visita={membrosDaVisita(detalheAoVivo, atendimentos)}
          clinic={clinic}
          catalogo={catalogProcedures}
          pacientes={pacientes}
          rotuloDoPlano={rotulosDePlano.get(detalhe.id)}
          onFechar={() => setDetalhe(null)}
          onEditar={abrirEdicao}
          onCompareceu={abrirConfirmacao}
          onFaltou={(a) => marcarStatus(a, 'faltou')}
          onRemarcar={abrirRemarcacao}
          onExcluir={pedirExclusao}
          onAlternarConfirmacao={alternarConfirmacao}
          onAcompanhamento={(a) => {
            setDetalhe(null);
            setAcompanhando(a);
          }}
          onAprovarPedido={pedirAprovacao}
          onRecusarPedido={pedirRecusa}
          onAbrirPaciente={onAbrirPaciente}
        />
      )}


      {acompanhando && (
        <FichaFillModal
          tipo="acompanhamento"
          isOpen
          onClose={() => setAcompanhando(null)}
          alvo={alvoDoAtendimento(acompanhando)}
          paciente={pacientes.find((p) => p.id === acompanhando.pacienteId)}
          catalogo={catalogProcedures}
          professionals={professionals}
          clinicProfile={clinic}
        />
      )}

      {relatoriosDaVisita && !acompanhando && (
        <EscolhaDoRelatorio
          visita={relatoriosDaVisita}
          atendimentosAoVivo={atendimentos}
          onAbrir={setAcompanhando}
          onFechar={() => setRelatoriosDaVisita(null)}
        />
      )}

      <AttendanceFormModal
        isOpen={!!formulario}
        onClose={fecharFormulario}
        patient={pacienteDoForm}
        // Só no `novo` a paciente ainda está em aberto; editar e confirmar já sabem de quem é.
        selecaoDePaciente={
          formulario?.modo === 'novo'
            ? {
                pacientes,
                onSelecionar: (escolha) =>
                  setPacienteDoForm(
                    escolha.nome.trim()
                      ? {
                          id: escolha.id || `pat-${Date.now()}`,
                          nome: escolha.nome.trim(),
                          contato: escolha.contato,
                          createdAt: new Date().toISOString(),
                        }
                      : null
                  ),
              }
            : undefined
        }
        sementeDataHora={formulario?.semente}
        atendimentosDaClinica={atendimentos}
        clinic={clinic}
        salas={salasDaClinica(clinic)}
        cadastroSeraCriado={cadastroSeraCriado}
        atendimentos={doPacienteDoForm.atendimentos}
        planos={doPacienteDoForm.planos}
        quotes={doPacienteDoForm.quotes}
        procedures={catalogProcedures}
        professionals={professionals}
        professionalIdPadrao={currentProfessionalId}
        atendimento={formulario?.atendimento}
        grupo={
          formulario?.atendimento && formulario.modo !== 'novo'
            ? membrosDaVisita(formulario.atendimento, atendimentos)
            : undefined
        }
        modo={formulario?.modo || 'novo'}
        soVisitaFeita={formulario?.paraAcompanhar}
        onSalvar={handleSalvar}
        onAvisoDoLink={setErro}
      />

      <ConfirmDialog pedido={confirmacao} onFechar={() => setConfirmacao(null)} />
    </div>
  );
};
