import React from 'react';
import { AlertCircle, Eye, EyeOff, Plus } from 'lucide-react';
import { ClinicProfile, Patient, Procedure } from '../../types';
import { formatBRL } from '../../utils/formatters';
import {
  PARCELAS_SEM_CARTAO_MAX,
  resumoDoParcelamento,
  sugerirDescontoCombinado,
} from '../../utils/quoteCalc';
import { PatientSearchSelect } from './PatientSearchSelect';
import { ProcedureSearchAdd } from './ProcedureSearchAdd';
import { ProdutoSearchAdd } from './ProdutoSearchAdd';
import { QuoteItemEditor } from './QuoteItemEditor';
import { QuotePaymentOptionEditor } from './QuotePaymentOptionEditor';
import { posso } from '../../lib/estadoDaClinica';
import { CustoDeMaterialDoOrcamento } from './CustoDeMaterialDoOrcamento';
import { LaserQuoteMapModal } from '../laser/LaserQuoteMapModal';
import { ConfirmDialog } from '../ConfirmDialog';
import { AvisoTinta, CampoTinta, INPUT_TINTA, Interruptor } from '../common/Tinta';
import { OrcamentoEmEdicao, fromDateInput, toDateInput } from './useOrcamentoEmEdicao';
import { OpcaoLigavel, PrefixoReais, TituloDeSecao } from './PecasDoOrcamento';
import { ListaSuspensa } from '../common/ListaSuspensa';
import { CampoDecimal } from '../common/CampoDecimal';

/*
  As partes do formulário de orçamento — a paciente e as datas, os itens com o desconto, e o
  pagamento. O formulário de orçamento as mostra em etapas; a ficha de avaliação, uma embaixo da
  outra. O estado mora em `useOrcamentoEmEdicao`.
*/

/**
 * A paciente, o WhatsApp, as datas, o "já teve avaliação" e a mensagem de abertura.
 *
 * Sem `patients`, a paciente não se escolhe aqui: é a da ficha de avaliação que abriu o orçamento.
 */
