import React from 'react';
import { Trash2 } from 'lucide-react';
import { PaymentMethod, QuotePaymentOption } from '../../types';
import { formatBRL } from '../../utils/formatters';
import { ENTRADA_NA_FORMA, NOME_FORMA_PAGAMENTO } from '../../utils/quoteCalc';
import { CampoTinta, INPUT_TINTA, PilulasDeEscolha } from '../common/Tinta';
import { OpcaoLigavel, PrefixoReais } from './PecasDoOrcamento';
import { ListaSuspensa } from '../common/ListaSuspensa';
import { CampoDecimal } from '../common/CampoDecimal';

interface QuotePaymentOptionEditorProps {
  opcao: QuotePaymentOption;
  /** Valor desta opção já calculado (totalBruto com o desconto dela aplicado). */
  valorFinal: number;
  parcela: number | null;
  /** A entrada do cartão já calculada (nunca passa do valor da forma); 0 sem entrada. */
  entrada: number;
  /** O que fica no cartão depois da entrada. */
  restante: number;
  podeRemover: boolean;
  principal: boolean;
  onChange: (opcao: QuotePaymentOption) => void;
  onRemove: () => void;
}

export const QuotePaymentOptionEditor: React.FC<QuotePaymentOptionEditorProps> = ({
  opcao,
  valorFinal,
  parcela,
  entrada,
  restante,
  podeRemover,
  principal,
  onChange,
  onRemove,
}) => {
  const patch = (changes: Partial<QuotePaymentOption>) => onChange({ ...opcao, ...changes });
  const ehCartao = opcao.forma === 'cartao';
  const parcelas = opcao.parcelas ?? 1;
  const semJuros = opcao.parcelasSemJuros ?? 12;
  const temParcelaComJuros = ehCartao && parcelas > semJuros;
  /** "Com entrada" ligado — o campo pode estar vazio enquanto se digita. */
  const comEntrada = ehCartao && opcao.entrada !== undefined;
  const entradaCobreTudo = comEntrada && entrada > 0 && restante <= 0;

  return (
    <div className="rounded-[20px] bg-card border border-ink/10 p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <span className="text-[16px] font-bold text-ink">{principal ? 'Forma principal' : 'Forma alternativa'}</span>
          {principal && (
            <span className="text-[12px] font-semibold text-ink-soft bg-line-soft rounded-full px-2 py-0.5">
              valor do bloco preto
            </span>
          )}
        </span>
        {podeRemover && (
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remover esta forma de pagamento"
            title="Remover"
            className="w-9 h-9 -mr-1 rounded-full flex items-center justify-center text-ink-soft hover:bg-danger-bg hover:text-danger transition-colors"
          >
            <Trash2 className="w-[18px] h-[18px]" />
          </button>
        )}
      </div>

      {/* A forma em pílulas: três escolhas curtas, todas à vista, em vez de uma lista suspensa. */}
      <PilulasDeEscolha
        rotulo="Forma de pagamento"
        compacta
        opcoes={(['pix', 'cartao', 'dinheiro'] as PaymentMethod[]).map((f) => ({ id: f, rotulo: NOME_FORMA_PAGAMENTO[f] }))}
        valor={opcao.forma}
        onMudar={(valor) => {
          if (!valor) return;
          const forma = valor as PaymentMethod;
          patch({
            forma,
            parcelas: forma === 'cartao' ? opcao.parcelas || 1 : undefined,
            parcelasSemJuros: forma === 'cartao' ? opcao.parcelasSemJuros || 12 : undefined,
            // A entrada é do cartão: Pix e dinheiro já são à vista
            entrada: forma === 'cartao' ? opcao.entrada : undefined,
            formaDaEntrada: forma === 'cartao' ? opcao.formaDaEntrada : undefined,
          });
        }}
      />

      {ehCartao && (
        <div className="grid grid-cols-2 gap-2.5">
          <ListaSuspensa
            id={`pagamento-parcelas-${opcao.id}`}
            rotulo="Parcelas"
            valor={String(parcelas)}
            onMudar={(v) => patch({ parcelas: Number(v) })}
            opcoes={Array.from({ length: 12 }, (_, i) => ({ valor: String(i + 1), rotulo: i === 0 ? 'À vista (1×)' : `${i + 1}×` }))}
            buscavel={false}
          />
          <ListaSuspensa
            id={`pagamento-sem-juros-${opcao.id}`}
            rotulo="Sem juros até"
            valor={String(semJuros)}
            onMudar={(v) => patch({ parcelasSemJuros: Number(v) })}
            opcoes={Array.from({ length: 12 }, (_, i) => ({ valor: String(i + 1), rotulo: `${i + 1}×` }))}
            buscavel={false}
          />
          <p
            className={`col-span-2 -mt-1 px-1 text-[13px] leading-snug ${
              temParcelaComJuros ? 'text-warn font-semibold' : 'text-ink-soft'
            }`}
          >
            {temParcelaComJuros
              ? `Da ${semJuros + 1}ª parcela em diante pode haver juros da operadora — confirme na maquininha.`
              : `${parcelas}× cabe dentro do limite sem juros.`}
          </p>
        </div>
      )}

      {/* Cartão com entrada: uma parte antes, por Pix ou dinheiro, e o restante no cartão. Só para
          constar no documento — quem acompanha pagamento a pagamento é o parcelado sem cartão. */}
      {ehCartao && (
        <div className="flex flex-col gap-2.5">
          <div>
            <OpcaoLigavel
              ligada={comEntrada}
              onMudar={(ligada) =>
                patch(
                  ligada
                    ? { entrada: opcao.entrada ?? 0, formaDaEntrada: opcao.formaDaEntrada || 'pix' }
                    : { entrada: undefined, formaDaEntrada: undefined }
                )
              }
            >
              Com entrada
            </OpcaoLigavel>
          </div>
          {comEntrada && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <CampoTinta
                rotulo="Entrada"
                htmlFor={`pagamento-entrada-${opcao.id}`}
                prefixo={<PrefixoReais />}
                erro={entradaCobreTudo ? 'A entrada cobre o valor todo — não sobra nada para o cartão.' : undefined}
              >
                <CampoDecimal
                  id={`pagamento-entrada-${opcao.id}`}
                  dinheiro
                  valor={opcao.entrada}
                  onMudar={(n) => patch({ entrada: n > 0 ? n : 0 })}
                  placeholder="0,00"
                  className={`${INPUT_TINTA} tabular-nums`}
                />
              </CampoTinta>
              <PilulasDeEscolha
                rotulo="Forma da entrada"
                compacta
                opcoes={[
                  { id: 'pix' as const, rotulo: 'Entrada no Pix' },
                  { id: 'dinheiro' as const, rotulo: 'Em dinheiro' },
                ]}
                valor={opcao.formaDaEntrada || 'pix'}
                onMudar={(f) => f && patch({ formaDaEntrada: f })}
              />
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <OpcaoLigavel
          ligada={opcao.temDesconto}
          onMudar={(ligada) =>
            patch({ temDesconto: ligada, descontoPercentual: ligada ? opcao.descontoPercentual : undefined })
          }
        >
          Desconto nesta forma
        </OpcaoLigavel>
        {opcao.temDesconto && (
          <CampoTinta
            rotulo="Desconto"
            htmlFor={`pagamento-desconto-${opcao.id}`}
            sufixo={<span className="text-[16px] font-semibold text-ink-soft">%</span>}
            className="w-32"
          >
            <CampoDecimal
              id={`pagamento-desconto-${opcao.id}`}
              valor={opcao.descontoPercentual}
              onMudar={(n) => patch({ descontoPercentual: Math.min(100, Math.max(0, n)) })}
              placeholder="0"
              className={`${INPUT_TINTA} tabular-nums`}
            />
          </CampoTinta>
        )}
      </div>

      {/* O que a cliente vê nesta forma — o número do cartão. */}
      <div className="pt-3 border-t border-ink/8 flex items-baseline justify-between gap-3">
        <span className="text-[14px] font-semibold text-ink-soft">
          {NOME_FORMA_PAGAMENTO[opcao.forma]}
          {ehCartao && parcelas > 1 ? ` em ${parcelas}×` : ''}
          {entrada > 0 ? ` · entrada ${ENTRADA_NA_FORMA[opcao.formaDaEntrada || 'pix']}` : ''}
        </span>
        <span className="text-[19px] font-bold text-ink tabular-nums text-right">
          {/* Com entrada, a linha só quebra depois do "+": a parcela fica inteira */}
          {entrada > 0 && <span className="whitespace-nowrap">{formatBRL(entrada)} +</span>}
          {entrada > 0 && ' '}
          <span className="whitespace-nowrap">
            {parcela !== null
              ? `${parcelas} × ${formatBRL(parcela)}`
              : formatBRL(entrada > 0 ? restante : valorFinal)}
          </span>
        </span>
      </div>
    </div>
  );
};
