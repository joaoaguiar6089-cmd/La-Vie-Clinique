/**
 * Confere o que as telas e os PDFs mostram e o endereço de cada tela do painel:
 *   - `formatarTelefone`: uma forma só para o telefone, sem estragar o que não é telefone;
 *   - `enderecoDaTela`: ida e volta de cada tela, e a raiz e os links da paciente fora disso;
 *   - `avisoDosDiasOcultos`: a frase que conta quais dias a semana da agenda não mostra.
 *
 *   npx tsx scripts/verificar-acabamento.ts
 */
import type { AppView, Attendance } from '../src/types';
import { avisoDosDiasOcultos, diasDaSemanaDe, diasVisiveisDaSemana } from '../src/utils/agenda';
import { caminhoDaTela, telaDoCaminho } from '../src/utils/enderecoDaTela';
import { enderecoDoCaminho } from '../src/utils/enderecoNoLink';
import { formatarTelefone } from '../src/utils/formatters';

let falhas = 0;
const igual = (nome: string, saiu: unknown, esperado: unknown) => {
  const certo = JSON.stringify(saiu) === JSON.stringify(esperado);
  console.log(`${certo ? '  ok  ' : ' FALHA'}  ${nome}${certo ? '' : `  — saiu ${JSON.stringify(saiu)}`}`);
  if (!certo) falhas++;
};

console.log('\nTelefone');
igual('celular só com números', formatarTelefone('92991556688'), '(92) 99155-6688');
igual('fixo só com números', formatarTelefone('9233334444'), '(92) 3333-4444');
igual('com o 55 e o mais', formatarTelefone('+55 92 99155-6688'), '(92) 99155-6688');
igual('com o 55 sem o mais', formatarTelefone('5592991556688'), '(92) 99155-6688');
igual('com o zero da operadora', formatarTelefone('092 99155 6688'), '(92) 99155-6688');
igual('DDD 55 não é confundido com o Brasil', formatarTelefone('55991556688'), '(55) 99155-6688');
igual('já formatado continua igual', formatarTelefone('(92) 99155-6688'), '(92) 99155-6688');
igual('sem DDD', formatarTelefone('991556688'), '99155-6688');
igual('e-mail fica como veio', formatarTelefone('ana@exemplo.com'), 'ana@exemplo.com');
igual('número de fora do Brasil fica como veio', formatarTelefone('+1 305 555 0100'), '+1 305 555 0100');
igual('número com anotação fica como veio', formatarTelefone('92991556688 (mãe)'), '92991556688 (mãe)');
igual('dois números ficam como vieram', formatarTelefone('92991556688 92981112222'), '92991556688 92981112222');
igual('vazio e ausente', [formatarTelefone(''), formatarTelefone(undefined), formatarTelefone(null)], ['', '', '']);

console.log('\nEndereço das telas');
const telas: AppView[] = [
  'hoje', 'agenda', 'procedures', 'patients', 'anamnesis', 'acompanhamento', 'estoque', 'quotes', 'financeiro', 'settings',
];
igual('cada tela volta do próprio endereço', telas.map((t) => telaDoCaminho(caminhoDaTela(t))), telas);
igual('nenhum endereço repetido', new Set(telas.map(caminhoDaTela)).size, telas.length);
igual('a barra no fim não atrapalha', telaDoCaminho('/painel/agenda/'), 'agenda');
igual('o que não é tela', ['/', '/painel', '/painel/nada', '/la-vie', '/painel/agenda/x'].map(telaDoCaminho), [null, null, null, null, null]);
igual('tela do painel não vira nome de clínica', ['/painel', ...telas.map(caminhoDaTela)].map(enderecoDoCaminho).join(''), '');

console.log('\nDias ocultos da semana');
const semana = diasDaSemanaDe('2026-12-29');
const segASex = [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, abre: '09:00', fecha: '18:00' }));
const clinica = { agendaExpediente: segASex } as Parameters<typeof diasVisiveisDaSemana>[2];
const nada = diasVisiveisDaSemana(semana, [], clinica);
igual('sábado e domingo fechados', avisoDosDiasOcultos(semana, nada),
  'Domingo (27/12) e sábado (02/01) não aparecem: a clínica não abre e não há nada marcado.');
const comSabado = diasVisiveisDaSemana(semana, [{ data: '2027-01-02', status: 'agendado' } as Attendance], clinica);
igual('com encaixe no sábado, só o domingo', avisoDosDiasOcultos(semana, comSabado),
  'Domingo (27/12) não aparece: a clínica não abre e não há nada marcado.');
igual('com filtro, a frase diz que é só nele', avisoDosDiasOcultos(semana, comSabado, true),
  'Domingo (27/12) não aparece: a clínica não abre e não há nada marcado neste filtro.');
igual('semana inteira à vista, sem aviso', avisoDosDiasOcultos(semana, semana), '');

console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
