/**
 * Confere o que é puro nas funções da equipe e no histórico de alterações: a tabela que as telas
 * usam é a que a dona da plataforma aprovou, trocar a função de alguém não perde dados nem deixa a
 * recepção na lista de quem atende, e o histórico diz o que mudou sem copiar dado pessoal.
 *
 * As regras do banco são conferidas à parte, em `scripts/verificar-regras-zulia.ts`.
 *
 *   npx tsx scripts/verificar-funcoes.ts
 */
import type { Attendance, ClinicProfile, Patient, Quote } from '../src/types';
import { comFuncao, equipeInteira, funcaoNoPerfil, pessoaDoLogin } from '../src/utils/equipe';
import { PAPEIS, papelValido, podeFazer, type Papel, type Permissao } from '../src/utils/funcoes';
import {
  entradaDaEdicaoDoOrcamento,
  entradaDaExclusaoDaFicha,
  entradaDosAjustes,
  entradaDoAtendimento,
  entradaDoCadastro,
  entradaParaGravar,
  filtrarHistorico,
  type RegistroDoHistorico,
} from '../src/utils/historico';

let falhas = 0;
const ok = (nome: string, condicao: boolean, extra = '') => {
  console.log(`${condicao ? '  ok  ' : ' FALHA'}  ${nome}${extra ? `  — ${extra}` : ''}`);
  if (!condicao) falhas++;
};
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

console.log('A tabela aprovada');
// Linha por linha, como foi aprovada: administradora, profissional, recepção, financeiro.
const APROVADA: Record<Permissao, [boolean, boolean, boolean, boolean]> = {
  agenda: [true, true, true, false],
  saude: [true, true, false, false],
  vendas: [true, true, true, true],
  custos: [true, true, false, true],
  painelFinanceiro: [true, false, false, true],
  catalogo: [true, true, false, false],
  administrar: [true, false, false, false],
};
for (const [permissao, quem] of Object.entries(APROVADA) as [Permissao, boolean[]][]) {
  const certo = PAPEIS.every((papel, i) => podeFazer(papel, permissao) === quem[i]);
  ok(permissao, certo, certo ? '' : PAPEIS.map((p) => `${p}: ${podeFazer(p, permissao)}`).join(', '));
}
ok('login sem função vale como profissional', podeFazer(null, 'saude') && !podeFazer(null, 'administrar'));
ok('função desconhecida não é aceita', papelValido('gerente') === null && papelValido('recepcao') === 'recepcao');

console.log('\nTrocar a função de alguém');
const perfil = {
  professionals: [
    { id: 'a', name: 'Ana', uid: 'u-a', isAdmin: true },
    { id: 'b', name: 'Bia', uid: 'u-b', registroProfissional: 'CRM 1' },
  ],
  equipeDeApoio: [{ id: 'c', name: 'Caio', uid: 'u-c', papel: 'recepcao' }],
} as unknown as ClinicProfile;
const nomes = (p: ClinicProfile) => [p.professionals.map((x) => x.id), (p.equipeDeApoio || []).map((x) => x.id)];
const paraRecepcao = comFuncao(perfil, 'b', 'recepcao');
ok('quem vira recepção sai de quem atende', igual(nomes(paraRecepcao), [['a'], ['c', 'b']]));
ok('e não guarda marca de administradora', funcaoNoPerfil(equipeInteira(paraRecepcao).find((p) => p.id === 'b')!) === 'recepcao');
const deVolta = comFuncao(paraRecepcao, 'b', 'profissional');
ok('voltando a atender, volta com o registro', igual(nomes(deVolta), [['a', 'b'], ['c']]) && igual((deVolta.professionals[1] as unknown as Record<string, unknown>).registroProfissional, 'CRM 1'));
ok('e sem sobra da função antiga', !('papel' in deVolta.professionals[1]));
ok('recepção para financeiro fica no mesmo lugar', igual(nomes(comFuncao(perfil, 'c', 'financeiro')), [['a', 'b'], ['c']]));
ok('virar administradora marca o perfil', comFuncao(perfil, 'b', 'admin').professionals[1].isAdmin === true);
ok('id desconhecido não muda nada', comFuncao(perfil, 'z', 'admin') === perfil);
ok('o perfil original não é mexido', igual(nomes(perfil), [['a', 'b'], ['c']]));
ok('o nome de quem assina é achado nos dois grupos', pessoaDoLogin(perfil, 'u-c')?.name === 'Caio' && pessoaDoLogin(perfil, 'x') === null);
for (const papel of PAPEIS as readonly Papel[]) {
  const pessoa = equipeInteira(comFuncao(perfil, 'b', papel)).filter((p) => p.id === 'b');
  ok(`${papel}: a pessoa aparece uma vez só, com a função certa`, pessoa.length === 1 && funcaoNoPerfil(pessoa[0]) === papel);
}

