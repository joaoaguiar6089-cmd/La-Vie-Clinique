import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { AnamnesisRecord, ProvaDoAceite } from '../../types';
import { provaDoAceite } from '../../services/documentosDaClinica';
import { aparelhoLegivel, codigoLegivel } from '../../utils/documentosDaClinica';
import { dataHoraDaProva } from '../documentosDaClinica/DocumentoPrintable';

/**
 * O aceite do termo no pé da ficha de anamnese. Só diz que ela aceitou quando há registro disso.
 *
 * A equipe vê a prova (data, IP, aparelho e código do texto); a cliente, a data. A ficha sem registro
 * foi preenchida na clínica ou enviada antes de o registro existir, e é isso que aparece.
 */
export const AceiteNaFicha: React.FC<{ record: AnamnesisRecord; paraAEquipe: boolean }> = ({ record, paraAEquipe }) => {
  const [prova, setProva] = useState<ProvaDoAceite | null>(null);
  const aceite = record.aceite;
  const provaId = aceite?.provaId;

  useEffect(() => {
    setProva(null);
    if (!paraAEquipe || !provaId) return;
    let vivo = true;
    provaDoAceite(provaId)
      .then((p) => vivo && setProva(p))
      .catch((e) => console.warn('A prova do aceite não pôde ser lida:', e));
    return () => {
      vivo = false;
    };
  }, [paraAEquipe, provaId]);

  if (!aceite) {
    return paraAEquipe ? (
      <p className="mt-4 text-[10px] text-gray-500 leading-relaxed">
        Sem registro de aceite pela internet: a ficha foi preenchida na clínica ou é anterior ao registro do aceite.
      </p>
    ) : null;
  }

  const linhas: [string, string | undefined][] = [
    ['IP', prova?.ip],
    ['Aparelho', aparelhoLegivel(prova?.aparelho) || prova?.aparelho],
    ['Código do termo (SHA-256)', codigoLegivel(aceite.codigo)],
    ['Código das respostas (SHA-256)', codigoLegivel(prova?.codigoDasRespostas)],
  ];
  return (
    <div className="mt-4 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xs px-3 py-2 page-break-inside-avoid">
      <p className="flex items-start gap-2">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-px" />
        <span>
          Termo aceito pela internet por {record.pacienteNome} em {dataHoraDaProva(aceite.em)}.
        </span>
      </p>
      {paraAEquipe && (
        <dl className="mt-1.5 pl-[22px] text-[10px] leading-relaxed text-gray-600">
          {linhas
            .filter(([, valor]) => valor)
            .map(([rotulo, valor]) => (
              <div key={rotulo} className="break-all">
                <dt className="inline font-semibold">{rotulo}: </dt>
                <dd className="inline">{valor}</dd>
              </div>
            ))}
        </dl>
      )}
    </div>
  );
};
