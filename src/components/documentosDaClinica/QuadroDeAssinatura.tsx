import React, { useEffect, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';

const LARGURA = 640;
const ALTURA = 240;

/**
 * O quadro para assinar com o dedo (ou o mouse). Devolve um PNG com fundo transparente, em tamanho
 * fixo, ou `''` enquanto não há traço que baste para ser uma assinatura.
 */
export const QuadroDeAssinatura: React.FC<{ onMudar: (png: string) => void }> = ({ onMudar }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ultimo = useRef<{ x: number; y: number } | null>(null);
  /** O quanto já foi riscado, em px do quadro: um toque sem querer não vale como assinatura. */
  const riscado = useRef(0);
  const [vazio, setVazio] = useState(true);

  const limpar = () => {
    const canvas = canvasRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, LARGURA, ALTURA);
    riscado.current = 0;
    setVazio(true);
    onMudar('');
  };

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1A1A1A';
  }, []);

  const ponto = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * LARGURA, y: ((e.clientY - r.top) / r.height) * ALTURA };
  };

  const comecar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    ultimo.current = ponto(e);
    setVazio(false);
  };

  const riscar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const de = ultimo.current;
    const ctx = e.currentTarget.getContext('2d');
    if (!de || !ctx) return;
    const ate = ponto(e);
    ctx.beginPath();
    ctx.moveTo(de.x, de.y);
    ctx.lineTo(ate.x, ate.y);
    ctx.stroke();
    riscado.current += Math.hypot(ate.x - de.x, ate.y - de.y);
    ultimo.current = ate;
  };

  const soltar = () => {
    if (!ultimo.current) return;
    ultimo.current = null;
    onMudar(riscado.current > 120 ? canvasRef.current?.toDataURL('image/png') || '' : '');
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <span className="text-[14px] font-semibold text-ink">Assine com o dedo</span>
        <button
          type="button"
          onClick={limpar}
          disabled={vazio}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-2 text-[14px] font-semibold text-info disabled:opacity-40"
        >
          <Eraser className="w-4 h-4" />
          Limpar
        </button>
      </div>
      <div className="relative rounded-2xl bg-white border border-ink/20 overflow-hidden">
        <canvas
          ref={canvasRef}
          width={LARGURA}
          height={ALTURA}
          aria-label="Quadro para assinar"
          onPointerDown={comecar}
          onPointerMove={riscar}
          onPointerUp={soltar}
          onPointerCancel={soltar}
          className="block w-full touch-none cursor-crosshair"
          style={{ aspectRatio: `${LARGURA} / ${ALTURA}` }}
        />
        <div aria-hidden="true" className="absolute left-6 right-6 bottom-[22%] border-b border-dashed border-ink/25 pointer-events-none" />
      </div>
    </div>
  );
};
