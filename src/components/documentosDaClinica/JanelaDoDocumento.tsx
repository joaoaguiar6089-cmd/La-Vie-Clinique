import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, Loader2, X } from 'lucide-react';
import type { ProvaDoAceite } from '../../types';
import type { ProvaPublica } from '../../services/documentoPublicoApi';
import { useTravarRolagem, useVoltarFecha } from '../../hooks/useVoltarFecha';
import { baixarArquivo, gerarPdfDoElemento } from '../../utils/exportHelpers';
import { semAcentos } from '../../utils/documentosDaClinica';
import { PAGE_W } from '../documentos/estiloA4';
import { PaginasDoDocumento, type DocumentoParaImprimir } from './DocumentoPrintable';

const nomeDoArquivo = (d: DocumentoParaImprimir): string =>
  `${semAcentos(`${d.titulo} ${d.cliente?.nome || ''}${d.versao > 1 ? ` v${d.versao}` : ''}`)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)}.pdf`;

/**
 * O documento em folhas A4, em tamanho real, com o PDF para baixar. Serve à equipe e à cliente.
 *
 * Na captura a escala volta a 1: o html2canvas mede o elemento como ele está.
 */
export const JanelaDoDocumento: React.FC<{
  documento: DocumentoParaImprimir | null;
  prova?: ProvaDoAceite | ProvaPublica | null;
  paraAssinar?: boolean;
  onClose: () => void;
}> = ({ documento, prova, paraAssinar, onClose }) => {
  const [escala, setEscala] = useState(1);
  const [exportando, setExportando] = useState(false);
  const [erro, setErro] = useState('');
  const areaRef = useRef<HTMLDivElement>(null);
  const paginasRef = useRef<HTMLDivElement>(null);
  const aberto = !!documento;
  useVoltarFecha(aberto, onClose);
  useTravarRolagem(aberto);

  useEffect(() => {
    if (!aberto) return;
    setErro('');
    const ajustar = () => setEscala(Math.min(1, ((areaRef.current?.clientWidth ?? PAGE_W) - 24) / PAGE_W));
    ajustar();
    window.addEventListener('resize', ajustar);
    return () => window.removeEventListener('resize', ajustar);
  }, [aberto]);

  // O Esc fecha só esta janela: sem isto, o painel que está atrás também o ouviria, e fecharia junto.
  const fecharRef = useRef(onClose);
  fecharRef.current = onClose;
  useEffect(() => {
    if (!aberto) return;
    const noTeclado = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      fecharRef.current();
    };
    window.addEventListener('keydown', noTeclado, true);
    return () => window.removeEventListener('keydown', noTeclado, true);
  }, [aberto]);

  if (!documento) return null;

  const baixar = async () => {
    if (!paginasRef.current) return;
    setErro('');
    setExportando(true);
    try {
      // Deixa o navegador aplicar a escala 1 antes da captura.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      baixarArquivo(await gerarPdfDoElemento(paginasRef.current), nomeDoArquivo(documento));
    } catch (e) {
      console.error('Erro ao gerar o PDF do documento:', e);
      setErro('Não foi possível gerar o PDF. Tente de novo.');
    } finally {
      setExportando(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={documento.titulo} className="fixed inset-0 z-[70] bg-black/75 flex flex-col animate-veu">
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-ink shrink-0 pt-[max(12px,env(safe-area-inset-top))]">
        <h2 className="min-w-0 flex-1 text-[17px] text-white font-serif-luxury truncate">{documento.titulo}</h2>
        <button
          type="button"
          onClick={baixar}
          disabled={exportando}
          className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-full text-[14px] font-semibold whitespace-nowrap bg-brand-light text-ink disabled:opacity-60"
        >
          {exportando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          {exportando ? 'Gerando…' : 'Baixar PDF'}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={exportando}
          aria-label="Fechar"
          className="w-11 h-11 rounded-full flex items-center justify-center text-white/80 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      {erro && (
        <div role="alert" className="px-6 py-3 bg-danger-bg text-[14px] text-danger flex items-center gap-2 shrink-0">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {erro}
        </div>
      )}
      <div ref={areaRef} className="flex-1 overflow-auto p-3 sm:p-6">
        {/* `zoom`, e não `transform`: a altura acompanha a escala, e a rolagem termina na última folha. */}
        <div ref={paginasRef} className="flex flex-col gap-6 mx-auto relative" style={{ width: PAGE_W, zoom: exportando ? 1 : escala }}>
          <PaginasDoDocumento documento={documento} prova={prova} paraAssinar={paraAssinar} />
        </div>
      </div>
    </div>
  );
};
