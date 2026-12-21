import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ClinicProfile, Patient, Procedure, Quote, Recibo } from '../../types';
import {
  excluirRecibo,
  sincronizarRecebimentosDoOrcamento,
  subscribeToRecibos,
} from '../../services/databaseService';
import { apagarComprovante } from '../../services/comprovantes';
import { comprovantesDoRecibo, recibosDoOrcamento } from '../../utils/recibos';
import { ConfirmDialog, ConfirmRequest, aviso } from '../ConfirmDialog';
import { ReciboFormPanel } from './ReciboFormPanel';
import { ReciboPreviewModal } from './ReciboPreviewModal';

interface RecibosContextValue {
  /** Todos os recibos, dos pagamentos mais recentes para os mais antigos. */
  recibos: Recibo[];
  carregando: boolean;
  /** A assinatura falhou — quase sempre as regras novas ainda não publicadas. */
  erro: string | null;
  /** Os recibos de um orçamento, do mais antigo para o mais novo. */
  doOrcamento: (quoteId: string) => Recibo[];
  /** Recibo avulso — o pagamento que chegou sem orçamento. */
  abrirNovo: (paciente?: Patient | null) => void;
  /** Recibo de um orçamento: a cliente, os procedimentos e o valor já vêm dele. */
  abrirDoOrcamento: (quote: Quote) => void;
  abrirEdicao: (recibo: Recibo) => void;
  abrirPrevia: (recibo: Recibo) => void;
  pedirExclusao: (recibo: Recibo) => void;
  /** Apaga, sem perguntar, os recibos de um orçamento — quem chama já perguntou (desfazer pagamento). */
  excluirDoOrcamento: (quoteId: string) => Promise<void>;
}

const RecibosContext = createContext<RecibosContextValue | null>(null);

/**
 * Os recibos e o que se faz com eles, para o painel inteiro.
 *
 * O recibo aparece em quatro lugares — o cartão do orçamento, a aba "Recibos" da tela de
 * Orçamentos, a aba "Pagamentos" da paciente e o desfecho do orçamento na linha do tempo — e os
 * quatro abrem o mesmo formulário e a mesma prévia. Um contexto evita levar a lista e os modais
 * por props através de cada tela no meio do caminho, e garante uma assinatura só da coleção.
 *
 * Ausente fora do painel autenticado: a página pública do orçamento não lê recibos (a coleção é
 * só da equipe), e `useRecibos()` devolve `null` lá.
 */
