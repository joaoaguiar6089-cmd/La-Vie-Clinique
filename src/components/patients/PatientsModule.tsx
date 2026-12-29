import React, { useEffect, useMemo, useState } from 'react';
import {
  AnamnesisQuestion,
  AnamnesisRecord,
  AnamnesisTemplate,
  Attendance,
  ClinicProfile,
  EvaluationRecord,
  Patient,
  PedidoDeNavegacao,
  Procedure,
  Quote,
  SessionPlan,
} from '../../types';
import {
  subscribeToPatients,
  subscribeToAnamnesisRecords,
  subscribeToQuotes,
  subscribeToGeneralQuestions,
  subscribeToAttendances,
  subscribeToSessionPlans,
  subscribeToRegistrosDeFicha,
  savePatient,
  saveAnamnesisRecord,
  deleteAnamnesisRecord,
  salvarVisita,
  deleteAttendance,
  saveSessionPlan,
  deleteSessionPlan,
  subscribeToParesDistintos,
  marcarComoDistintos,
  subscribeToPacientesArquivadas,
  subscribeToDocumentosDoArquivo,
  DocumentosDoArquivo,
  tirarDoArquivo,
  excluirDoArquivo,
} from '../../services/databaseService';
import { excluirPaciente, prepararExclusao } from '../../services/arquivoDePacientes';
import { resumoDosTotais } from '../../utils/arquivoDePacientes';
import {
  FiltroDaLista,
  LinhaDePaciente,
  montarLinhasDePacientes,
  pacienteProvisorio,
  pertenceA,
} from '../../utils/patientsPanel';
import { paresRepetidos } from '../../utils/pacientesRepetidos';
import { EscolhasDaJuncao } from '../../utils/juncaoDePacientes';
import { juntarPacientes } from '../../services/juncaoDePacientes';
import {
  ehRealizado,
  instanteDoAtendimento,
  nomeDosProcedimentos,
  pertenceAoPlano,
} from '../../utils/attendances';
import { sementeDaVisita, sementeDoAgendamento } from '../../utils/passosDaJornada';
import { salasDaClinica } from '../../utils/agenda';
import { ConfirmDialog, ConfirmRequest } from '../ConfirmDialog';
import { PatientsListView } from './PatientsListView';
import { PatientDetailView } from './PatientDetailView';
import { PacienteArquivadaView } from './PacienteArquivadaView';
import { NewPatientModal } from './NewPatientModal';
import { JuntarPacientesPanel } from './JuntarPacientesPanel';
import { CadastrosRepetidosPanel } from './CadastrosRepetidosPanel';
import { AttendanceFormModal, ModoDoFormulario } from './AttendanceFormModal';
import { FichaFillModal } from '../fichas/FichaFillModal';
import { perguntaDoAcompanhamento } from '../fichas/perguntaDoAcompanhamento';
import { alvoDoAtendimento, dependentesDoAtendimento } from '../../utils/fichasClinicas';
import { salvarAtendimento } from '../../services/attendanceWorkflow';
import { posso } from '../../lib/estadoDaClinica';
import { avisoDeExclusaoComRelatorio } from '../fichas/avisoDeExclusaoComRelatorio';
import { membrosDaVisita, visitaComoUmAtendimento } from '../../utils/visitas';
import { EscolhaDoRelatorio } from '../fichas/EscolhaDoRelatorio';
import { useRecibos } from '../recibos/RecibosContext';

interface PatientsModuleProps {
  clinic: ClinicProfile;
  catalogProcedures: Procedure[];
  /** Assinadas no App — o catálogo e a anamnese também precisam delas. */
  templates: AnamnesisTemplate[];
  /** Profissional logada, para os formulários já virem preenchidos com ela. */
  currentProfessionalId?: string;
  /** Pedido vindo da busca global ou da tela Hoje: abrir a ficha de alguém, cadastrar alguém. */
  pedido?: PedidoDeNavegacao | null;
  onPedidoAtendido?: () => void;
  /** "Abrir na agenda", do painel da linha do tempo: a agenda no dia, com o atendimento aberto. */
  onAbrirNaAgenda?: (a: Attendance) => void;
}

/** O que o formulário de atendimento está fazendo neste instante. */
interface EstadoDoFormulario {
  modo: ModoDoFormulario;
  /** Registro sendo editado/confirmado — ou a semente, quando `modo === 'novo'`. */
  atendimento?: Attendance | null;
  /** "+ adicionar sessão": o registro nasce amarrado a este plano. */
  planoFixoId?: string;
  /**
   * A visita registrada para o acompanhamento da avaliação: só aceita o que já aconteceu e, salva,
   * abre o acompanhamento dela.
   */
  paraAcompanhar?: boolean;
}