export const SecaoDadosDoOrcamento: React.FC<{
  orc: OrcamentoEmEdicao;
  patients?: Patient[];
  idBase?: string;
  /** O título acima dos campos — no formulário de orçamento; a ficha já tem o dela. */
  titulo?: React.ReactNode;
}> = ({ orc, patients, idBase = 'orcamento', titulo }) => (
  <>
    <div className="space-y-3.5">
      {titulo}
      {patients && (
        <div>
          <PatientSearchSelect
            patients={patients}
            pacienteId={orc.pacienteId}
            pacienteNome={orc.pacienteNome}
            onSelect={({ id, nome, contato }) => {
              orc.setPacienteId(id);
              orc.setPacienteNome(nome);
              if (contato !== undefined) orc.setPacienteContato(contato);
            }}
          />
          {orc.errors.paciente && (
            <p className="mt-1 px-1 text-[13px] font-medium text-danger">{orc.errors.paciente}</p>
          )}
        </div>
      )}

      <CampoTinta rotulo="WhatsApp" htmlFor={`${idBase}-contato`}>
        <input
          id={`${idBase}-contato`}
          type="tel"
          inputMode="tel"
          value={orc.pacienteContato}
          onChange={(e) => orc.setPacienteContato(e.target.value)}
          placeholder="(19) 99123-4567"
          autoComplete="off"
          className={INPUT_TINTA}
        />
      </CampoTinta>

      <div className="grid grid-cols-2 gap-2.5">
        <CampoTinta rotulo="Emissão" htmlFor={`${idBase}-emissao`}>
          <input
            id={`${idBase}-emissao`}
            type="date"
            value={toDateInput(orc.dataEmissao)}
            onChange={(e) => orc.setDataEmissao(fromDateInput(e.target.value))}
            className={`${INPUT_TINTA} min-h-[24px]`}
          />
        </CampoTinta>
        <CampoTinta rotulo="Válido até" htmlFor={`${idBase}-validade`} erro={orc.errors.validade}>
          <input
            id={`${idBase}-validade`}
            type="date"
            value={toDateInput(orc.dataValidade)}
            onChange={(e) => orc.setDataValidade(fromDateInput(e.target.value))}
            className={`${INPUT_TINTA} min-h-[24px]`}
          />
        </CampoTinta>
      </div>

      <div className="rounded-2xl bg-card border border-ink/10 px-4 py-3.5 flex flex-col gap-3">
        <Interruptor
          ligado={orc.jaTeveAvaliacao}
          onMudar={orc.setJaTeveAvaliacao}
          rotulo="Já teve avaliação"
          descricao="A data sai no PDF, junto do nome da paciente."
        />
        {orc.jaTeveAvaliacao && (
          <CampoTinta
            rotulo="Data da avaliação"
            htmlFor={`${idBase}-avaliacao`}
            erro={orc.errors.avaliacao}
            className="max-w-[220px]"
          >
            <input
              id={`${idBase}-avaliacao`}
              type="date"
              value={toDateInput(orc.dataAvaliacao)}
              onChange={(e) => orc.setDataAvaliacao(fromDateInput(e.target.value))}
              className={`${INPUT_TINTA} min-h-[24px]`}
            />
          </CampoTinta>
        )}
      </div>
    </div>

    <div className="space-y-3">
      <TituloDeSecao
        titulo="Mensagem de abertura"
        descricao="O texto que abre o orçamento, logo abaixo do nome da paciente."
      />
      <CampoTinta rotulo="O texto que abre o orçamento" htmlFor={`${idBase}-apresentacao`}>
        <textarea
          id={`${idBase}-apresentacao`}
          value={orc.textoApresentacao}
          onChange={(e) => {
            orc.setTextoApresentacao(e.target.value);
            orc.setTextoEditadoManualmente(true);
          }}
          rows={3}
          className={`${INPUT_TINTA} resize-y leading-snug font-medium`}
        />
      </CampoTinta>
      {!orc.textoEditadoManualmente && (
        <p className="px-1 text-[13px] text-ink-soft">
          Sugestão automática — acompanha o nome da paciente até você editar.
        </p>
      )}
    </div>
  </>
);

/**
 * Os procedimentos e produtos, o desconto, os totais e o custo de material (interno).
 *
 * O olho pequeno no canto da seção mostra os custos — valor de compra, custo por unidade,
 * repassado e margem — no consumo de cada item e no custo de material. Começa desligado a cada
 * abertura e é discreto de propósito: o orçamento costuma ser preenchido junto com a cliente.
 */
export const SecaoItensDoOrcamento: React.FC<{
  orc: OrcamentoEmEdicao;
  procedures: Procedure[];
  clinic: ClinicProfile;
}> = ({ orc, procedures, clinic }) => (
  <>
    <ListaDeItensDoOrcamento orc={orc} procedures={procedures} />
    <TotaisDoOrcamento orc={orc} clinic={clinic} />
  </>
);

/**
 * Os procedimentos e produtos do orçamento, com os botões de acrescentar. No formulário de
 * orçamento do computador é a coluna larga; os totais vão na estreita, ao lado.
 */
