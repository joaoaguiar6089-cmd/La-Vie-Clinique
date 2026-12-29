import type { DocumentoDaClinica, ProvaDoAceite } from '../types';
import { clinicaAtual } from '../lib/estadoDaClinica';

/**
 * A página da cliente fala com o servidor para abrir e aceitar um documento (`server/documentos.ts`).
 * Ela não lê nada direto do banco: o documento leva CPF e endereço, e só abre com CPF e nascimento.
 */

export class ErroDoDocumento extends Error {
  constructor(
    readonly codigo: string,
    readonly status: number,
    readonly detalhe?: unknown
  ) {
    super(codigo);
  }
}

/** A prova como a cliente a recebe: sem os arquivos do papel, que são da clínica. */
export type ProvaPublica = Omit<ProvaDoAceite, 'arquivos' | 'pacienteId' | 'ipsDoCaminho'> & { arquivosAssinados?: number };

export interface Identidade {
  cpf: string;
  nascimento: string;
}

const PRAZO_MS = 20000;

/** Um POST em `/api/documentos`. O painel passa o token; a cliente, nenhum. */
export async function chamarDocumentos<T>(rota: string, corpo: object, token?: string): Promise<T> {
  // AbortController à mão, e não AbortSignal.timeout: celulares mais antigos não têm o segundo.
  const controle = new AbortController();
  const prazo = setTimeout(() => controle.abort(), PRAZO_MS);
  let resposta: Response;
  try {
    resposta = await fetch(`/api/documentos/${rota}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(token ? corpo : { ...corpo, ...(clinicaAtual() ? { c: clinicaAtual() } : {}) }),
      signal: controle.signal,
    });
  } finally {
    clearTimeout(prazo);
  }
  const json: any = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new ErroDoDocumento(json?.erro || `http-${resposta.status}`, resposta.status, json?.detalhe);
  return json as T;
}

export interface DocumentoAberto {
  documento: DocumentoDaClinica;
  prova?: ProvaPublica;
}

/** Sem identidade, só diz se o link ainda vale. Lança `ErroDoDocumento` quando não vale. */
export const abrirDocumentoPublico = (id: string, quem?: Identidade) =>
  chamarDocumentos<{ precisaConfirmar?: true } & Partial<DocumentoAberto>>('abrir', { id, ...quem });

export const aceitarDocumentoPublico = (
  id: string,
  quem: Identidade,
  aceite: { codigo: string; aceito: boolean; nome?: string; assinatura?: string }
) => chamarDocumentos<Required<DocumentoAberto>>('aceitar', { id, ...quem, ...aceite });

export const pedirCorrecaoDoDocumento = (id: string, quem: Identidade, texto: string) =>
  chamarDocumentos<DocumentoAberto>('corrigir', { id, ...quem, texto });

/** Uma frase para a cliente, a partir do erro do servidor. */
export function mensagemParaACliente(erro: unknown): string {
  const codigo = erro instanceof ErroDoDocumento ? erro.codigo : '';
  switch (codigo) {
    case 'documento-nao-encontrado':
    case 'clinica-nao-encontrada':
      return 'Não encontramos esse documento. O link pode estar incompleto. Peça um novo à clínica.';
    case 'cancelado':
      return 'A clínica cancelou este documento. Ele não vale mais.';
    case 'substituido':
      return 'Este documento foi corrigido. Abra o link mais recente que a clínica enviou.';
    case 'identidade':
      return 'CPF ou data de nascimento não confere. Confira os dados e tente de novo.';
    case 'tentativas':
      return 'Foram muitas tentativas com dados que não conferem. Aguarde uma hora ou fale com a clínica.';
    case 'muitos-pedidos':
      return 'Muitos acessos em pouco tempo. Aguarde alguns minutos e tente de novo.';
    case 'nome-nao-confere':
      return 'O nome digitado precisa ser igual ao que está no documento.';
    case 'assinatura-obrigatoria':
      return 'Assine no quadro antes de aceitar.';
    case 'aceite-obrigatorio':
      return 'Marque que leu e aceita o documento.';
    case 'texto-obrigatorio':
      return 'Escreva o que precisa ser corrigido.';
    case 'ja-aceito':
      return 'Este documento já foi aceito. Recarregue a página para ver.';
    case 'texto-mudou':
    case 'situacao':
      return 'Este documento mudou enquanto a página estava aberta. Recarregue e confira de novo.';
    case 'servidor-nao-configurado':
      return 'Os documentos estão temporariamente fora do ar. Avise a clínica, por favor.';
    default:
      return 'Não foi possível concluir agora. Verifique sua conexão e tente de novo.';
  }
}