console.log('\nO histórico');
const ana = { id: 'p1', nome: 'Ana', cpf: '11111111111', contato: '92 99999-0000' } as Patient;
const mudou = entradaDoCadastro(ana, { ...ana, cpf: '22222222222', contato: '92 98888-0000' }, { nasceu: false })!;
ok('cadastro: diz quais campos mudaram', igual(mudou.mudancas?.map((m) => m.campo), ['Telefone', 'CPF']));
ok('cadastro: nunca o valor', !/2222|9888|1111|99999/.test(JSON.stringify(mudou)));
ok('cadastro: gravar sem mudar nada não registra', entradaDoCadastro(ana, { ...ana, email: '' }, { nasceu: false }) === null);
ok('cadastro: só a pontuação do CPF não é mudança', entradaDoCadastro({ ...ana, cpf: '111.111.111-11' }, ana, { nasceu: false }) === null);
const visita = { id: 'a1', pacienteId: 'p1', pacienteNome: 'Ana', data: '2026-10-01', hora: '10:00', status: 'agendado', procedimentoNome: 'Peeling' } as Attendance;
const remarcou = entradaDoAtendimento(visita, { ...visita, hora: '11:00' })!;
ok('agenda: hora com de e para', igual(remarcou.mudancas, [{ campo: 'Hora', de: '10:00', para: '11:00' }]));
ok('agenda: gravar igual não registra', entradaDoAtendimento(visita, { ...visita }) === null);
const orcamento = { id: 'q1', numero: '7', pacienteNome: 'Ana', total: 100, itens: [] } as unknown as Quote;
ok('orçamento: total com de e para', entradaDaEdicaoDoOrcamento(orcamento, { ...orcamento, total: 150 })?.mudancas?.[0].campo === 'Total');
const ficha = entradaDaExclusaoDaFicha('a anamnese', 'r1', { pacienteId: 'p1', pacienteNome: 'Ana', respostas: { alergia: 'dipirona' } } as never);
ok('ficha: nenhuma resposta entra', !/dipirona|alergia/.test(JSON.stringify(ficha)));
const ajustes = { ...perfil, name: 'Clínica' } as ClinicProfile;
ok('ajustes: trocar a função de alguém não é registrado duas vezes', entradaDosAjustes(ajustes, comFuncao(ajustes, 'b', 'recepcao')) === null);
ok('ajustes: vazio e ausente são a mesma coisa', entradaDosAjustes(ajustes, { ...ajustes, mensagemDoRecibo: '', agendaSalas: [] }) === null);
ok('ajustes: diz o que mudou', entradaDosAjustes(ajustes, { ...ajustes, name: 'Outra' })?.mudancas?.[0].campo === 'Nome e apresentação');
const enorme = entradaParaGravar({
  area: 'orcamento',
  acao: 'x'.repeat(60),
  alvoId: 'y'.repeat(400),
  resumo: 'z'.repeat(900),
  mudancas: Array.from({ length: 80 }, (_, i) => ({ campo: `c${i}` })),
});
ok(
  'o que se grava cabe nos limites da regra',
  (enorme.acao as string).length <= 40 && (enorme.alvoId as string).length <= 200 && (enorme.resumo as string).length <= 500 && (enorme.mudancas as unknown[]).length <= 40
);
const registros = [
  { id: '1', em: '', porUid: 'u-a', porNome: 'Ana Lúcia', area: 'agenda', acao: 'criou', alvoId: '', resumo: 'Agendou Peeling de Zélia' },
  { id: '2', em: '', porUid: 'u-b', porNome: 'Bia', area: 'recibo', acao: 'criou', alvoId: '', resumo: 'Emitiu o recibo 3, de Zélia' },
] as RegistroDoHistorico[];
const ids = (f: Parameters<typeof filtrarHistorico>[1]) => filtrarHistorico(registros, f).map((r) => r.id).join();
ok('busca sem acento, em qualquer ordem', ids({ busca: 'zelia peeling' }) === '1' && ids({ busca: 'zelia' }) === '1,2');
ok('busca pelo nome de quem fez', ids({ busca: 'lucia' }) === '1');
ok('filtros por área e por pessoa', ids({ area: 'recibo' }) === '2' && ids({ porUid: 'u-a' }) === '1' && ids({ area: 'recibo', porUid: 'u-a' }) === '');

console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
