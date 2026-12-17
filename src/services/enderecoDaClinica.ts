import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { auth } from '../lib/firebase';
import { definirEnderecoDaClinica, documentoDaPlataforma, enderecoDaClinica } from '../lib/clinicaAtual';
import { enderecoValido } from '../utils/enderecoNoLink';

/**
 * O nome da clínica nos links da paciente (`venusjk.ai.studio/<nome>?…`), do lado do painel. As
 * regras do nome estão em `src/utils/enderecoNoLink.ts`; quem reserva e grava é o servidor
 * (`server/enderecoDaClinica.ts`), porque o nome é único na plataforma.
 *
 * O nome mora em `clinicas/{c}.endereco`, que a equipe lê. Enquanto ele não chega, os links saem
 * com o código da clínica (`c=`), que também abre.
 */

export class ErroDoEndereco extends Error {
  constructor(
    readonly codigo: string,
    readonly status: number,
    readonly motivo?: string
  ) {
    super(codigo);
  }
}

async function chamar(rota: 'garantir' | 'trocar', corpo: unknown = {}): Promise<string> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new ErroDoEndereco('login', 401);
  let resposta: Response;
  try {
    resposta = await fetch(`/api/endereco-da-clinica/${rota}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(corpo),
    });
  } catch {
    throw new ErroDoEndereco('rede', 0);
  }
  const json: any = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new ErroDoEndereco(json?.erro || `http-${resposta.status}`, resposta.status, json?.motivo);
  return String(json?.endereco || '');
}

/** Troca o nome da clínica nos links (só a admin). Devolve o nome gravado. */
export const trocarEnderecoDaClinica = (endereco: string): Promise<string> => chamar('trocar', { endereco });

/**
 * Acompanha o nome da clínica do login e guarda para os links (`definirEnderecoDaClinica`). Se a
 * clínica ainda não tem nome, pede uma vez ao servidor para criar um a partir do nome dela. No modo
 * legado, nada.
 */
export function assinarEnderecoDaClinica(aoMudar?: (endereco: string | null) => void): () => void {
  const ref = documentoDaPlataforma();
  if (!ref) {
    aoMudar?.(null);
    return () => {};
  }
  let pediu = false;
  return onSnapshot(
    ref,
    (snap) => {
      const dados = snap.data();
      const endereco = enderecoValido(dados?.endereco) || null;
      definirEnderecoDaClinica(endereco);
      aoMudar?.(endereco);
      if (dados && !endereco && !pediu) {
        pediu = true;
        // O nome volta por esta mesma assinatura, quando o servidor gravar.
        chamar('garantir').catch((e) => console.warn('Não foi possível criar o nome da clínica nos links:', e));
      }
    },
    () => aoMudar?.(enderecoDaClinica())
  );
}

/** O nome da clínica nos links para um componente (`null` enquanto não chega, ou no legado). */
export function useEnderecoDaClinica(): string | null {
  const [endereco, setEndereco] = useState<string | null>(() => enderecoDaClinica());
  useEffect(() => assinarEnderecoDaClinica(setEndereco), []);
  return endereco;
}

/** Uma frase para a tela, a partir do erro do servidor. */
export function mensagemDoErroDoEndereco(erro: unknown): string {
  const e = erro instanceof ErroDoEndereco ? erro : null;
  switch (e?.codigo) {
    case 'em-uso':
      return 'Este nome já é de outra clínica. Escolha outro — por exemplo, com a cidade no fim.';
    case 'invalido':
      return e.motivo ? `Este nome não serve: ele ${e.motivo}.` : 'Este nome não serve.';
    case 'so-admin':
      return 'Só a administradora da clínica pode trocar o nome dos links.';
    case 'rede':
      return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
    case 'servidor-nao-configurado':
      return 'O servidor do site está sem a credencial. Confira os Secrets do AI Studio.';
    default:
      return 'Não foi possível salvar o nome agora. Tente de novo em alguns minutos.';
  }
}