export const RecibosProvider: React.FC<{
  clinic: ClinicProfile;
  pacientes: Patient[];
  /** O catálogo, para a lista de procedimentos do formulário. */
  procedimentos: Procedure[];
  children: React.ReactNode;
}> = ({ clinic, pacientes, procedimentos, children }) => {
  const [recibos, setRecibos] = useState<Recibo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<{
    recibo?: Recibo;
    orcamento?: Quote;
    paciente?: Patient | null;
  } | null>(null);
  const [previaId, setPreviaId] = useState<string | null>(null);
  /** O recibo recém-salvo, até a assinatura trazê-lo — a prévia abre na hora, sem esperar. */
  const [recemSalvo, setRecemSalvo] = useState<Recibo | null>(null);
  const [confirmacao, setConfirmacao] = useState<ConfirmRequest | null>(null);

  useEffect(
    () =>
      subscribeToRecibos(
        (data) => {
          setRecibos(data);
          setCarregando(false);
          setErro(null);
        },
        (e) => {
          setCarregando(false);
          const semPermissao = (e as { code?: string }).code === 'permission-denied';
          setErro(
            semPermissao
              ? 'As notas de recibo ainda não podem ser lidas: publique as regras novas do Firebase (firestore.rules e storage.rules).'
              : `Não foi possível carregar os recibos: ${e.message}`
          );
        }
      ),
    []
  );

  const doOrcamento = useCallback((quoteId: string) => recibosDoOrcamento(recibos, quoteId), [recibos]);

  /** A lista mais recente, para as ações sem dependência (a exclusão) não lerem uma cópia velha. */
  const recibosRef = useRef(recibos);
  recibosRef.current = recibos;

  /**
   * Orçamento parcelado sem cartão: refaz o quanto já entrou e o status, a partir dos recibos dele
   * — com o recém-salvo já trocado ou o recém-excluído já fora, porque a assinatura ainda não os
   * trouxe. Nos outros orçamentos não muda nada (ver `sincronizarRecebimentosDoOrcamento`).
   */
  const sincronizarOrcamento = useCallback(
    (quoteId: string, mudar: (lista: Recibo[]) => Recibo[]) => {
      const lista = mudar(recibosRef.current.filter((r) => r.quoteId === quoteId));
      sincronizarRecebimentosDoOrcamento(quoteId, lista).catch((e) =>
        setConfirmacao(
          aviso(
            'O recibo foi salvo, mas o orçamento não foi atualizado',
            `${(e as Error).message}. Abra o recibo e salve de novo para tentar outra vez.`,
            'perigo'
          )
        )
      );
    },
    []
  );

  const excluirDoOrcamento = useCallback(
    async (quoteId: string) => {
      const doQuote = recibosDoOrcamento(recibos, quoteId);
      await Promise.all(doQuote.map((r) => excluirRecibo(r.id)));
      doQuote.forEach((r) => comprovantesDoRecibo(r).forEach((c) => void apagarComprovante(c)));
    },
    [recibos]
  );

  const pedirExclusao = useCallback((recibo: Recibo) => {
    const anexos = comprovantesDoRecibo(recibo);
    setConfirmacao({
      titulo: `Excluir o recibo Nº ${recibo.numero}?`,
      mensagem:
        `Recibo de ${recibo.pacienteNome}.\n\nO documento${
          anexos.length > 1
            ? ` e os ${anexos.length} comprovantes anexos são apagados`
            : anexos.length === 1
              ? ' e o comprovante anexo são apagados'
              : ' é apagado'
        } ` +
        'e o número não volta a ser usado. Se a cliente já recebeu o PDF, ele continua com ela.',
      textoConfirmar: 'Excluir recibo',
      onConfirmar: async () => {
        try {
          await excluirRecibo(recibo.id);
          anexos.forEach((c) => void apagarComprovante(c));
          setPreviaId((atual) => (atual === recibo.id ? null : atual));
          if (recibo.quoteId) {
            sincronizarOrcamento(recibo.quoteId, (lista) => lista.filter((r) => r.id !== recibo.id));
          }
        } catch (e) {
          setConfirmacao(aviso('Não foi possível excluir o recibo', (e as Error).message, 'perigo'));
        }
      },
    });
  }, [sincronizarOrcamento]);

  const valor = useMemo<RecibosContextValue>(
    () => ({
      recibos,
      carregando,
      erro,
      doOrcamento,
      abrirNovo: (paciente) => setFormulario({ paciente: paciente || null }),
      abrirDoOrcamento: (orcamento) => setFormulario({ orcamento }),
      abrirEdicao: (recibo) => setFormulario({ recibo }),
      abrirPrevia: (recibo) => {
        setRecemSalvo(null);
        setPreviaId(recibo.id);
      },
      pedirExclusao,
      excluirDoOrcamento,
    }),
    [recibos, carregando, erro, doOrcamento, pedirExclusao, excluirDoOrcamento]
  );

  // A prévia mostra a versão da lista — editar com ela aberta já reflete na hora.
  const previa = previaId
    ? recibos.find((r) => r.id === previaId) || (recemSalvo?.id === previaId ? recemSalvo : null)
    : null;
  const contatoDaPrevia = previa?.pacienteId
    ? pacientes.find((p) => p.id === previa.pacienteId)?.contato
    : undefined;

  return (
    <RecibosContext.Provider value={valor}>
      {children}

      <ReciboFormPanel
        aberto={!!formulario}
        onFechar={() => setFormulario(null)}
        recibo={formulario?.recibo || null}
        orcamento={formulario?.orcamento || null}
        pacienteInicial={formulario?.paciente || null}
        pacientes={pacientes}
        procedimentos={procedimentos}
        clinic={clinic}
        onSalvo={(salvo) => {
          // Emitido, o passo seguinte é mandar para a cliente: a prévia abre com o "Enviar".
          setRecemSalvo(salvo);
          setPreviaId(salvo.id);
          if (salvo.quoteId) {
            sincronizarOrcamento(salvo.quoteId, (lista) => [
              ...lista.filter((r) => r.id !== salvo.id),
              salvo,
            ]);
          }
        }}
      />

      <ReciboPreviewModal
        recibo={previa}
        clinic={clinic}
        contato={contatoDaPrevia}
        onClose={() => setPreviaId(null)}
        onEditar={(recibo) => {
          setPreviaId(null);
          setFormulario({ recibo });
        }}
      />

      <ConfirmDialog pedido={confirmacao} onFechar={() => setConfirmacao(null)} />
    </RecibosContext.Provider>
  );
};

/** Os recibos e as ações deles; `null` fora do painel autenticado. */
export const useRecibos = (): RecibosContextValue | null => useContext(RecibosContext);
