import React, { useRef } from 'react';
import { Bold, Heading2, List } from 'lucide-react';
import { CAMPOS_DO_DOCUMENTO } from '../../utils/documentosDaClinica';
import { INPUT_TINTA, RotuloTinta } from '../common/Tinta';

/**
 * O campo do texto de um documento ou modelo: título, negrito e lista por botão, e os campos que o
 * sistema preenche, a um toque. O texto continua sendo texto: o que os botões fazem é escrever `##`,
 * `**` e `-` no lugar certo.
 */
export const CampoDoTexto: React.FC<{ id: string; valor: string; onMudar: (texto: string) => void; linhas?: number }> = ({
  id,
  valor,
  onMudar,
  linhas = 18,
}) => {
  const ref = useRef<HTMLTextAreaElement>(null);

  /** Troca o trecho selecionado e deixa a seleção em `[de, ate]` do texto novo. */
  const trocar = (fazer: (antes: string, meio: string, depois: string) => { texto: string; de: number; ate: number }) => {
    const area = ref.current;
    const inicio = area?.selectionStart ?? valor.length;
    const fim = area?.selectionEnd ?? valor.length;
    const novo = fazer(valor.slice(0, inicio), valor.slice(inicio, fim), valor.slice(fim));
    onMudar(novo.texto);
    requestAnimationFrame(() => {
      area?.focus();
      area?.setSelectionRange(novo.de, novo.ate);
    });
  };

  const inserir = (trecho: string) =>
    trocar((antes, _meio, depois) => {
      const cursor = antes.length + trecho.length;
      return { texto: antes + trecho + depois, de: cursor, ate: cursor };
    });

  const negrito = () =>
    trocar((antes, meio, depois) => {
      const alvo = meio.trim() || 'texto';
      return { texto: `${antes}**${alvo}**${depois}`, de: antes.length + 2, ate: antes.length + 2 + alvo.length };
    });

  /** Põe (ou tira) a marca no começo de cada linha escolhida. */
  const naLinha = (marca: string) =>
    trocar((antes, meio, depois) => {
      const comeco = antes.lastIndexOf('\n') + 1;
      const linhasDoTrecho = (antes.slice(comeco) + meio).split('\n');
      const jaTem = linhasDoTrecho.every((l) => l.startsWith(marca));
      const trecho = linhasDoTrecho.map((l) => (jaTem ? l.slice(marca.length) : marca + l.replace(/^(#{1,3}|-)\s+/, ''))).join('\n');
      const cursor = comeco + trecho.length;
      return { texto: antes.slice(0, comeco) + trecho + depois, de: cursor, ate: cursor };
    });

  const botao =
    'min-h-[44px] px-3.5 rounded-full bg-line-soft text-ink text-[14px] font-semibold inline-flex items-center gap-1.5 hover:bg-[#E6E2DA]';
  return (
    <div className="flex flex-col gap-3">
      <div>
        <RotuloTinta htmlFor={id}>Texto</RotuloTinta>
        <div className="flex flex-wrap gap-2 mb-2">
          <button type="button" onClick={() => naLinha('## ')} className={botao}>
            <Heading2 className="w-4 h-4" />
            Título
          </button>
          <button type="button" onClick={negrito} className={botao}>
            <Bold className="w-4 h-4" />
            Negrito
          </button>
          <button type="button" onClick={() => naLinha('- ')} className={botao}>
            <List className="w-4 h-4" />
            Lista
          </button>
        </div>
        <div className="rounded-2xl bg-line-soft px-4 py-3">
          <textarea
            id={id}
            ref={ref}
            rows={linhas}
            value={valor}
            onChange={(e) => onMudar(e.target.value)}
            className={`${INPUT_TINTA} resize-y leading-relaxed font-normal`}
          />
        </div>
      </div>
      <div>
        <RotuloTinta>Campos que o sistema preenche</RotuloTinta>
        <p className="text-[14px] text-ink-soft -mt-1 mb-2 leading-snug">Toque para pôr no texto, onde está o cursor.</p>
        <div className="flex flex-wrap gap-2">
          {CAMPOS_DO_DOCUMENTO.map((c) => (
            <button key={c.campo} type="button" onClick={() => inserir(`{${c.escrito}}`)} className={botao}>
              {c.rotulo}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
