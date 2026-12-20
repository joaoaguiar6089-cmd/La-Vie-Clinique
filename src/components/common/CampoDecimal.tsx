import React, { useEffect, useRef, useState } from 'react';
import { lerNumeroBR, mostrarNumeroBR } from '../../utils/numeroDigitado';

type AtributosDoInput = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type' | 'inputMode' | 'defaultValue'
>;

interface CampoDecimalProps extends AtributosDoInput {
  /** O número que o campo mostra. Zero ou nada = campo vazio. */
  valor: number | undefined | null;
  /** A cada tecla, o número lido (0 quando vazio) e se o campo ficou vazio. */
  onMudar: (valor: number, vazio: boolean) => void;
  /** Até quantas casas o campo mostra quando não está sendo digitado — 4 no preço por unidade. */
  casas?: number;
  /** Campo de dinheiro: "3.250" é milhar, e o número volta com o ponto de milhar e duas casas. */
  dinheiro?: boolean;
}

/**
 * O campo de número que aceita vírgula — "3.250,00", "54,17", "0,0035".
 *
 * Texto (`inputMode="decimal"`), e não `type="number"`: este recusa a vírgula em vários
 * navegadores e apaga o valor sem avisar. Enquanto se digita, o campo guarda o texto do jeito que
 * está ("2," no meio do caminho); ao sair, ele é reescrito a partir do número. Quando o valor muda
 * por fora — a calculadora da linha refez o preço por unidade —, o campo mostra o novo.
 */
export const CampoDecimal: React.FC<CampoDecimalProps> = ({
  valor,
  onMudar,
  casas = 2,
  dinheiro = false,
  onFocus,
  onBlur,
  ...resto
}) => {
  const formatar = (n: number | undefined | null) => mostrarNumeroBR(n, casas, { dinheiro });
  const [texto, setTexto] = useState(() => formatar(valor));
  const focado = useRef(false);

  // O valor mudou por fora: mostra o novo — a não ser que seja o mesmo número do texto em edição
  // (o "2," que acabou de virar 2 não pode perder a vírgula).
  useEffect(() => {
    const atual = typeof valor === 'number' && Number.isFinite(valor) ? valor : 0;
    const digitado = lerNumeroBR(texto, { dinheiro });
    if (focado.current && Math.abs(digitado - atual) < 0.005) return;
    setTexto(formatar(valor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);

  return (
    <input
      {...resto}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={texto}
      onChange={(e) => {
        const novo = e.target.value;
        setTexto(novo);
        onMudar(lerNumeroBR(novo, { dinheiro }), novo.trim() === '');
      }}
      onFocus={(e) => {
        focado.current = true;
        onFocus?.(e);
      }}
      onBlur={(e) => {
        focado.current = false;
        setTexto(formatar(valor));
        onBlur?.(e);
      }}
    />
  );
};
