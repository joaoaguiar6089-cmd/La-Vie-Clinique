import { getStorage, ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { app } from '../lib/firebase';
import { pastaDaClinica } from '../lib/clinicaAtual';
import { AnexoDoPedido, QuoteComprovante } from '../types';
import { downscaleImage } from '../utils/imageCompressor';

/**
 * Comprovantes de pagamento dos orçamentos, no Firebase Storage.
 *
 * Diferente de `imageStorage`, aqui a falha **não** cai para base64 dentro do documento: um PDF
 * de comprovante passa fácil do teto de 1 MB do Firestore, e o orçamento é lido inteiro pela
 * página pública. Se o Storage recusar, quem enviou precisa saber — a tela mostra o motivo e o
 * pagamento pode ser registrado sem o arquivo.
 *
 * Caminhos: `orcamentos/<id do orçamento>/comprovantes/<aleatório>` (o comprovante antigo, preso
 * ao orçamento) e `recibos/<id do recibo>/comprovantes/<aleatório>` (o da nota de recibo, que é
 * onde ele mora agora). Ver `storage.rules`.
 */

const storage = getStorage(app);

export const COMPROVANTE_TAMANHO_MAXIMO = 10 * 1024 * 1024;

/** Valor do `accept` do campo de arquivo. */
export const COMPROVANTE_TIPOS_ACEITOS = 'image/*,application/pdf';

/** Acima disto a foto é reduzida antes de subir — foto de celular chega a 8 MB à toa. */
const REDUZIR_FOTO_ACIMA_DE = 1.5 * 1024 * 1024;

export const comprovanteEhPdf = (c: Pick<QuoteComprovante, 'tipo'>): boolean =>
  c.tipo === 'application/pdf';

/** O que há de errado com o arquivo escolhido, ou `null` quando ele serve. */
export function problemaNoArquivoDeComprovante(arquivo: File): string | null {
  const ehImagem = arquivo.type.startsWith('image/');
  if (!ehImagem && arquivo.type !== 'application/pdf') {
    return 'Envie uma foto ou um PDF do comprovante.';
  }
  // Foto grande é reduzida antes de subir; PDF não tem como.
  if (!ehImagem && arquivo.size > COMPROVANTE_TAMANHO_MAXIMO) {
    return 'O PDF passa de 10 MB. Exporte de novo ou envie uma captura de tela.';
  }
  return null;
}

/**
 * Foto grande vira JPEG de até 2000px: continua legível (é um recibo, com letra miúda) e cabe no
 * limite. Se o navegador não conseguir abrir a imagem (HEIC fora do Safari, por exemplo), sobe o
 * arquivo original.
 */
export async function prepararArquivo(arquivo: File): Promise<{ corpo: Blob; tipo: string }> {
  if (!arquivo.type.startsWith('image/') || arquivo.size <= REDUZIR_FOTO_ACIMA_DE) {
    return { corpo: arquivo, tipo: arquivo.type };
  }
  try {
    const dataUrl = await downscaleImage(arquivo, 2000, 0.85);
    const corpo = await (await fetch(dataUrl)).blob();
    return { corpo, tipo: 'image/jpeg' };
  } catch {
    return { corpo: arquivo, tipo: arquivo.type };
  }
}

const EXTENSAO: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

/** Sobe o comprovante e devolve o registro a gravar no orçamento. Lança com mensagem legível. */
export async function enviarComprovante(quoteId: string, arquivo: File): Promise<QuoteComprovante> {
  return enviarComprovanteParaPasta(`orcamentos/${quoteId}/comprovantes`, '"orcamentos/"', arquivo);
}

/** O mesmo, para o comprovante anexado a uma nota de recibo. */
export async function enviarComprovanteDoRecibo(reciboId: string, arquivo: File): Promise<QuoteComprovante> {
  return enviarComprovanteParaPasta(`recibos/${reciboId}/comprovantes`, '"recibos/"', arquivo);
}

/**
 * A foto ou o PDF de um pedido de compra do Estoque, em `pedidos/<id do pedido>/`. Mesmas regras
 * do comprovante: foto grande é reduzida, PDF até 10 MB.
 */
export async function enviarAnexoDoPedido(pedidoId: string, arquivo: File): Promise<AnexoDoPedido> {
  const enviado = await enviarComprovanteParaPasta(`pedidos/${pedidoId}`, '"pedidos/"', arquivo, 'o pedido');
  return { ...enviado, caminho: `pedidos/${pedidoId}` };
}

/** O arquivo no Storage e o código (SHA-256) do que foi enviado, para a prova do aceite no papel. */
export interface AssinadoEnviado {
  caminho: string;
  nome: string;
  tipo: string;
  tamanho: number;
  codigo: string;
}

/**
 * Uma folha do documento assinado no papel, em `documentos/<id>/assinados/`. As regras só deixam
 * criar: o arquivo enviado não é mais trocado nem apagado.
 */
export async function enviarDocumentoAssinado(documentoId: string, arquivo: File): Promise<AssinadoEnviado> {
  const problema = problemaNoArquivoDeComprovante(arquivo);
  if (problema) throw new Error(problema.replace('do comprovante', 'do documento assinado'));
  const { corpo, tipo } = await prepararArquivo(arquivo);
  if (corpo.size > COMPROVANTE_TAMANHO_MAXIMO) throw new Error('O arquivo passa de 10 MB. Envie uma foto menor.');
  const extensao = EXTENSAO[tipo] || (tipo.startsWith('image/') ? 'jpg' : 'bin');
  const caminho = `${pastaDaClinica(`documentos/${documentoId}/assinados`)}/${crypto.randomUUID()}.${extensao}`;
  const bytes = await corpo.arrayBuffer();
  const resumo = await crypto.subtle.digest('SHA-256', bytes);
  try {
    await uploadBytes(ref(storage, caminho), corpo, { contentType: tipo });
  } catch (err) {
    if ((err as { code?: string })?.code === 'storage/unauthorized') {
      throw new Error('O arquivo foi recusado. Se continuar, avise o suporte: as regras dos documentos podem não estar publicadas.');
    }
    throw new Error(`Não foi possível enviar o documento assinado: ${(err as Error).message}`);
  }
  return {
    caminho,
    nome: arquivo.name || `assinado.${extensao}`,
    tipo,
    tamanho: corpo.size,
    codigo: [...new Uint8Array(resumo)].map((b) => b.toString(16).padStart(2, '0')).join(''),
  };
}

/** A URL para ver um arquivo guardado só pelo caminho (o documento assinado). */
export const urlDoArquivo = (caminho: string): Promise<string> => getDownloadURL(ref(storage, caminho));

async function enviarComprovanteParaPasta(
  pasta: string,
  nomeDaRegra: string,
  arquivo: File,
  oQue = 'o comprovante'
): Promise<QuoteComprovante> {
  const problema = problemaNoArquivoDeComprovante(arquivo);
  if (problema) throw new Error(problema);

  const { corpo, tipo } = await prepararArquivo(arquivo);
  if (corpo.size > COMPROVANTE_TAMANHO_MAXIMO) {
    throw new Error('O arquivo passa de 10 MB. Envie uma captura de tela do comprovante.');
  }

  const extensao = EXTENSAO[tipo] || (tipo.startsWith('image/') ? 'jpg' : 'bin');
  // Dentro da pasta da clínica do login na plataforma; o caminho de sempre no modo legado.
  const objeto = ref(storage, `${pastaDaClinica(pasta)}/${crypto.randomUUID()}.${extensao}`);

  try {
    await uploadBytes(objeto, corpo, { contentType: tipo });
    const url = await getDownloadURL(objeto);
    return {
      url,
      nome: arquivo.name || `comprovante.${extensao}`,
      tipo,
      enviadoEm: new Date().toISOString(),
    };
  } catch (err) {
    const codigo = (err as { code?: string })?.code;
    if (codigo === 'storage/unauthorized') {
      throw new Error(
        'O Firebase Storage recusou o arquivo. As regras de storage.rules com o caminho ' +
          `${nomeDaRegra} precisam estar publicadas no Firebase.`
      );
    }
    throw new Error(`Não foi possível enviar ${oQue}: ${(err as Error).message}`);
  }
}

/**
 * Apaga do Storage um comprovante que saiu do orçamento (trocado, removido ou pagamento
 * desfeito). Silencioso: arquivo já removido ou sem permissão não é problema da tela.
 */
export async function apagarComprovante(comprovante?: Pick<QuoteComprovante, 'url'> | null): Promise<void> {
  if (!comprovante?.url) return;
  try {
    await deleteObject(ref(storage, comprovante.url));
  } catch {
    // Já não existe, ou as regras recusaram — ignorar.
  }
}
