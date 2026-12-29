import crypto from 'node:crypto';
import type { Request } from 'express';
import { FieldValue, type DocumentData } from 'firebase-admin/firestore';
import type { ProvaDoAceite } from '../src/types';

/**
 * A prova de um aceite (`document_acceptances`): o que identifica o texto, quem aceitou e de onde.
 * Usada pelos documentos da clínica (`server/documentos.ts`) e pela anamnese
 * (`server/fichaPublica.ts`). Só o servidor grava nesta coleção, e nenhuma regra deixa alterar.
 */

export const PROVAS = 'document_acceptances';

export const sha256 = (dado: string | Buffer): string => crypto.createHash('sha256').update(dado).digest('hex');

/** De onde veio o pedido. */
export interface OrigemDoPedido {
  ip: string;
  /**
   * O `X-Forwarded-For` inteiro. O primeiro endereço é o que o navegador diz ter e pode ser forjado;
   * os seguintes foram acrescentados pelos servidores do caminho. A prova guarda todos.
   */
  ipsDoCaminho?: string;
  aparelho?: string;
}

const cabecalho = (valor: string | string[] | undefined, max: number): string | undefined => {
  const texto = (Array.isArray(valor) ? valor.join(', ') : valor || '').replace(/[^\x20-\x7e\u00a0-\u024f]/g, '').trim();
  return texto ? texto.slice(0, max) : undefined;
};

export const origemDoPedido = (req: Request): OrigemDoPedido => ({
  ip: req.ip || req.socket.remoteAddress || 'desconhecido',
  ipsDoCaminho: cabecalho(req.headers['x-forwarded-for'], 500),
  aparelho: cabecalho(req.headers['user-agent'], 500),
});

/** A prova pronta para gravar, com a hora do banco ao lado da hora em texto. */
export const provaParaGravar = (prova: ProvaDoAceite): DocumentData => ({
  ...prova,
  registradoEm: FieldValue.serverTimestamp(),
});

/** O mesmo conteúdo sempre dá o mesmo texto, qualquer que seja a ordem dos campos. */
export const jsonEstavel = (valor: unknown): string => {
  if (Array.isArray(valor)) return `[${valor.map(jsonEstavel).join(',')}]`;
  if (valor && typeof valor === 'object') {
    return `{${Object.entries(valor as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${jsonEstavel(v)}`)
      .join(',')}}`;
  }
  return JSON.stringify(valor ?? null);
};
