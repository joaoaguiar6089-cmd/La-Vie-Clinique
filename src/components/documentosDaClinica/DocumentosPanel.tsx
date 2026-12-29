import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronRight, FileSignature, FileText, Plus } from 'lucide-react';
import type {
  ClinicProfile,
  DocumentoDaClinica,
  ModeloDeDocumento,
  Patient,
  PedidoDeNavegacao,
  Quote,
} from '../../types';
import { posso } from '../../lib/estadoDaClinica';
import {
  mensagemDoErroDoDocumento,
  novoIdDeModelo,
  salvarModeloDeDocumento,
  subscribeToDocumentos,
  subscribeToModelosDeDocumento,
} from '../../services/documentosDaClinica';
import {
  NIVEIS_DO_ACEITE,
  noFiltro,
  situacaoLegivel,
  TIPOS_DE_DOCUMENTO,
  type FiltroDeDocumentos,
} from '../../utils/documentosDaClinica';
import { MODELOS_PRONTOS } from '../../utils/modelosDeDocumento';
import { nomeCombina } from '../../utils/pacientesRepetidos';
import { dataCurta } from '../documentos/estiloA4';
import { SkeletonLista } from '../common/Skeleton';
import { AbasSublinhadas, BotaoPilula, CampoDeBusca, Chip, Selo, TituloDaTela } from '../common/Tinta';
import { DetalheDoDocumento } from './DetalheDoDocumento';
import { EditorDeModelo } from './EditorDeModelo';
import { NovoDocumento } from './NovoDocumento';
import { SELO_DA_SITUACAO } from './seloDaSituacao';

type Aba = 'enviados' | 'modelos';

const FILTROS: { id: FiltroDeDocumentos; rotulo: string }[] = [
  { id: 'todos', rotulo: 'Todos' },
  { id: 'aguardando', rotulo: 'Aguardando' },
  { id: 'correcao', rotulo: 'Correção pedida' },
  { id: 'aceitos', rotulo: 'Aceitos' },
  { id: 'rascunhos', rotulo: 'Rascunhos' },
  { id: 'encerrados', rotulo: 'Encerrados' },
];

/** O dia que importa em cada situação, com o verbo dele. */
const quando = (d: DocumentoDaClinica): string => {
  switch (d.situacao) {
    case 'aceito':
      return `${d.aceitoComo === 'papel' ? 'Assinado' : 'Aceito'} em ${dataCurta(d.aceitoEm)}`;
    case 'correcao':
      return `Pedido em ${dataCurta(d.pedidoDeCorrecao?.em)}`;
    case 'cancelado':
      return `Cancelado em ${dataCurta(d.canceladoEm)}`;
    case 'rascunho':
      return `Rascunho de ${dataCurta(d.updatedAt || d.createdAt)}`;
    default:
      return `${d.nivel === 'papel' ? 'Preparado' : 'Enviado'} em ${dataCurta(d.enviadoEm)}`;
  }
};

const Vazio: React.FC<{ icone: React.ElementType; children: React.ReactNode }> = ({ icone: Icone, children }) => (
  <div className="rounded-[20px] bg-card border border-ink/8 py-12 px-6 text-center flex flex-col items-center gap-4">
    <Icone className="w-8 h-8 text-ink-soft" />
    {children}
  </div>
);

/**
 * Documentos: o que foi enviado às clientes para aceite e os modelos de onde eles saem.
 *
 * O "novo" muda com a aba: documento em Enviados, modelo em Modelos.
 */
