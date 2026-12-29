import React, { useEffect, useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  FilePlus2,
  Home,
  LayoutGrid,
  LogOut,
  NotebookPen,
  Package,
  Plus,
  Settings,
  Share2,
  Syringe,
  UserPlus,
  Users,
  Wallet,
  X,
  FileSignature,
} from 'lucide-react';
import { AppView } from '../types';
import { BottomSheet, ItemDaFolha } from './common/BottomSheet';
import { Avatar } from './common/Tinta';
import { useTravarRolagem, useVoltarFecha } from '../hooks/useVoltarFecha';
import { ehAbaDasFichas } from '../utils/abasDasFichas';
import type { AcaoDeCriacao } from '../utils/telasDaFuncao';
import { posso, possoAbrir, possoCriar } from '../lib/estadoDaClinica';

/**
 * A navegação do celular.
 *
 * A barra de baixo põe os quatro destinos do dia a um toque, e tudo o mais a dois. No redesign
 * ela deixou de ser uma faixa clara colada na borda e virou um bloco preto flutuante, com o "+"
 * em bronze no meio: a barra clara sumia contra o fundo off-white, e o item ativo — bronze sobre
 * bege — mal se distinguia dos outros.
 *
 * Os dois painéis carregam o resto: o **+** as coisas que se criam do zero, e **Mais** as telas de
 * uso esporádico, numa lista só.
 *
 * Acima de 640px esta barra não existe — lá o trilho lateral manda.
 */

export type { AcaoDeCriacao };

interface BottomNavProps {
  currentView: AppView;
  onSelectView: (view: AppView) => void;
  onCriar: (acao: AcaoDeCriacao) => void;
  onOpenSettings: () => void;
  onOpenExport: () => void;
  onLogout: () => void;
  /** Agendamentos vencidos sem desfecho — o selo da Agenda. */
  agendamentosPendentesCount?: number;
  /** A profissional logada — o rodapé do "Mais". */
  profissional?: { name: string; specialty?: string; title?: string } | null;
}

/**
 * Um destino da barra. 68px de barra e alvo de pelo menos 44×44 — o mínimo para o dedo.
 * 12px no rótulo: é o piso da escala da casa, nem numa barra se desce disso.
 */
