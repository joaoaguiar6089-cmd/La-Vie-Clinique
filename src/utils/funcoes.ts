/**
 * As funções da equipe e o que cada uma alcança.
 *
 * A função mora na claim `papel` do login (gravada só pelo servidor, ver `server/equipe.ts`), e
 * quem a faz valer são as regras do banco e do Storage (`zulia/firestore.rules`,
 * `zulia/storage.rules`). Esta tabela é o espelho delas para as telas: esconde o que a regra
 * recusaria, para ninguém tocar num botão que não funciona. **Mudou aqui, muda lá** —
 * `scripts/verificar-regras-zulia.ts` confere as duas contra os emuladores.
 *
 * Módulo puro, sem Firebase: o servidor e os scripts usam o mesmo.
 */

export type Papel = 'admin' | 'profissional' | 'recepcao' | 'financeiro';

export const PAPEIS: readonly Papel[] = ['admin', 'profissional', 'recepcao', 'financeiro'];

export type Permissao =
  /** Marcar, remarcar, confirmar e cadastrar cliente. Todo mundo vê a agenda; só estes mexem. */
  | 'agenda'
  /** Fichas, avaliações, relatórios, fotos clínicas — e o que apaga ou move isso (arquivo, junção). */
  | 'saude'
  /** Orçamentos, recibos e documentos. */
  | 'vendas'
  /** Quanto a clínica paga: custo de produto, lote, compra, margem, simulação. */
  | 'custos'
  /** O painel do Financeiro (faturamento, margem do mês). */
  | 'painelFinanceiro'
  /** O catálogo de procedimentos, com preço e consumo padrão. */
  | 'catalogo'
  /** Equipe, Ajustes da clínica e o histórico de alterações. */
  | 'administrar';

const PERMISSOES: Record<Papel, readonly Permissao[]> = {
  admin: ['agenda', 'saude', 'vendas', 'custos', 'painelFinanceiro', 'catalogo', 'administrar'],
  profissional: ['agenda', 'saude', 'vendas', 'custos', 'catalogo'],
  recepcao: ['agenda', 'vendas'],
  financeiro: ['vendas', 'custos', 'painelFinanceiro'],
};

export const FUNCOES: Record<Papel, { rotulo: string; descricao: string }> = {
  admin: { rotulo: 'Administradora', descricao: 'Acesso a tudo, inclusive equipe, ajustes e histórico.' },
  profissional: {
    rotulo: 'Profissional',
    descricao: 'Agenda, fichas, relatórios, orçamentos, estoque e custos. Não vê o painel financeiro nem os ajustes.',
  },
  recepcao: {
    rotulo: 'Recepção',
    descricao: 'Agenda, cadastro, orçamentos e recibos. Não vê fichas de saúde nem custos.',
  },
  financeiro: {
    rotulo: 'Financeiro',
    descricao: 'Orçamentos, recibos, custos e painel financeiro. Vê a agenda sem alterar e não vê fichas de saúde.',
  },
};

/** A claim (ou o que veio no pedido) como função conhecida, ou `null`. */
export const papelValido = (valor: unknown): Papel | null =>
  typeof valor === 'string' && (PAPEIS as readonly string[]).includes(valor) ? (valor as Papel) : null;

/**
 * O login desta função pode? Sem função na claim vale como profissional, que é o acesso que esses
 * logins sempre tiveram — as regras do banco decidem igual.
 */
export const podeFazer = (papel: Papel | null, permissao: Permissao): boolean =>
  PERMISSOES[papel ?? 'profissional'].includes(permissao);
