import React, { useMemo, useState } from 'react';
import {
  ArrowDownAZ,
  CalendarClock,
  Clock,
  Merge,
  MessageCircle,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { buildWhatsAppUrl } from '../../utils/whatsapp';
import { formatDateShortYear, formatarTelefone } from '../../utils/formatters';
import {
  diaDoAgendamento,
  FiltroDaLista,
  filtrarLinhas,
  LinhaDePaciente,
  OrdemDaLista,
  ordenarLinhas,
  ordenarPorAgendamento,
  ROTULO_DA_INTERACAO,
} from '../../utils/patientsPanel';
import { nomeCombina } from '../../utils/pacientesRepetidos';
import { Patient } from '../../types';
import { SkeletonLista } from '../common/Skeleton';
import { ListaDoArquivo } from './ListaDoArquivo';
import {
  AcaoDoMenu,
  Avatar,
  BotaoPilula,
  CampoDeBusca,
  Chip,
  MenuDeAcoes,
  TituloDaTela,
} from '../common/Tinta';

interface PatientsListViewProps {
  /** Já montadas em `PatientsModule` — inclui quem só existe em orçamento ou ficha avulsa. */
  linhas: LinhaDePaciente[];
  carregando: boolean;
  /** Só os cadastros por completar — o quadro âmbar, ou a pendência da tela Hoje. */
  soPendentes: boolean;
  onSoPendentes: (so: boolean) => void;
  /**
   * Todas, só quem já foi atendida, ou só quem tem horário marcado. Mora no `PatientsModule`, e
   * não aqui, para sobreviver à ida até a página de uma paciente e à volta.
   */
  filtro: FiltroDaLista;
  onFiltro: (filtro: FiltroDaLista) => void;
  onAbrirPaciente: (patientId: string) => void;
  /** `nomeInicial` pré-preenche o nome no cadastro — usado quando a busca não achou ninguém. */
  /** Ausente para quem só vê o cadastro. */
  onNovoPaciente?: (nomeInicial?: string) => void;
  /** Ausente para quem não alcança as fichas de saúde — e aí o Arquivo também não aparece. */
  onExcluirPaciente?: (linha: LinhaDePaciente) => void;
  /** Quem foi excluída tendo documentos — o filtro "📁 Arquivo". */
  arquivadas: Patient[];
  arquivadasCarregando: boolean;
  /** A página dela no arquivo — separada de `onAbrirPaciente`, porque o id pode ser o mesmo de
   *  uma linha "sem cadastro" com o mesmo nome. */
  onAbrirArquivada: (pacienteId: string) => void;
  /** "Excluir permanentemente", do "…" da linha do arquivo. */
  onExcluirDoArquivo: (paciente: Patient) => void;
  /** Quantos pares parecem ser a mesma pessoa — o quadro "possíveis cadastros repetidos". */
  totalRepetidos: number;
  onVerRepetidos: () => void;
  /** "Juntar com outro cadastro", do "…" da linha. */
  onJuntarPaciente?: (linha: LinhaDePaciente) => void;
}

/**
 * `curto` é o rótulo do celular: com os nomes inteiros, os chips não cabem em 390px. O título da
 * lista, logo abaixo, diz o nome inteiro.
 */
const FILTROS: { id: FiltroDaLista; rotulo: string; curto: string; titulo: string }[] = [
  { id: 'todas', rotulo: 'Todas', curto: 'Todas', titulo: 'Todas' },
  {
    id: 'com_atendimento',
    rotulo: 'Com atendimento',
    curto: 'Atendidas',
    titulo: 'Com histórico de atendimento',
  },
  {
    id: 'com_agendamento',
    rotulo: 'Com agendamento',
    curto: 'Agendadas',
    titulo: 'Com agendamento futuro',
  },
  { id: 'arquivo', rotulo: '📁 Arquivo', curto: '📁 Arquivo', titulo: 'Arquivo' },
];

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Lista de pacientes — deliberadamente enxuta: a inicial, o nome, quando foi a última vez que a
 * clínica mexeu no assunto. Tudo o mais (fichas, orçamentos, dados pessoais) mora na página da
 * paciente; o WhatsApp e a exclusão do cadastro ficam no "…" da linha.
 *
 * O ponto âmbar marca quem falta completar: ou a pessoa nunca foi cadastrada (só existe como nome
 * num orçamento), ou o cadastro não tem telefone nem e-mail. É um lembrete, não um bloqueio — a
 * página abre igual para todo mundo, e completar os dados continua sendo opcional.
 */
export const PatientsListView: React.FC<PatientsListViewProps> = ({
  linhas,
  carregando,
  soPendentes,
  onSoPendentes,
  filtro,
  onFiltro,
  onAbrirPaciente,
  onNovoPaciente,
  onExcluirPaciente,
  arquivadas,
  arquivadasCarregando,
  onAbrirArquivada,
  onExcluirDoArquivo,
  totalRepetidos,
  onVerRepetidos,
  onJuntarPaciente,
}) => {
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState<OrdemDaLista>('alfabetica');

  const totalPendentes = linhas.filter((l) => l.pendencia).length;
  const comAgendamento = filtro === 'com_agendamento';
  const noArquivo = filtro === 'arquivo';

  /** Os dois quadros falam das pacientes ativas: tocá-los no arquivo volta para elas. */
  const verPacientes = (pendentes: boolean) => {
    if (noArquivo) onFiltro('todas');
    onSoPendentes(pendentes);
  };

  /** O quadro âmbar recorta primeiro; os chips contam o que sobra, para o número bater com a lista. */
  const doQuadro = useMemo(
    () => (soPendentes ? linhas.filter((l) => l.pendencia) : linhas),
    [linhas, soPendentes]
  );
  const base = useMemo(() => filtrarLinhas(doQuadro, filtro), [doQuadro, filtro]);

  const listaFiltrada = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const digitos = termo.replace(/\D/g, '');
    const filtradas = !termo
      ? base
      : base.filter(
          (l) =>
            // Acento não conta: quem procura "heloise" acha a Heloíse, e não cadastra outra.
            nomeCombina(termo, l.nome) ||
            (l.patient?.email || '').toLowerCase().includes(termo) ||
            (!!digitos && (l.contato || '').replace(/\D/g, '').includes(digitos))
        );
    return comAgendamento ? ordenarPorAgendamento(filtradas) : ordenarLinhas(filtradas, ordem);
  }, [base, busca, ordem, comAgendamento]);

  const tituloDoFiltro = FILTROS.find((f) => f.id === filtro)?.titulo || 'Todas';
  const tituloDaLista =
    filtro === 'todas'
      ? soPendentes
        ? 'Por completar'
        : 'Todas'
      : `${tituloDoFiltro}${soPendentes ? ' · por completar' : ''}`;

  return (
    <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6 lg:pt-8 pb-6 flex flex-col gap-4">
      <TituloDaTela
        titulo="Pacientes"
        acao={
          onNovoPaciente && (
            <BotaoPilula icone={UserPlus} onClick={() => onNovoPaciente()}>
              <span className="sm:hidden">Nova</span>
              <span className="hidden sm:inline">Nova paciente</span>
            </BotaoPilula>
          )
        }
      />

      <CampoDeBusca
        variante="pilula"
        valor={busca}
        onMudar={setBusca}
        placeholder="Nome, telefone ou e-mail"
        rotulo="Buscar paciente por nome, telefone ou e-mail"
      />

      {/* Dois números, cada um com o seu bloco: o total em preto, o que falta em âmbar. Tocar no
          âmbar mostra só quem falta — é a porta de entrada para completar os cadastros. */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => verPacientes(false)}
          aria-pressed={!noArquivo && !soPendentes}
          className="rounded-[18px] bg-ink text-white px-4 py-3.5 text-left"
        >
          <span className="block text-[26px] font-bold tabular-nums leading-tight">{linhas.length}</span>
          <span className="block text-[13px] font-medium text-cream/75">
            {linhas.length === 1 ? 'paciente' : 'pacientes'}
          </span>
        </button>
        {totalPendentes > 0 ? (
          <button
            type="button"
            onClick={() => verPacientes(noArquivo || !soPendentes)}
            aria-pressed={!noArquivo && soPendentes}
            className={`rounded-[18px] px-4 py-3.5 text-left border transition-colors ${
              soPendentes ? 'bg-warn text-white border-warn' : 'bg-warn-bg border-warn-line text-warn'
            }`}
          >
            <span className="block text-[26px] font-bold tabular-nums leading-tight">{totalPendentes}</span>
            <span className="block text-[13px] font-medium">
              {soPendentes ? 'por completar · ver todas' : 'por completar →'}
            </span>
          </button>
        ) : (
          <div className="rounded-[18px] bg-card border border-ink/8 px-4 py-3.5">
            <span className="block text-[26px] font-bold tabular-nums leading-tight text-ink">0</span>
            <span className="block text-[13px] font-medium text-ink-soft">cadastros por completar</span>
          </div>
        )}
      </div>

      {/* Some quando não há nada: os pares que a equipe disse que são pessoas diferentes não
          contam, então zerar é possível e é o normal. */}
      {totalRepetidos > 0 && (
        <button
          type="button"
          onClick={onVerRepetidos}
          className="flex items-center gap-3 rounded-[18px] bg-warn-bg border border-warn-line text-warn px-4 py-3 text-left"
        >
          <Merge className="w-5 h-5 shrink-0" />
          <span className="flex-1 min-w-0 text-[14px] font-semibold">
            {totalRepetidos === 1
              ? '1 possível cadastro repetido'
              : `${totalRepetidos} possíveis cadastros repetidos`}
          </span>
          <span aria-hidden className="text-[14px] font-semibold">
            →
          </span>
        </button>
      )}

      {/* O filtro. Quebra linha no celular estreito em vez de deslizar: um chip escondido pela
          borda é um filtro que ninguém acha — o Arquivo, o último, seria o primeiro a sumir. */}
      <div role="group" aria-label="Filtrar pacientes" className="flex flex-wrap gap-2">
        {FILTROS.filter((f) => f.id !== 'arquivo' || onExcluirPaciente).map((f) => (
          <Chip key={f.id} ativo={filtro === f.id} onClick={() => onFiltro(f.id)} title={f.titulo}>
            <span className="sm:hidden">{f.curto}</span>
            <span className="hidden sm:inline">{f.rotulo}</span>
            <span className={`tabular-nums ${filtro === f.id ? 'text-white/70' : 'text-ink-soft'}`}>
              {f.id === 'arquivo' ? arquivadas.length : filtrarLinhas(doQuadro, f.id).length}
            </span>
          </Chip>
        ))}
      </div>

      {noArquivo ? (
        <ListaDoArquivo
          arquivadas={arquivadas}
          carregando={arquivadasCarregando}
          busca={busca}
          onAbrir={onAbrirArquivada}
          onExcluirDeVez={onExcluirDoArquivo}
        />
      ) : (
        <>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-sans text-[16px] font-bold text-ink min-w-0">
            {tituloDaLista}
            {listaFiltrada.length !== base.length && (
              <span className="font-medium text-ink-soft"> · {listaFiltrada.length} na busca</span>
            )}
          </h2>
          {comAgendamento ? (
            // Aqui a ordem é a da agenda, e não se troca: o horário mais próximo primeiro.
            <span className="inline-flex items-center gap-1.5 min-h-[40px] shrink-0 text-[14px] font-semibold text-ink-soft">
              <CalendarClock className="w-4 h-4" />
              Mais próximos
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setOrdem(ordem === 'alfabetica' ? 'interacao' : 'alfabetica')}
              title={
                ordem === 'alfabetica'
                  ? 'Ordenado por nome — toque para ordenar pela anamnese, orçamento ou atendimento mais recente'
                  : 'Ordenado pela interação mais recente — toque para ordenar por nome'
              }
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2 -mr-2 rounded-lg text-[14px] font-semibold text-ink-soft hover:text-ink transition-colors"
            >
              {ordem === 'alfabetica' ? (
                <>
                  <ArrowDownAZ className="w-4 h-4" />
                  A–Z
                </>
              ) : (
                <>
                  <Clock className="w-4 h-4" />
                  Recentes
                </>
              )}
            </button>
          )}
        </div>

        {/* Lista */}
        {carregando ? (
          <SkeletonLista linhas={7} />
        ) : listaFiltrada.length === 0 ? (
          <div className="rounded-[20px] bg-card border border-ink/8 py-12 px-5 text-center">
            <Users className="w-8 h-8 text-ink-soft mx-auto mb-3" />
            <p className="text-[14px] text-ink-soft">
              {linhas.length === 0
                ? onNovoPaciente
                  ? 'Nenhum paciente cadastrado ainda. Use "Nova paciente" acima — ou eles entram aqui sozinhos ao preencher a primeira anamnese.'
                  : 'Nenhum paciente cadastrado ainda.'
                : busca.trim()
                ? 'Nenhum paciente encontrado com essa busca.'
                : comAgendamento
                ? soPendentes
                  ? 'Nenhum cadastro por completar com agendamento marcado.'
                  : 'Nenhuma paciente com agendamento de hoje em diante.'
                : filtro === 'com_atendimento'
                ? soPendentes
                  ? 'Nenhum cadastro por completar com atendimento registrado.'
                  : 'Nenhuma paciente com atendimento registrado ainda.'
                : 'Nenhum cadastro por completar.'}
            </p>

            {/* Buscar e não achar é justamente quando se descobre que o paciente ainda não existe —
                o nome procurado já vai preenchido no cadastro. */}
            {onNovoPaciente && linhas.length > 0 && !!busca.trim() && (
              <button
                type="button"
                onClick={() => onNovoPaciente(busca.trim())}
                className="mt-3 text-[14px] font-semibold text-ink underline underline-offset-2"
              >
                Cadastrar "{busca.trim()}" como paciente novo
              </button>
            )}
          </div>
        ) : (
          <ul className="flex flex-col">
            {listaFiltrada.map((linha) => {
              const whatsAppUrl = buildWhatsAppUrl(linha.contato);
              const semCadastro = linha.pendencia === 'sem_cadastro';

              const acoes: AcaoDoMenu[] = [];
              if (whatsAppUrl) {
                acoes.push({
                  rotulo: 'Conversar no WhatsApp',
                  icone: MessageCircle,
                  onClick: () => window.open(whatsAppUrl, '_blank', 'noopener,noreferrer'),
                });
              }
              if (onJuntarPaciente) {
                acoes.push({
                  rotulo: 'Juntar com outro cadastro',
                  icone: Merge,
                  descricao: 'Quando ela tem dois cadastros',
                  onClick: () => onJuntarPaciente(linha),
                });
              }
              // Com ou sem cadastro. Quem tem documentos vai, com eles, para o arquivo; o aviso diz
              // qual dos dois vai acontecer antes de acontecer.
              if (onExcluirPaciente) {
                acoes.push({
                  rotulo: 'Excluir paciente',
                  icone: Trash2,
                  tom: 'perigo',
                  onClick: () => onExcluirPaciente(linha),
                });
              }

              // A legenda muda com o filtro: cada recorte mostra o que fez a linha entrar nele.
              const agendamento = comAgendamento ? linha.proximoAgendamento : undefined;
              const ultimo = filtro === 'com_atendimento' ? linha.ultimoAtendimento : undefined;
              const sub = agendamento
                ? `${agendamento.procedimento}${linha.contato ? ` · ${formatarTelefone(linha.contato)}` : ''}`
                : ultimo
                ? `${plural(linha.totalAtendimentos, 'atendimento', 'atendimentos')} · último ${formatDateShortYear(
                    ultimo.data
                  )} · ${ultimo.procedimento}`
                : linha.ultimaInteracao
                ? `${formatDateShortYear(linha.ultimaInteracao.data)} · ${
                    ROTULO_DA_INTERACAO[linha.ultimaInteracao.tipo]
                  }${linha.contato ? ` · ${formatarTelefone(linha.contato)}` : ''}`
                : formatarTelefone(linha.contato) || 'Sem telefone nem e-mail';

              return (
                <li key={linha.id} className="flex items-center gap-2 border-b border-ink/8">
                  {/* A página abre igual para todos. Quem não tem cadastro abre com um provisório,
                      montado do nome — o histórico dele é real, só o documento é que não existe. */}
                  <button
                    type="button"
                    onClick={() => onAbrirPaciente(linha.id)}
                    className="flex-1 min-w-0 flex items-center gap-3 py-3 text-left group"
                    title={`Abrir a página de ${linha.nome}`}
                  >
                    <Avatar nome={linha.nome} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-bold text-ink truncate group-hover:underline underline-offset-2">
                        {linha.nome}
                      </span>
                      <span className="block text-[13px] text-ink-soft truncate">
                        {linha.pendencia && (
                          <span className="font-semibold text-warn">
                            {semCadastro ? 'sem cadastro · ' : 'sem contato · '}
                          </span>
                        )}
                        {sub}
                      </span>
                    </span>
                    {/* A data do agendamento, à direita e em destaque — é o que se procura neste filtro. */}
                    {agendamento && (
                      <span className="shrink-0 text-right">
                        <span className="block text-[14px] font-bold text-ink whitespace-nowrap">
                          {diaDoAgendamento(agendamento.data)}
                        </span>
                        {agendamento.hora && (
                          <span className="block text-[13px] text-ink-soft tabular-nums">
                            {agendamento.hora}
                          </span>
                        )}
                      </span>
                    )}
                    {linha.pendencia && (
                      <span
                        className="w-2 h-2 rounded-full bg-[#D97706] shrink-0"
                        aria-label="Cadastro por completar"
                      />
                    )}
                  </button>

                  {acoes.length > 0 && (
                    <MenuDeAcoes
                      tom="discreto"
                      acoes={acoes}
                      rotulo={`Mais ações para ${linha.nome}`}
                      titulo={linha.nome}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
        </>
      )}
    </div>
  );
};