const Destino: React.FC<{
  icone: React.ElementType;
  rotulo: string;
  ativo: boolean;
  contador?: number;
  onClick: () => void;
}> = ({ icone: Icone, rotulo, ativo, contador, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-current={ativo ? 'page' : undefined}
    className={`relative flex-1 min-w-[44px] h-full flex flex-col items-center justify-center gap-[3px] rounded-2xl transition-colors ${
      ativo ? 'text-brand-pale' : 'text-cream/75 hover:text-cream'
    }`}
  >
    <span className="relative">
      <Icone className="w-[22px] h-[22px]" strokeWidth={ativo ? 2.4 : 1.9} />
      {!!contador && (
        <span
          className="absolute -top-2 -right-3 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-light text-ink text-[11px] font-bold flex items-center justify-center tabular-nums leading-none ring-2 ring-ink"
          aria-label={`${contador} pendente${contador === 1 ? '' : 's'}`}
        >
          {contador > 9 ? '9+' : contador}
        </span>
      )}
    </span>
    {/* 11px só nos aparelhos mais estreitos (360px), onde "Pacientes" em 12px não cabe. */}
    <span
      className={`text-[11px] min-[380px]:text-label leading-none max-w-full truncate px-0.5 ${
        ativo ? 'font-bold' : 'font-medium'
      }`}
    >
      {rotulo}
    </span>
  </button>
);

/** Uma linha da lista do "Mais". 60px de altura e a largura toda: qualquer ponto dela é o alvo. */
const LinhaDoMais: React.FC<{
  icone: React.ElementType;
  titulo: string;
  ativo?: boolean;
  /** A posição na lista — as linhas entram uma depois da outra. */
  ordem: number;
  onClick: () => void;
}> = ({ icone: Icone, titulo, ativo, ordem, onClick }) => (
  <li
    className="linha-do-mais border-b border-cream/10 last:border-b-0"
    style={{ animationDelay: `${ordem * 25}ms` }}
  >
    <button
      type="button"
      onClick={onClick}
      aria-current={ativo ? 'page' : undefined}
      className={`w-full min-h-[60px] flex items-center gap-3 min-[360px]:gap-4 text-left transition-opacity active:opacity-60 ${
        ativo ? 'text-brand-pale' : 'text-white'
      }`}
    >
      <Icone className="w-[22px] h-[22px] shrink-0 text-brand-light" strokeWidth={1.8} aria-hidden />
      <span className="min-w-0 flex-1 text-[16px] min-[360px]:text-[17px] font-semibold truncate">{titulo}</span>
      {ativo ? (
        <span aria-hidden className="w-2 h-2 mr-[5px] shrink-0 rounded-full bg-brand-light" />
      ) : (
        <ChevronRight className="w-[18px] h-[18px] shrink-0 text-cream/45" aria-hidden />
      )}
    </button>
  </li>
);

/**
 * O "Mais", em tela cheia e escuro: uma lista de links e, no rodapé, quem está logada e o Sair.
 *
 * Uma lista só, sem grupos nem quadros: são poucos destinos, e em coluna os nomes cabem inteiros e
 * se leem de uma passada. O Sair fica à parte para não ser tocado no lugar de um link. Fecha pelo
 * X, pelo Esc e pelo voltar do celular.
 */
const PainelMais: React.FC<{
  aberto: boolean;
  onFechar: () => void;
  currentView: AppView;
  ir: (view: AppView) => void;
  profissional?: BottomNavProps['profissional'];
  onOpenSettings: () => void;
  onOpenExport: () => void;
  onLogout: () => void;
}> = ({
  aberto,
  onFechar,
  currentView,
  ir,
  profissional,
  onOpenSettings,
  onOpenExport,
  onLogout,
}) => {
  useVoltarFecha(aberto, onFechar);
  useTravarRolagem(aberto);

  useEffect(() => {
    if (!aberto) return;
    const noTeclado = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFechar();
    };
    document.addEventListener('keydown', noTeclado);
    return () => document.removeEventListener('keydown', noTeclado);
  }, [aberto, onFechar]);

  if (!aberto) return null;

  const especialidade = profissional?.specialty || profissional?.title;

  const fecharE = (acao: () => void) => () => {
    onFechar();
    acao();
  };

  const todos: { titulo: string; icone: React.ElementType; ativo?: boolean; aparece?: boolean; onClick: () => void }[] = [
    {
      titulo: 'Anamneses',
      icone: ClipboardList,
      ativo: currentView === 'anamnesis',
      aparece: possoAbrir('anamnesis'),
      onClick: () => ir('anamnesis'),
    },
    // O relatório é o registro de cada atendimento, inclusive o da Avaliação.
    {
      titulo: 'Relatórios / Atendimentos',
      icone: NotebookPen,
      ativo: currentView === 'acompanhamento',
      aparece: possoAbrir('acompanhamento'),
      onClick: () => ir('acompanhamento'),
    },
    // Para toda a equipe, e abre nos orçamentos. O painel é de quem a função alcança.
    {
      titulo: posso('custos') ? 'Financeiro' : 'Orçamentos e recibos',
      icone: Wallet,
      ativo: currentView === 'financeiro' || currentView === 'quotes',
      onClick: () => ir('quotes'),
    },
    // Contratos, garantias e termos para a cliente aceitar, e os modelos deles.
    {
      titulo: 'Documentos',
      icone: FileSignature,
      ativo: currentView === 'documentos',
      aparece: possoAbrir('documentos'),
      onClick: () => ir('documentos'),
    },
    {
      titulo: 'Procedimentos',
      icone: Syringe,
      ativo: currentView === 'procedures',
      onClick: () => ir('procedures'),
    },
    {
      titulo: 'Estoque',
      icone: Package,
      ativo: currentView === 'estoque',
      aparece: possoAbrir('estoque'),
      onClick: () => ir('estoque'),
    },
    { titulo: 'Compartilhar catálogo', icone: Share2, onClick: fecharE(onOpenExport) },
    {
      titulo: 'Configurações',
      icone: Settings,
      ativo: currentView === 'settings',
      onClick: fecharE(onOpenSettings),
    },
  ];
  const links = todos.filter((link) => link.aparece !== false);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Mais"
      className="sm:hidden fixed inset-0 z-[60] bg-ink text-cream overflow-y-auto overscroll-contain"
    >
      <div className="min-h-full px-6 pt-[max(16px,env(safe-area-inset-top))] pb-[max(20px,env(safe-area-inset-bottom))] flex flex-col">
        <div className="flex items-center justify-between pt-2">
          <h2 className="font-serif-luxury text-[34px] font-semibold leading-[1.1] text-white">Mais</h2>
          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar"
            className="w-11 h-11 rounded-full bg-cream/10 text-cream flex items-center justify-center hover:bg-cream/20 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <ul className="mt-4 mb-6">
          {links.map(({ aparece: _, ...link }, i) => (
            <LinhaDoMais key={link.titulo} {...link} ordem={i} />
          ))}
        </ul>

        <div className="mt-auto pt-4 border-t border-cream/10 flex items-center gap-3">
          {profissional?.name && <Avatar nome={profissional.name} tom="ouro" letras={2} tamanho={40} />}
          <span className="min-w-0 flex-1">
            {profissional?.name && (
              <span className="block text-[14px] font-semibold text-white truncate">{profissional.name}</span>
            )}
            {especialidade && (
              <span className="block text-[12px] text-cream/70 truncate">{especialidade}</span>
            )}
          </span>
          <button
            type="button"
            onClick={fecharE(onLogout)}
            className="h-11 -mr-2 px-3 shrink-0 rounded-full text-[14px] font-semibold text-[#FECACA] flex items-center gap-2 hover:bg-cream/8 active:bg-cream/8 transition-colors"
          >
            <LogOut className="w-[18px] h-[18px]" aria-hidden />
            Sair
          </button>
        </div>
      </div>
    </div>
  );
};

