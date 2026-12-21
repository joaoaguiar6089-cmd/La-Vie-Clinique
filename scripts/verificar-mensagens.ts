/**
 * Confere os textos do WhatsApp que a clínica edita em Ajustes → Mensagens: quem nunca editou
 * continua mandando, palavra por palavra, o que o sistema sempre mandou; quem editou manda o seu.
 * A confirmação do agendamento é conferida em `verificar-agendamento-link.ts`.
 *
 *   npx tsx scripts/verificar-mensagens.ts
 */
import {
  MENSAGENS,
  TIPOS_DE_MENSAGEM,
  camposDesconhecidos,
  comTextosPadrao,
  montarMensagem,
  semTextosPadrao,
} from '../src/utils/mensagensDoWhatsApp';
import { formatBRL } from '../src/utils/formatters';

let falhas = 0;
const ok = (nome: string, condicao: boolean, extra = '') => {
  console.log(`${condicao ? '  ok  ' : ' FALHA'}  ${nome}${!condicao && extra ? `  — ${extra}` : ''}`);
  if (!condicao) falhas++;
};
const igual = (nome: string, veio: string, esperado: string) => ok(nome, veio === esperado, JSON.stringify(veio));

const LINK = 'https://venusjk.ai.studio/la-vie?x=abc';
const ficha = { nome: 'Maria', procedimento: 'Botox', profissional: 'Dra. Ana', clinica: 'La Vie', link: LINK };
const orcamento = { nome: 'Maria', numero: '2026-0148', clinica: 'La Vie', link: LINK };
const recibo = { nome: 'Maria', valor: formatBRL(350), numero: '2026-0007', clinica: 'La Vie' };

console.log('\nSem edição, o texto de sempre');
const FICHA_DE_SEMPRE = (saudacao: string) =>
  `${saudacao} Segue o link da sua Ficha de Anamnese oficial da *La Vie* para o procedimento *Botox*:\n\n🔗 ${LINK}\n\nPor favor, preencha as respostas e, como combinamos, faça o envio de uma foto sua nítida da região para que a Dra. Ana realize o planejamento estético e anotações personalizadas na sua imagem.\n\nQualquer dúvida estamos à disposição!`;
igual('ficha', montarMensagem('anamnese', {}, ficha), FICHA_DE_SEMPRE('Olá, Maria!'));
igual('ficha sem paciente escolhida', montarMensagem('anamnese', {}, { ...ficha, nome: '' }), FICHA_DE_SEMPRE('Olá!'));
igual('orçamento', montarMensagem('orcamento', {}, orcamento), `Olá, Maria! Preparamos o seu orçamento (nº 2026-0148). É só abrir aqui: ${LINK}`);
igual('recibo', montarMensagem('recibo', {}, recibo), `Olá, Maria! Segue o recibo do seu pagamento de ${formatBRL(350)} (Nº 2026-0007). Agradecemos a confiança! — La Vie`);
igual('recibo sem nome', montarMensagem('recibo', {}, { ...recibo, nome: '' }).slice(0, 12), 'Olá! Segue o');

console.log('\nCom o texto da clínica');
igual('ficha', montarMensagem('anamnese', { mensagemDaAnamnese: '{Nome}, sua ficha com a {profissional}: {link}' }, ficha), `Maria, sua ficha com a Dra. Ana: ${LINK}`);
igual('orçamento sem o campo do link: vai no fim', montarMensagem('orcamento', { mensagemDoOrcamento: 'Oi {nome}' }, orcamento), `Oi Maria\n\n${LINK}`);
igual('recibo não leva link', montarMensagem('recibo', { mensagemDoRecibo: 'Obrigada, {nome}!' }, recibo), 'Obrigada, Maria!');
igual('cada mensagem usa só o próprio texto', montarMensagem('recibo', { mensagemDoOrcamento: 'X' }, recibo), montarMensagem('recibo', {}, recibo));
ok('campo de outra mensagem é apontado', camposDesconhecidos('recibo', '{hora} {valor} {link}').join() === '{hora},{link}');

console.log('\nFormulário e gravação');
for (const tipo of TIPOS_DE_MENSAGEM) {
  const { noPerfil, padrao } = MENSAGENS[tipo];
  ok(`${tipo}: o padrão só usa campos que existem`, camposDesconhecidos(tipo, padrao).length === 0);
  ok(`${tipo}: vazio mostra o padrão`, comTextosPadrao({ [noPerfil]: '' })[noPerfil] === padrao);
  ok(`${tipo}: o padrão é gravado como vazio`, semTextosPadrao({ [noPerfil]: padrao })[noPerfil] === '');
  ok(`${tipo}: o editado é mantido`, semTextosPadrao(comTextosPadrao({ [noPerfil]: 'Meu texto ' }))[noPerfil] === 'Meu texto');
}

console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} verificação(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
