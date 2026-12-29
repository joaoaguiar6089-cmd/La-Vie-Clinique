import type { ClinicProfile, PessoaDeApoio, Professional } from '../types';
import type { Papel } from './funcoes';

/**
 * Quem é da equipe — a lista que as regras do Firestore usam para liberar o painel.
 *
 * As regras não conseguem procurar um uid dentro da lista `professionals` (é uma lista de mapas),
 * então o perfil da clínica guarda também `equipeUids`: só os uids das profissionais com login.
 * O painel grava essa lista a cada salvamento do perfil (`saveClinicProfileToDb`) e o servidor
 * confere de tempos em tempos (`server/equipe.ts`), para que um login criado ou removido valha
 * nas regras na mesma hora.
 *
 * Antes disto as regras liberavam tudo para "qualquer pessoa logada" — e o cadastro de contas é
 * aberto (o botão "Criar login" do painel depende dele), então qualquer pessoa que criasse uma
 * conta entrava no painel e lia recibos, atendimentos e financeiro.
 */

/** Os uids das profissionais com login, sem repetição e em ordem — a forma gravada no perfil. */
export const uidsDaEquipe = (professionals?: ReadonlyArray<{ uid?: unknown } | null | undefined>): string[] =>
  [
    ...new Set(
      (professionals || [])
        .map((p) => p?.uid)
        .filter((uid): uid is string => typeof uid === 'string' && uid.trim().length > 0)
    ),
  ].sort();

/** O login `uid` é de alguém da equipe? */
export const ehDaEquipe = (
  professionals: ReadonlyArray<{ uid?: unknown } | null | undefined> | undefined,
  uid: string | null | undefined
): boolean => !!uid && uidsDaEquipe(professionals).includes(uid);

/** As duas listas são iguais? (A gravada no perfil pode estar fora de ordem ou faltar.) */
export const mesmaEquipe = (a: unknown, b: string[]): boolean => {
  if (!Array.isArray(a)) return false;
  const ordenada = [...new Set(a.filter((x): x is string => typeof x === 'string'))].sort();
  return ordenada.length === b.length && ordenada.every((uid, i) => uid === b[i]);
};

// ==========================================
// QUEM ATENDE E QUEM É DE APOIO
// ==========================================

type EquipeDoPerfil = Pick<ClinicProfile, 'professionals' | 'equipeDeApoio'>;

/** Toda a equipe do perfil, quem atende primeiro. */
export const equipeInteira = (perfil: Partial<EquipeDoPerfil> | null | undefined): (Professional | PessoaDeApoio)[] => [
  ...(perfil?.professionals || []),
  ...(perfil?.equipeDeApoio || []),
];

/** A pessoa do login, atendendo ou não — é o nome dela que assina o que faz. */
export const pessoaDoLogin = (
  perfil: Partial<EquipeDoPerfil> | null | undefined,
  uid: string | null | undefined
): Professional | PessoaDeApoio | null => (uid ? equipeInteira(perfil).find((p) => p.uid === uid) || null : null);

/** A função que o perfil diz (a que vale é a do login, `clinicas/{c}.equipe`). */
export const funcaoNoPerfil = (pessoa: Professional | PessoaDeApoio): Papel =>
  'papel' in pessoa && pessoa.papel ? pessoa.papel : pessoa.isAdmin ? 'admin' : 'profissional';

/**
 * O perfil com esta pessoa na função nova: quem passa a ser recepção ou financeiro sai da lista de
 * quem atende (e da agenda), e quem volta a atender volta para ela, com o registro que tinha.
 */
export function comFuncao<T extends EquipeDoPerfil>(perfil: T, id: string, papel: Papel): T {
  const pessoa = equipeInteira(perfil).find((p) => p.id === id);
  if (!pessoa) return perfil;
  const { papel: _antes, ...dados } = pessoa as PessoaDeApoio;
  const trocar = <P extends Professional>(lista: P[], nova: P): P[] =>
    lista.some((p) => p.id === id) ? lista.map((p) => (p.id === id ? nova : p)) : [...lista, nova];
  const semEla = <P extends Professional>(lista: P[] | undefined): P[] => (lista || []).filter((p) => p.id !== id);

  if (papel === 'recepcao' || papel === 'financeiro') {
    return {
      ...perfil,
      professionals: semEla(perfil.professionals),
      equipeDeApoio: trocar<PessoaDeApoio>(perfil.equipeDeApoio || [], { ...dados, isAdmin: false, papel }),
    };
  }
  return {
    ...perfil,
    professionals: trocar<Professional>(perfil.professionals || [], { ...dados, isAdmin: papel === 'admin' }),
    equipeDeApoio: semEla(perfil.equipeDeApoio),
  };
}