const O_QUE_SE_CRIA: { acao: AcaoDeCriacao; icone: React.ElementType; rotulo: string; descricao: string }[] = [
  { acao: 'agendamento', icone: CalendarPlus, rotulo: 'Novo agendamento', descricao: 'Marcar um horário na agenda' },
  { acao: 'paciente', icone: UserPlus, rotulo: 'Nova paciente', descricao: 'Cadastrar uma paciente' },
  { acao: 'orcamento', icone: FilePlus2, rotulo: 'Novo orçamento', descricao: 'Montar um orçamento' },
  { acao: 'anamnese', icone: ClipboardList, rotulo: 'Nova ficha de anamnese', descricao: 'Preencher uma anamnese' },
  {
    acao: 'avaliacao',
    icone: ClipboardCheck,
    rotulo: 'Agendar avaliação',
    descricao: 'Um atendimento do procedimento Avaliação',
  },
  { acao: 'relatorio', icone: NotebookPen, rotulo: 'Novo relatório', descricao: 'Depois do atendimento' },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  currentView,
  onSelectView,
  onCriar,
  onOpenSettings,
  onOpenExport,
  onLogout,
  agendamentosPendentesCount,
  profissional,
}) => {
  const [criarAberto, setCriarAberto] = useState(false);
  const [maisAberto, setMaisAberto] = useState(false);

  // "Mais" acende quando a tela atual mora lá dentro — senão a barra não diria onde se está.
  const emMais =
    currentView === 'procedures' ||
    ehAbaDasFichas(currentView) ||
    currentView === 'estoque' ||
    currentView === 'quotes' ||
    currentView === 'documentos' ||
    currentView === 'financeiro' ||
    currentView === 'settings';

  const ir = (view: AppView) => {
    onSelectView(view);
    setMaisAberto(false);
    window.scrollTo({ top: 0 });
  };

  const criar = (acao: AcaoDeCriacao) => {
    setCriarAberto(false);
    onCriar(acao);
  };

  return (
    <>
      <nav
        data-barra-inferior
        aria-label="Navegação principal"
        className="sm:hidden fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-40 h-[68px] rounded-[24px] bg-ink px-1.5 flex items-center shadow-[0_12px_30px_rgba(26,26,26,.3)]"
      >
        <Destino
          icone={Home}
          rotulo="Hoje"
          ativo={currentView === 'hoje'}
          onClick={() => ir('hoje')}
        />
        <Destino
          icone={CalendarDays}
          rotulo="Agenda"
          ativo={currentView === 'agenda'}
          contador={agendamentosPendentesCount || undefined}
          onClick={() => ir('agenda')}
        />

        {/* O + central. Botão de ação, não destino — por isso o tratamento diferente. */}
        <div className="w-[60px] shrink-0 flex items-center justify-center">
          <button
            type="button"
            onClick={() => setCriarAberto(true)}
            aria-label="Criar"
            aria-haspopup="dialog"
            className="w-12 h-12 rounded-full bg-brand-light text-ink flex items-center justify-center active:scale-95 transition-transform"
          >
            <Plus className="w-6 h-6" strokeWidth={2.4} />
          </button>
        </div>

        <Destino
          icone={Users}
          rotulo="Pacientes"
          ativo={currentView === 'patients'}
          onClick={() => ir('patients')}
        />
        <Destino
          icone={LayoutGrid}
          rotulo="Mais"
          ativo={emMais}
          onClick={() => setMaisAberto(true)}
        />
      </nav>

      {/* O que se cria do zero */}
      <BottomSheet
        aberto={criarAberto}
        onFechar={() => setCriarAberto(false)}
        titulo="Criar"
      >
        {O_QUE_SE_CRIA.filter((item) => possoCriar(item.acao)).map(({ acao, ...item }) => (
          <ItemDaFolha key={acao} {...item} onClick={() => criar(acao)} />
        ))}
      </BottomSheet>

      <PainelMais
        aberto={maisAberto}
        onFechar={() => setMaisAberto(false)}
        currentView={currentView}
        ir={ir}
        profissional={profissional}
        onOpenSettings={onOpenSettings}
        onOpenExport={onOpenExport}
        onLogout={onLogout}
      />
    </>
  );
};