/**
 * Seção "Pacientes": a lista de nomes e, ao abrir um deles, a página com os dados pessoais e o
 * histórico de atendimentos, anamneses e orçamentos.
 *
 * Todas as coleções vêm das assinaturas compartilhadas (ver `sharedSubscription.ts`), então
 * abrir esta seção não custa um snapshot novo quando a anamnese ou os orçamentos já estiveram
 * abertos nesta sessão.
 */
export const PatientsModule: React.FC<PatientsModuleProps> = ({
  clinic,
  catalogProcedures,
  templates,
  currentProfessionalId,
  pedido,
  onPedidoAtendido,
  onAbrirNaAgenda,
}) => {
  /** Visita cujo acompanhamento (com os materiais usados) está aberto. */
  const [acompanhando, setAcompanhando] = useState<Attendance | null>(null);
  /** A visita com mais de um procedimento que acabou de ser confirmada — ver `EscolhaDoRelatorio`. */
  const [relatoriosDaVisita, setRelatoriosDaVisita] = useState<Attendance[] | null>(null);
  const [acompanhamentos, setAcompanhamentos] = useState<EvaluationRecord[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [records, setRecords] = useState<AnamnesisRecord[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [attendances, setAttendances] = useState<Attendance[]>([]);
  const [sessionPlans, setSessionPlans] = useState<SessionPlan[]>([]);
  const [generalQuestions, setGeneralQuestions] = useState<AnamnesisQuestion[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [pacienteAbertoId, setPacienteAbertoId] = useState<string | null>(null);
  const [cadastroAberto, setCadastroAberto] = useState(false);
  const [nomeDoCadastro, setNomeDoCadastro] = useState<string | undefined>(undefined);
  const [formAtendimento, setFormAtendimento] = useState<EstadoDoFormulario | null>(null);
  const [confirmacao, setConfirmacao] = useState<ConfirmRequest | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  /** Só os cadastros por completar — o quadro âmbar da lista, ou a pendência vinda da Hoje. */
  const [soPendentes, setSoPendentes] = useState(false);
  /** O filtro do topo da lista. Aqui, e não na lista, para continuar valendo na volta da página dela. */
  const [filtro, setFiltro] = useState<FiltroDaLista>('todas');
  /** Pares que a equipe disse que não são a mesma pessoa, por `chavePar`. */
  const [paresDistintos, setParesDistintos] = useState<string[]>([]);
  const [repetidosAbertos, setRepetidosAbertos] = useState(false);
  /** O arquivo: quem foi excluída tendo documentos, e a página aberta de uma delas. */
  const [arquivadas, setArquivadas] = useState<Patient[]>([]);
  const [arquivadasCarregando, setArquivadasCarregando] = useState(true);
  const [arquivadaAbertaId, setArquivadaAbertaId] = useState<string | null>(null);
  const [documentosDoArquivo, setDocumentosDoArquivo] = useState<DocumentosDoArquivo | null>(null);
  /** Aviso de que algo deu certo — "Fulana foi para o arquivo". O erro tem o banner dele. */
  const [aviso, setAviso] = useState<string | null>(null);
  /** A junção em andamento. Sem `b`, o painel pede a outra. */
  const [juncao, setJuncao] = useState<{ a: LinhaDePaciente; b?: LinhaDePaciente } | null>(null);
  const recibosCtx = useRecibos();
  /** Juntar, arquivar e excluir levam as fichas de saúde junto: são de quem as alcança. */
  const podeJuntarEArquivar = posso('saude');

  useEffect(() => {
    const unsubPacientes = subscribeToPatients(
      (data) => {
        setPatients(data);
        setCarregando(false);
      },
      // Sem isso, uma falha de rede deixaria a lista presa em "Carregando..." para sempre.
      () => setCarregando(false)
    );
    const unsubFichas = subscribeToAnamnesisRecords(setRecords);
    const unsubOrcamentos = subscribeToQuotes(setQuotes);
    const unsubPerguntas = subscribeToGeneralQuestions(setGeneralQuestions);
    // As duas coleções novas caem no `allow ... if false` do catch-all enquanto as regras não
    // subirem; o erro fica no console e o resto da seção continua de pé.
    const unsubAtendimentos = subscribeToAttendances(setAttendances, (e) =>
      setErro(`Não foi possível carregar os atendimentos: ${e.message}`)
    );
    const unsubPlanos = subscribeToSessionPlans(setSessionPlans);
    const unsubDistintos = subscribeToParesDistintos(setParesDistintos);
    const unsubArquivadas = subscribeToPacientesArquivadas(
      (data) => {
        setArquivadas(data);
        setArquivadasCarregando(false);
      },
      () => setArquivadasCarregando(false)
    );

    return () => {
      unsubPacientes();
      unsubFichas();
      unsubOrcamentos();
      unsubPerguntas();
      unsubAtendimentos();
      unsubPlanos();
      unsubDistintos();
      unsubArquivadas();
    };
  }, []);

  /** A paciente aberta no arquivo — some sozinha se ela sair de lá (tirada ou excluída). */
  const arquivadaAberta = useMemo(
    () => (arquivadaAbertaId ? arquivadas.find((p) => p.id === arquivadaAbertaId) || null : null),
    [arquivadaAbertaId, arquivadas]
  );

  /** Os documentos dela no arquivo, lidos só enquanto a página está aberta. */
  useEffect(() => {
    if (!arquivadaAberta) {
      setDocumentosDoArquivo(null);
      return;
    }
    return subscribeToDocumentosDoArquivo(arquivadaAberta.id, setDocumentosDoArquivo, (e) =>
      setErro(`Não foi possível carregar os documentos do arquivo: ${e.message}`)
    );
  }, [arquivadaAberta?.id]);

  /** O aviso de sucesso some sozinho — é confirmação, não tarefa. */
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 6000);
    return () => clearTimeout(t);
  }, [aviso]);

  /**
   * A lista não é só `patients`: quem recebeu um orçamento avulso (nome digitado na hora, sem
   * cadastro) também aparece, marcado como pendente. Ver `utils/patientsPanel.ts`.
   */
  const linhas = useMemo(
    () => montarLinhasDePacientes({ patients, records, quotes, atendimentos: attendances }),
    [patients, records, quotes, attendances]
  );

  /** Os pares que parecem ser a mesma pessoa — as duas Heloíses. Ver `utils/pacientesRepetidos.ts`. */
  const repetidos = useMemo(
    () => paresRepetidos(linhas, new Set(paresDistintos)),
    [linhas, paresDistintos]
  );

  /**
   * Quem não tem cadastro abre a página como qualquer outro, com um cadastro provisório montado
   * do nome. Nada é gravado por isso: o documento em `patients` só nasce quando a equipe salva os
   * dados pessoais ali — ou quando lança o primeiro atendimento — e aí já com este id.
   */
  const pacienteAberto = useMemo(() => {
    if (!pacienteAbertoId) return null;
    const cadastrado = patients.find((p) => p.id === pacienteAbertoId);
    if (cadastrado) return cadastrado;
    const linha = linhas.find((l) => l.id === pacienteAbertoId);
    return linha ? pacienteProvisorio(linha) : null;
  }, [pacienteAbertoId, patients, linhas]);

  const idsCadastrados = useMemo(() => new Set(patients.map((p) => p.id)), [patients]);
  const pacienteAbertoCadastrado = !!pacienteAberto && idsCadastrados.has(pacienteAberto.id);

  /**
   * Os acompanhamentos dela, pela mesma consulta por paciente — a página usa só as fotos da sessão,
   * que são o "depois" do antes e depois. Sem cadastro não há acompanhamento: ele nasce de um
   * atendimento, e o atendimento cria o cadastro.
   */
  useEffect(() => {
    if (!pacienteAberto || !pacienteAbertoCadastrado) {
      setAcompanhamentos([]);
      return;
    }
    return subscribeToRegistrosDeFicha(
      'acompanhamento',
      { pacienteId: pacienteAberto.id },
      setAcompanhamentos
    );
  }, [pacienteAberto?.id, pacienteAbertoCadastrado]);

  /** O cadastro dele ainda não existe — o formulário de atendimento avisa que vai criá-lo. */
  const cadastroSeraCriado = !!pacienteAberto && !idsCadastrados.has(pacienteAberto.id);

  /**
   * O histórico de quem está com a página aberta. O vínculo por id resolve o caso normal; o nome
   * cobre os documentos que não têm a quem apontar — o orçamento avulso, emitido antes de o
   * cadastro existir, e a ficha cujo cadastro foi excluído depois. Sem isso a página de quem
   * ainda não tem cadastro abriria vazia, justamente a de quem só tem histórico.
   */
  const doPacienteAberto = useMemo(() => {
    if (!pacienteAberto) {
      return { fichas: [], orcamentos: [], atendimentos: [], planos: [], recibos: [] };
    }
    const dele = pertenceA(pacienteAberto, idsCadastrados);

    const orcamentos = quotes.filter(dele);
    const idsDosOrcamentos = new Set(orcamentos.map((q) => q.id));
    return {
      fichas: records.filter(dele),
      orcamentos,
      atendimentos: attendances
        .filter(dele)
        .sort((a, b) => instanteDoAtendimento(b) - instanteDoAtendimento(a)),
      planos: sessionPlans.filter((p) => p.pacienteId === pacienteAberto.id),
      // O recibo de um orçamento dela é dela, mesmo que quem pagou tenha sido outra pessoa
      recibos: (recibosCtx?.recibos ?? []).filter(
        (r) => dele(r) || (!!r.quoteId && idsDosOrcamentos.has(r.quoteId))
      ),
    };
  }, [records, quotes, attendances, sessionPlans, pacienteAberto, idsCadastrados, recibosCtx?.recibos]);

  /** O palpite de procedimento quando o paciente ainda não tem atendimento nenhum. */
  const ultimaAnamnese = useMemo(() => {
    const maisRecente = [...doPacienteAberto.fichas].sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    )[0];
    return maisRecente
      ? {
          procedimentoId: maisRecente.procedimentoId,
          procedimentoNome: maisRecente.procedimentoNome,
        }
      : undefined;
  }, [doPacienteAberto.fichas]);

  const abrirCadastro = (nomeInicial?: string) => {
    setNomeDoCadastro(nomeInicial);
    setCadastroAberto(true);
  };

  /**
   * Atende o pedido de quem chegou de fora — a busca global escolhendo uma paciente, ou
   * "Nova paciente". Consome e avisa, para não reagir de novo a cada render.
   */
  useEffect(() => {
    if (!pedido) return;
    // Quem chega de fora vem ver uma paciente ativa: a página do arquivo, se aberta, fecha.
    setArquivadaAbertaId(null);
    if (pedido.pacienteId) setPacienteAbertoId(pedido.pacienteId);
    if (pedido.filtro === 'pendentes') {
      setPacienteAbertoId(null);
      setSoPendentes(true);
      setFiltro('todas');
    }
    if (pedido.criarNovo) abrirCadastro();
    onPedidoAtendido?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido?.nonce]);

  // ==========================================
  // ATENDIMENTOS
  // ==========================================

  /**
   * Grava a visita e tudo o que ela arrasta junto — cadastro de quem só existia como nome, plano
   * novo do formulário e o fechamento das anamneses da visita.
   *
   * A sequência mora em `services/attendanceWorkflow.ts` porque a agenda é um segundo lugar de onde se
   * lança atendimento, e duas cópias dela acabariam divergindo. As fichas já estão aqui em memória,
   * então vão junto e poupam a leitura que o workflow faria sozinho.
   */
  const handleSalvarAtendimento = async (
    registros: Attendance[],
    planoNovo?: SessionPlan,
    opcoes?: { limparConfirmacao?: boolean; removidos?: Attendance[] }
  ) => {
    await salvarAtendimento({
      registros,
      removidos: opcoes?.removidos,
      planoNovo,
      pacienteACriar:
        pacienteAberto && !idsCadastrados.has(pacienteAberto.id) ? pacienteAberto : undefined,
      anamneses: records,
      limparConfirmacao: opcoes?.limparConfirmacao,
    });
    const [registro] = registros;
    // Pedida pelo painel da anamnese "Sem avaliação": a visita existia só para levar o relatório.
    if (formAtendimento?.paraAcompanhar && ehRealizado(registro)) {
      if (registros.length > 1) setRelatoriosDaVisita(registros);
      else setAcompanhando(registro);
    }
    // Compareceu: o relatório é o passo seguinte, e é agora que a profissional lembra. Com mais de
    // um procedimento, a janela oferece o relatório de cada um.
    if (formAtendimento?.modo === 'confirmacao' && posso('saude')) {
      if (registros.length > 1) {
        setRelatoriosDaVisita(registros);
      } else {
        const pergunta = perguntaDoAcompanhamento(formAtendimento.atendimento, registro, setAcompanhando);
        if (pergunta) setConfirmacao(pergunta);
      }
    }
  };


  const abrirFormulario = (estado: EstadoDoFormulario) => {
    setErro(null);
    setFormAtendimento(estado);
  };

  /** Desfecho sem formulário: só o status muda. */
  /** Os atendimentos da visita de `a` — Compareceu, Faltou, Remarcar e Editar valem para todos. */
  const visitaDe = (a: Attendance) => membrosDaVisita(a, doPacienteAberto.atendimentos);

  const marcarStatus = async (a: Attendance, status: Attendance['status']) => {
    try {
      await salvarVisita(visitaDe(a).map((m) => ({ ...m, status })));
      setErro(null);
    } catch (e) {
      setErro(`Não foi possível atualizar o agendamento: ${(e as Error).message}`);
    }
  };

  /**
   * Remarcar fecha este agendamento como `remarcado` e abre outro com os mesmos dados, menos a
   * data e a hora — que são justamente o que a pessoa vai escolher de novo.
   */
  const handleRemarcar = async (a: Attendance) => {
    const membros = visitaDe(a);
    await marcarStatus(a, 'remarcado');
    // A visita inteira volta ao formulário, como semente de uma visita nova (outro grupo).
    abrirFormulario({
      modo: 'novo',
      atendimento: { ...visitaComoUmAtendimento(membros), grupoId: undefined, data: '', hora: undefined },
    });
  };

  const pedirExclusaoDeAtendimento = (a: Attendance) => {
    const impedida = avisoDeExclusaoComRelatorio(a);
    if (impedida) {
      setConfirmacao(impedida);
      return;
    }
    setConfirmacao({
      titulo: 'Excluir este atendimento?',
      mensagem: `${nomeDosProcedimentos(a)} — ${a.data.split('-').reverse().join('/')}.\n\nO registro e as observações${
        dependentesDoAtendimento(a) ? `${dependentesDoAtendimento(a)},` : ''
      } somem para sempre. Se ele fazia parte de um plano, as sessões seguintes são renumeradas sozinhas.`,
      textoConfirmar: 'Excluir atendimento',
      onConfirmar: async () => {
        try {
          await deleteAttendance(a);
          setErro(null);
        } catch (e) {
          setErro(`Não foi possível excluir o atendimento: ${(e as Error).message}`);
        }
      },
    });
  };

  const alternarEncerramentoDoPlano = async (plano: SessionPlan, encerrar: boolean) => {
    try {
      await saveSessionPlan({
        ...plano,
        // String vazia e não `undefined`: `cleanForFirestore` descarta o undefined e o
        // `merge: true` deixaria o encerramento antigo intacto, reabrindo nada.
        encerradoEm: encerrar ? new Date().toISOString() : '',
      });
      setErro(null);
    } catch (e) {
      setErro(`Não foi possível atualizar o plano: ${(e as Error).message}`);
    }
  };

  const pedirExclusaoDoPlano = (plano: SessionPlan) => {
    const doPlano = attendances.filter((a) => pertenceAoPlano(a, plano.id));
    setConfirmacao({
      titulo: `Excluir o plano de ${plano.procedimentoNome}?`,
      mensagem:
        doPlano.length === 0
          ? 'O plano não tem nenhuma sessão registrada, então nada mais sai junto.'
          : `As ${doPlano.length} sessões continuam no histórico, viram atendimentos avulsos e perdem a numeração. O que se perde é o agrupamento e o total contratado.`,
      textoConfirmar: 'Excluir plano',
      onConfirmar: async () => {
        try {
          await deleteSessionPlan(plano.id, doPlano);
          setErro(null);
        } catch (e) {
          setErro(`Não foi possível excluir o plano: ${(e as Error).message}`);
        }
      },
    });
  };

  /**
   * Excluir sempre funciona. Sem documento nenhum, o cadastro é apagado. Com documentos, ela e
   * tudo o que é dela vão para o 📁 Arquivo e somem das outras seções — ver
   * `utils/arquivoDePacientes.ts`. O aviso diz qual dos dois vai acontecer, com os números, e para
   * isso a exclusão é preparada antes (lê as avaliações e os relatórios, que não estão em memória).
   */
  const pedirExclusao = async (linha: LinhaDePaciente) => {
    let preparo: Awaited<ReturnType<typeof prepararExclusao>>;
    try {
      preparo = await prepararExclusao({
        linha,
        arquivadas,
        idsCadastrados,
        emMemoria: {
          fichas: records,
          orcamentos: quotes,
          recibos: recibosCtx?.recibos ?? [],
          atendimentos: attendances,
          planos: sessionPlans,
        },
      });
    } catch (e) {
      setErro(`Não foi possível conferir os documentos de ${linha.nome}: ${(e as Error).message}`);
      return;
    }

    const { plano } = preparo;
    const vaiParaOArquivo = plano.documentos.length > 0;
    const resumo = resumoDosTotais(plano.totais) || 'um plano de sessões';
    const agenda =
      plano.totais.agendamentos > 0
        ? ' Os agendamentos dela saem da agenda (e do Google Agenda).'
        : '';

    setConfirmacao({
      titulo: `Excluir ${linha.nome}?`,
      mensagem: vaiParaOArquivo
        ? `Ela tem ${resumo}.\n\nO cadastro e esses documentos vão para o 📁 Arquivo, aqui na lista de Pacientes, e saem de todas as outras seções — anamneses, orçamentos, agenda, fichas e financeiro.${agenda}\n\nNo arquivo dá para consultar tudo, tirar de lá ou excluir de vez.`
        : 'Ela não tem nenhum documento, então o cadastro é apagado para sempre.',
      textoConfirmar: vaiParaOArquivo ? 'Excluir e arquivar' : 'Excluir cadastro',
      onConfirmar: async () => {
        try {
          const resultado = await excluirPaciente(preparo);
          setErro(null);
          setAviso(
            resultado === 'arquivada'
              ? `${linha.nome} foi para o 📁 Arquivo, com os documentos dela.`
              : `O cadastro de ${linha.nome} foi apagado.`
          );
        } catch (e) {
          setErro(`Não foi possível excluir ${linha.nome}: ${(e as Error).message}`);
        }
      },
    });
  };

  /** Tirar do arquivo: ela e os documentos voltam para onde estavam. */
  const pedirSaidaDoArquivo = (paciente: Patient) => {
    setConfirmacao({
      titulo: `Tirar ${paciente.nome} do arquivo?`,
      mensagem:
        'Ela volta para a lista de Pacientes, e os documentos voltam para as seções de onde ' +
        'saíram. Agendamentos que ainda não passaram voltam para a agenda.',
      textoConfirmar: 'Tirar do arquivo',
      tom: 'neutro',
      onConfirmar: async () => {
        try {
          await tirarDoArquivo(paciente);
          setErro(null);
          setArquivadaAbertaId(null);
          setFiltro('todas');
          setAviso(`${paciente.nome} saiu do arquivo e voltou para a lista.`);
        } catch (e) {
          setErro(`Não foi possível tirar ${paciente.nome} do arquivo: ${(e as Error).message}`);
        }
      },
    });
  };

  /** Excluir de dentro do arquivo: apaga tudo, de vez — a paciente de teste. */
  const pedirExclusaoDefinitiva = (paciente: Patient) => {
    const resumo = resumoDosTotais(paciente.arquivoTotais);
    setConfirmacao({
      titulo: `Excluir ${paciente.nome} permanentemente?`,
      mensagem:
        `O cadastro e os documentos dela${resumo ? ` (${resumo})` : ''} são apagados para sempre.\n\n` +
        'Não há como desfazer, e os links de anamnese, orçamento ou documento que ela recebeu deixam de abrir. Os contratos e termos que ela aceitou são apagados junto com o registro do aceite: baixe os PDFs antes, se precisar deles.',
      textoConfirmar: 'Excluir permanentemente',
      onConfirmar: async () => {
        try {
          await excluirDoArquivo(paciente);
          setErro(null);
          setArquivadaAbertaId(null);
          setAviso(`${paciente.nome} foi excluída permanentemente.`);
        } catch (e) {
          setErro(`Não foi possível excluir ${paciente.nome}: ${(e as Error).message}`);
        }
      },
    });
  };

  /**
   * Junta os dois e, se a página aberta era a do cadastro que saiu, passa para o que ficou — a
   * pessoa é a mesma, e a página dela continua na tela.
   */
  const handleJuntar = async (
    principal: LinhaDePaciente,
    outro: LinhaDePaciente,
    escolhas: EscolhasDaJuncao
  ) => {
    const final = await juntarPacientes({
      principal: principal.patient || pacienteProvisorio(principal),
      outro: outro.patient || pacienteProvisorio(outro),
      outroTemCadastro: !!outro.patient,
      escolhas,
      idsCadastrados,
      emMemoria: {
        fichas: records,
        orcamentos: quotes,
        recibos: recibosCtx?.recibos ?? [],
        atendimentos: attendances,
        planos: sessionPlans,
      },
    });
    setErro(null);
    if (pacienteAbertoId === outro.id || pacienteAbertoId === principal.id) {
      setPacienteAbertoId(final.id);
    }
  };

  const descartarRepetido = (par: { chave: string }) => marcarComoDistintos(par.chave);

  /** Os dois painéis da junção — montados nas duas telas, a lista e a página da paciente. */
  const paineisDaJuncao = (
    <>
      <CadastrosRepetidosPanel
        aberto={repetidosAbertos}
        pares={repetidos}
        onFechar={() => setRepetidosAbertos(false)}
        onJuntar={(par) => setJuncao({ a: par.a, b: par.b })}
        onDescartar={descartarRepetido}
      />
      {/* Depois dos repetidos, e não dentro: abre por cima deles, e ao fechar a equipe volta à
          lista de pares de onde veio. */}
      <JuntarPacientesPanel
        par={juncao}
        linhas={linhas}
        onFechar={() => setJuncao(null)}
        onJuntar={handleJuntar}
      />
    </>
  );

  const bannerDeErro = (erro || aviso) && (
    <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6 flex flex-col gap-2">
      {erro && <p className="px-4 py-3 rounded-[14px] bg-danger-bg text-[14px] text-danger">{erro}</p>}
      {aviso && (
        <p role="status" className="px-4 py-3 rounded-[14px] bg-ok-bg text-[14px] text-ok">
          {aviso}
        </p>
      )}
    </div>
  );

  if (arquivadaAberta) {
    return (
      <>
        {bannerDeErro}
        <PacienteArquivadaView
          paciente={arquivadaAberta}
          documentos={documentosDoArquivo}
          clinic={clinic}
          catalogProcedures={catalogProcedures}
          templates={templates}
          todosPacientes={patients}
          onVoltar={() => setArquivadaAbertaId(null)}
          onTirarDoArquivo={() => pedirSaidaDoArquivo(arquivadaAberta)}
          onExcluirDeVez={() => pedirExclusaoDefinitiva(arquivadaAberta)}
        />
        <ConfirmDialog pedido={confirmacao} onFechar={() => setConfirmacao(null)} />
      </>
    );
  }

  if (pacienteAberto) {
    return (
      <>
        {bannerDeErro}

        <PatientDetailView
          patient={pacienteAberto}
          records={doPacienteAberto.fichas}
          quotes={doPacienteAberto.orcamentos}
          recibos={doPacienteAberto.recibos}
          atendimentos={doPacienteAberto.atendimentos}
          planos={doPacienteAberto.planos}
          acompanhamentos={acompanhamentos}
          todosPacientes={patients}
          templates={templates}
          generalQuestions={generalQuestions}
          clinic={clinic}
          catalogProcedures={catalogProcedures}
          currentProfessionalId={currentProfessionalId}
          onVoltar={() => setPacienteAbertoId(null)}
          onSalvarPaciente={savePatient}
          onJuntarComOutro={
            podeJuntarEArquivar
              ? () => {
                  const linha = linhas.find((l) => l.id === pacienteAberto.id);
                  if (linha) setJuncao({ a: linha });
                }
              : undefined
          }
          onSalvarFicha={saveAnamnesisRecord}
          onExcluirFicha={deleteAnamnesisRecord}
          onNovoAtendimento={() => abrirFormulario({ modo: 'novo' })}
          onEditarAtendimento={(a) => abrirFormulario({ modo: 'edicao', atendimento: a })}
          onExcluirAtendimento={pedirExclusaoDeAtendimento}
          onConfirmarAtendimento={(a) =>
            abrirFormulario({ modo: 'confirmacao', atendimento: a })
          }
          onAcompanhamentoAtendimento={setAcompanhando}
          onFaltouAtendimento={(a) => marcarStatus(a, 'faltou')}
          onRemarcarAtendimento={handleRemarcar}
          onAdicionarSessao={(planoId) => abrirFormulario({ modo: 'novo', planoFixoId: planoId })}
          onEncerrarPlano={(p) => alternarEncerramentoDoPlano(p, true)}
          onReabrirPlano={(p) => alternarEncerramentoDoPlano(p, false)}
          onExcluirPlano={pedirExclusaoDoPlano}
          onAgendar={(alvo) =>
            abrirFormulario({
              modo: 'novo',
              atendimento: sementeDoAgendamento({
                ...alvo,
                pacienteId: pacienteAberto.id,
                pacienteNome: pacienteAberto.nome,
                professionalId: alvo.professionalId || currentProfessionalId,
              }),
            })
          }
          onRegistrarVisita={(origem) =>
            abrirFormulario({
              modo: 'novo',
              atendimento: sementeDaVisita(origem),
              paraAcompanhar: true,
            })
          }
          onAbrirNaAgenda={(a) => onAbrirNaAgenda?.(a)}
        />

        {/* `atendimentosDaClinica` sai de graça: a aba já assina a coleção inteira, e choque de
            horário é pergunta sobre a agenda toda, não sobre este paciente. */}
        <AttendanceFormModal
          isOpen={!!formAtendimento}
          onClose={() => setFormAtendimento(null)}
          patient={pacienteAberto}
          atendimentosDaClinica={attendances}
          clinic={clinic}
          salas={salasDaClinica(clinic)}
          cadastroSeraCriado={cadastroSeraCriado}
          atendimentos={doPacienteAberto.atendimentos}
          planos={doPacienteAberto.planos}
          quotes={doPacienteAberto.orcamentos}
          procedures={catalogProcedures}
          professionals={clinic.professionals || []}
          professionalIdPadrao={currentProfessionalId}
          ultimaAnamnese={ultimaAnamnese}
          atendimento={formAtendimento?.atendimento}
          grupo={
            formAtendimento?.atendimento && formAtendimento.modo !== 'novo'
              ? visitaDe(formAtendimento.atendimento)
              : undefined
          }
          modo={formAtendimento?.modo || 'novo'}
          planoFixoId={formAtendimento?.planoFixoId}
          soVisitaFeita={formAtendimento?.paraAcompanhar}
          onSalvar={handleSalvarAtendimento}
          onAvisoDoLink={setErro}
        />

        {relatoriosDaVisita && !acompanhando && (
          <EscolhaDoRelatorio
            visita={relatoriosDaVisita}
            atendimentosAoVivo={doPacienteAberto.atendimentos}
            onAbrir={setAcompanhando}
            onFechar={() => setRelatoriosDaVisita(null)}
          />
        )}

        {acompanhando && (
          <FichaFillModal
            tipo="acompanhamento"
            isOpen
            onClose={() => setAcompanhando(null)}
            alvo={alvoDoAtendimento(acompanhando)}
            paciente={pacienteAberto}
            catalogo={catalogProcedures}
            professionals={clinic.professionals || []}
            clinicProfile={clinic}
          />
        )}

        {paineisDaJuncao}

        <ConfirmDialog pedido={confirmacao} onFechar={() => setConfirmacao(null)} />
      </>
    );
  }

  return (
    <>
      {bannerDeErro}

      <PatientsListView
        linhas={linhas}
        carregando={carregando}
        soPendentes={soPendentes}
        onSoPendentes={setSoPendentes}
        filtro={filtro}
        onFiltro={setFiltro}
        onAbrirPaciente={setPacienteAbertoId}
        onNovoPaciente={posso('agenda') ? abrirCadastro : undefined}
        onExcluirPaciente={podeJuntarEArquivar ? pedirExclusao : undefined}
        arquivadas={arquivadas}
        arquivadasCarregando={arquivadasCarregando}
        onAbrirArquivada={(id) => {
          setArquivadaAbertaId(id);
          window.scrollTo({ top: 0 });
        }}
        onExcluirDoArquivo={pedirExclusaoDefinitiva}
        totalRepetidos={podeJuntarEArquivar ? repetidos.length : 0}
        onVerRepetidos={() => setRepetidosAbertos(true)}
        onJuntarPaciente={podeJuntarEArquivar ? (linha) => setJuncao({ a: linha }) : undefined}
      />

      <NewPatientModal
        isOpen={cadastroAberto}
        onClose={() => setCadastroAberto(false)}
        patients={patients}
        // Ela já existe: em vez de cadastrar de novo, a página dela abre.
        onUsarExistente={(existente) => setPacienteAbertoId(existente.id)}
        nomeInicial={nomeDoCadastro}
        onSalvar={savePatient}
        // Recém-cadastrado, o passo seguinte é quase sempre a primeira ficha ou o orçamento —
        // então a página dele já abre. O Firestore entrega a gravação ao snapshot local antes
        // mesmo de confirmar com o servidor, então o paciente já está na lista aqui.
        onSalvo={(novo) => setPacienteAbertoId(novo.id)}
      />

      {paineisDaJuncao}

      <ConfirmDialog pedido={confirmacao} onFechar={() => setConfirmacao(null)} />
    </>
  );
};