export const ListaDeItensDoOrcamento: React.FC<{
  orc: OrcamentoEmEdicao;
  procedures: Procedure[];
}> = ({ orc, procedures }) => {
  const { itens } = orc;
  return (
    <div className="space-y-4">
      <TituloDeSecao
        titulo="Procedimentos e produtos"
        contagem={itens.length}
        acao={posso('custos') && (
          <button
            type="button"
            onClick={() => orc.setMostrarCustos(!orc.mostrarCustos)}
            aria-pressed={orc.mostrarCustos}
            aria-label={orc.mostrarCustos ? 'Esconder custos e margem' : 'Mostrar custos e margem'}
            title={orc.mostrarCustos ? 'Esconder custos e margem' : 'Mostrar custos e margem'}
            className={`w-9 h-9 -mr-1.5 rounded-full flex items-center justify-center transition-colors hover:bg-line-soft ${
              orc.mostrarCustos ? 'text-ink' : 'text-ink/30 hover:text-ink-soft'
            }`}
          >
            {orc.mostrarCustos ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}
      />

      {orc.errors.itens && (
        <AvisoTinta tom="erro" icone={AlertCircle}>
          {orc.errors.itens}
        </AvisoTinta>
      )}

      <div className="space-y-3">
        {itens.map((item, index) => (
          <QuoteItemEditor
            key={item.id}
            item={item}
            index={index}
            total={itens.length}
            professionals={orc.professionals}
            onChange={orc.updateItem}
            onRemove={() => orc.removeItem(item.id)}
            onMove={(direction) => orc.moveItem(index, direction)}
            produtos={orc.produtos}
            linhasDoConsumo={orc.custos[item.id] || []}
            onAlternarConsumo={(marcado) => orc.alternarConsumoDoItem(item, marcado)}
            onMudarConsumo={(linhas) => orc.mudarConsumoDoItem(item.id, linhas)}
            onRecalcularConsumo={() => orc.recalcularConsumoDoItem(item.id)}
            mostrarCustos={orc.mostrarCustos}
            procedimento={item.procedureId ? procedures.find((p) => p.id === item.procedureId) : undefined}
          />
        ))}
      </div>

      <div className="space-y-2">
        {/* Procedimento é a ação principal (preto); produto, do mesmo tamanho, em branco. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <ProcedureSearchAdd
            grande
            procedures={procedures}
            onAdd={orc.addProcedure}
            onAddArea={orc.addArea}
            onAbrirMapa={(procedimento) => orc.setMapaAberto(procedimento.id)}
            areasNoOrcamento={orc.areasNoOrcamento}
          />
          <ProdutoSearchAdd grande produtos={orc.produtos} onAdd={orc.addProduto} />
        </div>
        <button
          type="button"
          onClick={orc.addItemAvulso}
          className="min-h-[40px] px-1 text-ink text-[14px] font-semibold underline underline-offset-2 hover:no-underline flex w-fit items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          Procedimento fora do catálogo
        </button>
        {orc.areasNoOrcamento.size > 0 && (
          <div className="rounded-[20px] bg-card border border-ink/10 px-4 py-3.5 sm:px-5">
            <Interruptor
              ligado={orc.mostrarMapaCorporal}
              onMudar={orc.setMostrarMapaCorporal}
              rotulo="Mapa das áreas no PDF"
              descricao="Uma página com o manequim e as áreas contratadas marcadas."
            />
          </div>
        )}

        {orc.avisoDaAnamnese && (
          <p className="w-full text-body text-ok bg-ok-bg rounded-xl px-3 py-2 leading-snug flex items-start justify-between gap-2">
            <span>
              {orc.avisoDaAnamnese.quantidade}{' '}
              {orc.avisoDaAnamnese.quantidade === 1 ? 'área veio' : 'áreas vieram'} da ficha de{' '}
              {new Date(orc.avisoDaAnamnese.data).toLocaleDateString('pt-BR')}. Desmarque no mapa
              o que não entrar.
            </span>
            <button
              type="button"
              onClick={() => orc.setAvisoDaAnamnese(null)}
              className="shrink-0 underline underline-offset-2 hover:no-underline"
            >
              ok
            </button>
          </p>
        )}
      </div>
    </div>
  );
};

/**
 * O desconto do plano combinado, o total e o custo de material (interno). No computador, a coluna
 * estreita ao lado dos procedimentos, presa enquanto a lista rola.
 */
export const TotaisDoOrcamento: React.FC<{ orc: OrcamentoEmEdicao; clinic: ClinicProfile }> = ({ orc, clinic }) => {
  const { itens, totais } = orc;
  return (
    <>
      <div className="space-y-3">
        <TituloDeSecao titulo="Desconto e total" />

        <div className="rounded-[20px] bg-card border border-ink/10 px-4 py-3.5 sm:px-5 flex flex-col gap-3">
          <Interruptor
            ligado={orc.temDescontoCombinado}
            onMudar={orc.alternarDescontoCombinado}
            rotulo="Desconto plano combinado"
            descricao={`Sugestão: ${sugerirDescontoCombinado(orc.procedimentosParaDesconto, clinic)}% para ${orc.procedimentosParaDesconto} ${
              orc.procedimentosParaDesconto === 1 ? 'procedimento' : 'procedimentos'
            }.`}
          />
          {orc.temDescontoCombinado && (
            <div className="flex items-end gap-3">
              <CampoTinta
                rotulo="Percentual"
                htmlFor="orcamento-desconto-combinado"
                sufixo={<span className="text-[14px] font-semibold text-ink-soft">%</span>}
                className="w-36"
              >
                <CampoDecimal
                  id="orcamento-desconto-combinado"
                  valor={orc.descontoCombinadoPercentual}
                  onMudar={(n) => orc.setDescontoCombinadoPercentual(Math.min(100, Math.max(0, n)))}
                  placeholder="0"
                  className={`${INPUT_TINTA} tabular-nums`}
                />
              </CampoTinta>
              <p className="text-[13px] text-ink-soft pb-3">abate {formatBRL(totais.descontoCombinadoValor)}</p>
            </div>
          )}
        </div>

        <div className="rounded-[20px] bg-card border border-ink/10 p-4 sm:p-5 space-y-2 text-[15px] tabular-nums">
          <div className="flex justify-between gap-3 text-ink-soft">
            <span>Subtotal</span>
            <span className="font-semibold text-ink">{formatBRL(totais.subtotal)}</span>
          </div>
          {orc.temDescontoCombinado && totais.descontoCombinadoValor > 0 && (
            <div className="flex justify-between gap-3 text-ink-soft">
              <span>Plano combinado ({orc.descontoCombinadoPercentual}%)</span>
              <span className="font-semibold text-ink">− {formatBRL(totais.descontoCombinadoValor)}</span>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-3 pt-3 mt-1 border-t border-ink/10 text-ink">
            <span className="text-[17px] font-bold">Total</span>
            <span className="text-[24px] font-bold leading-none">{formatBRL(totais.total)}</span>
          </div>
          {totais.descontoEfetivoPercentual > 0 && (
            <p className="text-[13px] text-ink-soft pt-1">
              Desconto efetivo de {totais.descontoEfetivoPercentual.toFixed(1).replace('.', ',')}% sobre
              os valores de tabela
            </p>
          )}
        </div>
      </div>

      {/* Seção interna — custo de material. Nunca vai para o documento do orçamento. */}
      {posso('custos') && <CustoDeMaterialDoOrcamento
        itens={itens}
        custos={orc.custos}
        produtos={orc.produtos}
        totalDoOrcamento={totais.total}
        onChange={orc.mudarConsumoDoItem}
        onRecalcular={orc.recalcularConsumoDoItem}
        visivel={orc.mostrarCustos}
        onAlternarVisivel={() => orc.setMostrarCustos(!orc.mostrarCustos)}
      />}
    </>
  );
};

/** As formas de pagamento, a negociação e as observações. */
export const SecaoPagamentoDoOrcamento: React.FC<{ orc: OrcamentoEmEdicao }> = ({ orc }) => (
  <div className="space-y-6">
    <FormasDePagamentoDoOrcamento orc={orc} />
    <NotasDoPagamento orc={orc} />
  </div>
);

/** As formas de pagamento aceitas — no computador, a coluna larga da etapa de pagamento. */
export const FormasDePagamentoDoOrcamento: React.FC<{ orc: OrcamentoEmEdicao }> = ({ orc }) => (
  <div className="space-y-4">
    <TituloDeSecao
      titulo="Formas de pagamento"
      contagem={orc.opcoesPagamento.length}
      descricao="A primeira é a principal — dá o valor do bloco preto no PDF. As outras aparecem como alternativas, por exemplo o Pix à vista com desconto ao lado do cartão parcelado."
    />

    <div className="space-y-3">
      {orc.opcoesPagamento.map((opcao, index) => {
        const resultado = orc.totais.opcoesPagamento[index];
        return (
          <QuotePaymentOptionEditor
            key={opcao.id}
            opcao={opcao}
            valorFinal={resultado?.valorFinal ?? 0}
            parcela={resultado?.parcela ?? null}
            entrada={resultado?.entrada ?? 0}
            restante={resultado?.restante ?? resultado?.valorFinal ?? 0}
            principal={index === 0}
            podeRemover={orc.opcoesPagamento.length > 1}
            onChange={orc.updateOpcaoPagamento}
            onRemove={() => orc.removeOpcaoPagamento(opcao.id)}
          />
        );
      })}
    </div>

    <button
      type="button"
      onClick={orc.addOpcaoPagamento}
      className="h-10 px-4 rounded-full border border-ink/15 text-ink text-[14px] font-semibold hover:border-ink/40 transition-colors flex items-center gap-1.5"
    >
      <Plus className="w-4 h-4" />
      Adicionar forma de pagamento
    </button>
  </div>
);

/**
 * Parcelado sem cartão — a negociação direta com a clínica: uma entrada (opcional) e o resto em
 * parcelas iguais. Ligado, o orçamento passa a acompanhar os pagamentos: cada um vira uma nota de
 * recibo, o painel mostra quanto falta, e ele vira pago sozinho quando a soma chega ao total.
 */
export const ParcelamentoSemCartao: React.FC<{ orc: OrcamentoEmEdicao }> = ({ orc }) => {
  const p = orc.parcelamento;
  const plano = orc.planoDoParcelamento;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <OpcaoLigavel
          ligada={!!p}
          onMudar={(ligada) => {
            orc.setParcelamento(ligada ? { parcelas: p?.parcelas || 5, entrada: p?.entrada } : null);
            orc.setErrors((e) => ({ ...e, parcelamento: '' }));
          }}
        >
          Pagamento parcelado sem cartão
        </OpcaoLigavel>
      </div>
      {p && (
        <div className="rounded-[20px] bg-card border border-ink/10 p-4 sm:p-5 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2.5">
            <CampoTinta
              rotulo="Entrada (opcional)"
              htmlFor="orcamento-parcelamento-entrada"
              prefixo={<PrefixoReais />}
            >
              <CampoDecimal
                id="orcamento-parcelamento-entrada"
                dinheiro
                valor={p.entrada}
                onMudar={(valor) => {
                  orc.setParcelamento({ ...p, entrada: valor > 0 ? valor : undefined });
                  orc.setErrors((x) => ({ ...x, parcelamento: '' }));
                }}
                placeholder="0,00"
                className={`${INPUT_TINTA} tabular-nums`}
              />
            </CampoTinta>
            <ListaSuspensa
              id="orcamento-parcelamento-parcelas"
              rotulo={p.entrada ? 'Parcelas depois da entrada' : 'Quantas vezes'}
              valor={String(p.parcelas)}
              onMudar={(v) => orc.setParcelamento({ ...p, parcelas: Number(v) || 1 })}
              opcoes={Array.from({ length: PARCELAS_SEM_CARTAO_MAX }, (_, i) => ({
                valor: String(i + 1),
                rotulo: `${i + 1}×`,
              }))}
              buscavel={false}
            />
          </div>
          {orc.errors.parcelamento ? (
            <p className="px-1 text-[13px] font-medium text-danger">{orc.errors.parcelamento}</p>
          ) : (
            plano && (
              <div className="pt-3 border-t border-ink/8 flex items-baseline justify-between gap-3">
                <span className="text-[14px] font-semibold text-ink-soft">
                  {resumoDoParcelamento(plano, formatBRL)}
                </span>
                <span className="text-[19px] font-bold text-ink tabular-nums">{formatBRL(plano.total)}</span>
              </div>
            )
          )}
          <p className="px-1 text-[13px] text-ink-soft leading-snug">
            Pago direto à clínica (Pix ou dinheiro), sem maquininha. Cada pagamento recebido vira uma
            nota de recibo, com o comprovante; o orçamento mostra quanto falta e passa a pago sozinho
            quando a soma chegar ao total. Combine as datas no campo de negociação abaixo.
          </p>
        </div>
      )}
    </div>
  );
};

/** A negociação e as observações — notas do orçamento inteiro, abaixo das formas no PDF. */
export const NotasDoPagamento: React.FC<{ orc: OrcamentoEmEdicao }> = ({ orc }) => (
  <div className="space-y-3">
    <TituloDeSecao titulo="Negociação e observações" descricao="Opcionais. Saem no PDF abaixo das formas de pagamento." />
    <ParcelamentoSemCartao orc={orc} />
    <CampoTinta rotulo="Negociação" htmlFor="orcamento-negociacao">
      <textarea
        id="orcamento-negociacao"
        value={orc.negociacao}
        onChange={(e) => orc.setNegociacao(e.target.value)}
        rows={2}
        placeholder="Entrada de R$ 800,00 no Pix e o restante parcelado..."
        className={`${INPUT_TINTA} resize-y leading-snug font-medium`}
      />
    </CampoTinta>

    <CampoTinta rotulo="Observações" htmlFor="orcamento-observacoes">
      <textarea
        id="orcamento-observacoes"
        value={orc.observacoes}
        onChange={(e) => orc.setObservacoes(e.target.value)}
        rows={2}
        placeholder="Você pode iniciar por um único procedimento e incluir o outro depois..."
        className={`${INPUT_TINTA} resize-y leading-snug font-medium`}
      />
    </CampoTinta>
  </div>
);

/**
 * O mapa de áreas e a confirmação de tirar um item já ajustado. Fora de qualquer `<form>`: um
 * clique no mapa não pode disparar o submit do orçamento.
 */
export const ModaisDoOrcamento: React.FC<{
  orc: OrcamentoEmEdicao;
  procedures: Procedure[];
  clinic: ClinicProfile;
}> = ({ orc, procedures, clinic }) => {
  const confirmar = orc.confirmarRemocao;
  return (
    <>
      <LaserQuoteMapModal
        procedure={procedures.find((p) => p.id === orc.mapaAberto) || null}
        onClose={() => orc.setMapaAberto(null)}
        selecionadas={orc.areasNoOrcamento}
        onToggle={orc.alternarAreaDoLaser}
        sexo={orc.sexoDoMapa}
        onSexoChange={orc.setSexoDoMapa}
      />

      <ConfirmDialog
        pedido={
          confirmar
            ? {
                titulo: `Remover "${confirmar.titulo}" do orçamento?`,
                mensagem:
                  'Este item já foi ajustado — desconto, número de sessões ou cálculo por consumo. Removê-lo ' +
                  'descarta esses ajustes, e eles não voltam ao marcar a área de novo.',
                textoConfirmar: 'Remover mesmo assim',
                onConfirmar: () => {
                  orc.removeItem(confirmar.id);
                  orc.setConfirmarRemocao(null);
                },
              }
            : null
        }
        onFechar={() => orc.setConfirmarRemocao(null)}
      />
    </>
  );
};