export const DocumentosPanel: React.FC<{
  clinic: ClinicProfile;
  pacientes: Patient[];
  quotes: Quote[];
  pedido?: PedidoDeNavegacao | null;
  onPedidoAtendido?: () => void;
}> = ({ clinic, pacientes, quotes, pedido, onPedidoAtendido }) => {
  const [aba, setAba] = useState<Aba>('enviados');
  const [filtro, setFiltro] = useState<FiltroDeDocumentos>('todos');
  const [busca, setBusca] = useState('');
  const [documentos, setDocumentos] = useState<DocumentoDaClinica[] | null>(null);
  const [modelos, setModelos] = useState<ModeloDeDocumento[] | null>(null);
  const [erro, setErro] = useState('');
  const [detalheId, setDetalheId] = useState<string | null>(null);
  /** O rascunho aberto; `novo` começa um do zero. */
  const [editando, setEditando] = useState<DocumentoDaClinica | 'novo' | null>(null);
  const [modelo, setModelo] = useState<ModeloDeDocumento | 'novo' | null>(null);
  const [criandoProntos, setCriandoProntos] = useState(false);
  const podeEditarModelos = posso('saude');

  useEffect(() => {
    const aoFalhar = (e: Error) => {
      setErro(mensagemDoErroDoDocumento(e));
      setDocumentos((d) => d ?? []);
      setModelos((m) => m ?? []);
    };
    const sairDosDocumentos = subscribeToDocumentos(setDocumentos, aoFalhar);
    const sairDosModelos = subscribeToModelosDeDocumento(setModelos, aoFalhar);
    return () => {
      sairDosDocumentos();
      sairDosModelos();
    };
  }, []);

  useEffect(() => {
    if (!pedido) return;
    if (pedido.criarNovo) setEditando('novo');
    else if (pedido.documentoId) setDetalheId(pedido.documentoId);
    onPedidoAtendido?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido?.nonce]);

  const lista = useMemo(() => {
    const termo = busca.trim();
    return (documentos || []).filter(
      (d) => noFiltro(d, filtro) && (!termo || nomeCombina(termo, d.pacienteNome) || nomeCombina(termo, d.titulo))
    );
  }, [documentos, filtro, busca]);

  const contagem = (f: FiltroDeDocumentos) => (documentos || []).filter((d) => noFiltro(d, f)).length;
  const aberto = detalheId ? documentos?.find((d) => d.id === detalheId) || null : null;
  const prontos = (modelos || []).filter((m) => !m.rascunho);

  const abrir = (d: DocumentoDaClinica) => (d.situacao === 'rascunho' ? setEditando(d) : setDetalheId(d.id));

  const usarOsProntos = async () => {
    setCriandoProntos(true);
    setErro('');
    try {
      const agora = new Date().toISOString();
      for (const m of MODELOS_PRONTOS) {
        await salvarModeloDeDocumento({ id: novoIdDeModelo(), nome: m.nome, tipo: m.tipo, nivel: m.nivel, texto: m.texto, rascunho: true, createdAt: agora });
      }
    } catch (e) {
      setErro(mensagemDoErroDoDocumento(e));
    } finally {
      setCriandoProntos(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6 lg:pt-8 pb-6 flex flex-col gap-4">
      <TituloDaTela
        titulo="Documentos"
        acao={
          aba === 'enviados' ? (
            <BotaoPilula icone={Plus} onClick={() => setEditando('novo')}>
              <span className="sm:hidden">Novo</span>
              <span className="hidden sm:inline">Novo documento</span>
            </BotaoPilula>
          ) : podeEditarModelos ? (
            <BotaoPilula icone={Plus} onClick={() => setModelo('novo')}>
              <span className="sm:hidden">Novo</span>
              <span className="hidden sm:inline">Novo modelo</span>
            </BotaoPilula>
          ) : undefined
        }
      />
      <AbasSublinhadas<Aba>
        abas={[
          { id: 'enviados', rotulo: 'Enviados' },
          { id: 'modelos', rotulo: 'Modelos', contagem: modelos?.length || undefined },
        ]}
        ativa={aba}
        onSelecionar={setAba}
      />

      {erro && (
        <div role="alert" className="px-4 py-3 rounded-[14px] bg-danger-bg text-[14px] text-danger flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
          {erro}
        </div>
      )}

      {aba === 'enviados' ? (
        <>
          <CampoDeBusca valor={busca} onMudar={setBusca} placeholder="Cliente ou documento" rotulo="Buscar documento por cliente ou nome" />
          <div role="group" aria-label="Situação" className="flex gap-2 overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0 sm:flex-wrap [scrollbar-width:none]">
            {FILTROS.map((f) => {
              const n = f.id === 'aguardando' || f.id === 'correcao' ? contagem(f.id) : 0;
              return (
                <Chip key={f.id} ativo={filtro === f.id} onClick={() => setFiltro(f.id)}>
                  {f.rotulo}
                  {n > 0 ? ` ${n}` : ''}
                </Chip>
              );
            })}
          </div>
          {documentos === null ? (
            <SkeletonLista linhas={4} comAvatar={false} />
          ) : lista.length === 0 ? (
            <Vazio icone={FileSignature}>
              {documentos.length === 0 ? (
                <>
                  <p className="text-[15px] text-ink-soft max-w-sm leading-relaxed">
                    Envie um contrato, uma garantia ou um termo pelo WhatsApp. A cliente confere os dados e aceita pelo celular, com registro.
                  </p>
                  {prontos.length === 0 && (
                    <BotaoPilula tom="contorno" onClick={() => setAba('modelos')}>
                      Começar pelos modelos
                    </BotaoPilula>
                  )}
                </>
              ) : (
                <p className="text-[15px] text-ink-soft">Nenhum documento encontrado.</p>
              )}
            </Vazio>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {lista.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => abrir(d)}
                    className="w-full text-left rounded-[20px] bg-card border border-ink/8 p-4 sm:px-5 flex items-center gap-3 hover:border-ink/25 transition-colors"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[17px] font-semibold text-ink leading-snug">{d.pacienteNome}</span>
                      <span className="block text-[15px] text-ink-soft leading-snug mt-0.5">
                        {d.titulo}
                        {d.versao > 1 ? `, versão ${d.versao}` : ''}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-2">
                        <Selo className={SELO_DA_SITUACAO[d.situacao]}>{situacaoLegivel(d)}</Selo>
                        <span className="text-[13px] text-ink-soft">{quando(d)}</span>
                      </span>
                    </span>
                    <ChevronRight className="w-5 h-5 text-ink-soft shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : modelos === null ? (
        <SkeletonLista linhas={4} comAvatar={false} />
      ) : modelos.length === 0 ? (
        <Vazio icone={FileText}>
          <p className="text-[15px] text-ink-soft max-w-sm leading-relaxed">
            {podeEditarModelos
              ? 'Comece pelos quatro modelos prontos: contrato, garantia, termo do procedimento e orientações. Eles entram como rascunho, para você completar antes de usar.'
              : 'Ainda não há modelos. Quem cria é a administradora ou a profissional.'}
          </p>
          {podeEditarModelos && (
            <BotaoPilula onClick={usarOsProntos} disabled={criandoProntos}>
              {criandoProntos ? 'Criando…' : 'Usar os 4 modelos prontos'}
            </BotaoPilula>
          )}
        </Vazio>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {modelos.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => setModelo(m)}
                className="w-full text-left rounded-[20px] bg-card border border-ink/8 p-4 sm:px-5 flex items-center gap-3 hover:border-ink/25 transition-colors"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px] font-semibold text-ink leading-snug">{m.nome}</span>
                  <span className="block text-[14px] text-ink-soft mt-0.5">
                    {TIPOS_DE_DOCUMENTO[m.tipo]} · aceite {NIVEIS_DO_ACEITE[m.nivel].rotulo.toLowerCase()}
                  </span>
                </span>
                <Selo className={m.rascunho ? 'bg-warn-bg text-warn' : 'bg-ok-bg text-ok'}>{m.rascunho ? 'Falta revisar' : 'Pronto'}</Selo>
                <ChevronRight className="w-5 h-5 text-ink-soft shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {editando && (
        <NovoDocumento
          rascunho={editando === 'novo' ? null : editando}
          anterior={editando !== 'novo' && editando.versaoAnteriorId ? documentos?.find((d) => d.id === editando.versaoAnteriorId) || null : null}
          clinic={clinic}
          pacientes={pacientes}
          quotes={quotes}
          modelos={prontos}
          onVerModelos={() => {
            setEditando(null);
            setAba('modelos');
          }}
          onEnviado={(id) => {
            setEditando(null);
            setDetalheId(id);
          }}
          onFechar={() => setEditando(null)}
        />
      )}
      {modelo && <EditorDeModelo modelo={modelo === 'novo' ? null : modelo} clinic={clinic} somenteLeitura={!podeEditarModelos} onFechar={() => setModelo(null)} />}
      <DetalheDoDocumento
        documento={aberto}
        documentos={documentos || []}
        clinic={clinic}
        contato={aberto ? pacientes.find((p) => p.id === aberto.pacienteId)?.contato || aberto.cliente?.contato : undefined}
        onAbrirVersao={(d) => {
          if (d.situacao === 'rascunho') {
            setDetalheId(null);
            setEditando(d);
          } else setDetalheId(d.id);
        }}
        onFechar={() => setDetalheId(null)}
      />
    </div>
  );
};
