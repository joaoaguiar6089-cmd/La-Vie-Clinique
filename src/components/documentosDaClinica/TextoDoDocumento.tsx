import React, { useMemo } from 'react';
import { blocosDoTexto, type Trecho } from '../../utils/documentosDaClinica';

/** Um trecho de linha, com o negrito. Sempre texto: nada do documento vira HTML. */
export const Trechos: React.FC<{ trechos: Trecho[]; destacarLacunas?: boolean }> = ({ trechos, destacarLacunas }) => (
  <>
    {trechos.map((t, i) => {
      const conteudo = destacarLacunas ? comLacunas(t.texto) : t.texto;
      return t.negrito ? <strong key={i}>{conteudo}</strong> : <React.Fragment key={i}>{conteudo}</React.Fragment>;
    })}
  </>
);

/** O que ainda falta (`{campo}` sem valor e `[preencher: …]`) em destaque, na prévia da equipe. */
const comLacunas = (texto: string): React.ReactNode[] =>
  texto.split(/(\{[^{}\n]{1,60}\}|\[\s*preencher[^\]]*\])/i).map((parte, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="bg-warn-bg text-warn rounded px-1 font-semibold">
        {parte}
      </mark>
    ) : (
      parte
    )
  );

/**
 * O documento para ler na tela, do celular ao computador: título, parágrafos, listas. O PDF tem o
 * desenho dele (`DocumentoPrintable`), a partir dos mesmos blocos.
 */
export const TextoDoDocumento: React.FC<{ texto: string; destacarLacunas?: boolean; className?: string }> = ({
  texto,
  destacarLacunas,
  className = '',
}) => {
  const blocos = useMemo(() => blocosDoTexto(texto), [texto]);
  return (
    <div className={`text-[15px] leading-relaxed text-ink break-words ${className}`}>
      {blocos.map((b, i) => {
        if (b.tipo === 'titulo') {
          const conteudo = <Trechos trechos={b.trechos} destacarLacunas={destacarLacunas} />;
          return b.nivel === 1 ? (
            <h2 key={i} className="font-serif-luxury text-[22px] leading-tight mt-6 first:mt-0 mb-3">
              {conteudo}
            </h2>
          ) : (
            <h3 key={i} className={`font-sans font-semibold mt-5 first:mt-0 mb-1.5 ${b.nivel === 2 ? 'text-[16px]' : 'text-[15px]'}`}>
              {conteudo}
            </h3>
          );
        }
        if (b.tipo === 'item') {
          return (
            <div key={i} className={`flex gap-2 mb-1.5 ${b.recuado ? 'ml-5' : ''}`}>
              <span aria-hidden="true" className="text-brand">
                •
              </span>
              <span className="min-w-0">
                <Trechos trechos={b.trechos} destacarLacunas={destacarLacunas} />
              </span>
            </div>
          );
        }
        return (
          <p key={i} className="mb-3">
            {b.linhas.map((linha, j) => (
              <React.Fragment key={j}>
                {j > 0 && <br />}
                <Trechos trechos={linha} destacarLacunas={destacarLacunas} />
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
};
