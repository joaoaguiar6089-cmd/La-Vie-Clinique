import type { NivelDoAceite, TipoDeDocumento } from '../types';

/**
 * Os quatro modelos com que a clínica começa, sempre em **rascunho**: nenhum aparece na hora de
 * enviar um documento antes de alguém da clínica ler, completar as lacunas (`[preencher: …]`) e
 * marcar como pronto. O contrato, em especial, precisa passar por um advogado antes do uso.
 *
 * O que está escrito aqui só vale para quem criar o modelo a partir de agora: o texto que a clínica
 * já salvou é dela, e mudar este arquivo não mexe nele.
 */
export interface ModeloPronto {
  chave: string;
  nome: string;
  tipo: TipoDeDocumento;
  nivel: NivelDoAceite;
  /** A frase que explica o modelo na tela. */
  descricao: string;
  texto: string;
}

const CONTRATO = `**CONTRATADA:** {clínica}, CNPJ {CNPJ}, com endereço em {endereço da clínica}.

**CONTRATANTE:** {nome}, CPF {CPF}, data de nascimento {nascimento}, com endereço em {endereço} e telefone {telefone}.

As partes combinam o que segue.

## 1. O que está sendo contratado
A CONTRATADA prestará à CONTRATANTE os seguintes serviços: {procedimentos}.

Cada procedimento só será realizado depois da avaliação e do preenchimento da ficha de anamnese, e poderá ser adiado ou recusado se a profissional identificar contraindicação.

## 2. Valor e pagamento
O valor total é de {valor}, a ser pago da seguinte forma: {pagamento}.

Em caso de atraso, [preencher: multa e juros combinados, ou retire esta frase].

## 3. O que a CONTRATADA se compromete a fazer
- Realizar os procedimentos com profissionais habilitados e produtos regularizados.
- Informar, antes de cada procedimento, os cuidados, os riscos e o que se pode esperar.
- Prestar acompanhamento depois do procedimento, conforme combinado na avaliação.

## 4. O que a CONTRATANTE se compromete a fazer
- Informar a verdade sobre a saúde, os medicamentos em uso, alergias, gestação e procedimentos anteriores, e avisar se algo mudar.
- Seguir as orientações de antes e de depois do procedimento.
- Comparecer aos horários marcados e aos retornos.

## 5. Horários, faltas e remarcações
A remarcação ou o cancelamento de um horário deve ser avisado com pelo menos [preencher: quantas] horas de antecedência. Em caso de falta sem aviso, [preencher: o que acontece com a sessão].

## 6. Resultados
O resultado varia de pessoa para pessoa e depende das características do organismo, dos hábitos e do cumprimento das orientações. A CONTRATADA informou, na avaliação, o que é possível esperar no caso da CONTRATANTE.

## 7. Garantia
As condições de retorno e de garantia, quando houver, estão no Termo de Garantia entregue à CONTRATANTE. Elas não substituem os direitos previstos no Código de Defesa do Consumidor.

## 8. Desistência e cancelamento
Se este contrato for aceito fora da clínica, por link ou telefone, a CONTRATANTE pode desistir em até 7 dias, contados do aceite, e receber de volta o que pagou (art. 49 do Código de Defesa do Consumidor).

Depois desse prazo, ou se o contrato for assinado na clínica, o cancelamento segue esta regra: [preencher: regra de cancelamento e devolução do que ainda não foi usado].

## 9. Uso dos dados pessoais
A CONTRATADA usa os dados da CONTRATANTE para prestar os serviços, guardar o histórico do atendimento e cumprir obrigações legais, conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018). O uso de fotos em redes sociais ou divulgação depende de autorização separada.

## 10. Aceite por meio eletrônico
As partes concordam que este contrato pode ser aceito por meio eletrônico e reconhecem como válido o registro desse aceite, com a confirmação de CPF e data de nascimento, data, hora, endereço de internet (IP), aparelho usado e o código que identifica o texto, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001.

## 11. Contratante menor de idade
Se a CONTRATANTE tiver menos de 18 anos, este contrato deve ser assinado no papel pelo responsável legal, que passa a responder por ele.

## 12. Foro
Fica escolhido o foro do domicílio da CONTRATANTE para resolver qualquer questão sobre este contrato.

{cidade}, {data}.`;

const GARANTIA = `Este termo explica a garantia que {clínica} oferece a {nome}, CPF {CPF}, para: {procedimentos}.

## 1. O que a garantia cobre
[preencher: o que é refeito ou corrigido sem custo, por exemplo um retoque de avaliação].

## 2. Prazo
A garantia vale por [preencher: quantos] dias, contados da data do procedimento. Ela se soma aos prazos que a lei já dá ao consumidor e não os substitui (art. 50 do Código de Defesa do Consumidor).

## 3. Como usar
- Entre em contato com a clínica assim que perceber algo diferente do esperado.
- Compareça à avaliação de retorno, na clínica: {endereço da clínica}.
- A profissional avalia e explica o que será feito.

## 4. O que a garantia não cobre
- Resultado prejudicado pelo descumprimento das orientações entregues.
- Procedimento feito em outro local, na mesma região, depois do nosso atendimento.
- Mudanças naturais do organismo com o tempo, gestação, variação de peso ou uso de medicamento que interfira no resultado.
- [preencher: outras situações, ou retire esta linha].

## 5. Retorno
O retorno de acompanhamento deve ser feito em até [preencher: quantos] dias depois do procedimento.

{cidade}, {data}.`;

const TERMO = `Eu, {nome}, CPF {CPF}, data de nascimento {nascimento}, autorizo a equipe de {clínica} a realizar em mim: {procedimentos}.

## 1. O que me foi explicado
- Como o procedimento é feito e para que serve.
- O que posso esperar e que o resultado varia de pessoa para pessoa.
- Quais são as alternativas, inclusive não fazer o procedimento.

## 2. Riscos e reações possíveis
Recebi a explicação de que podem ocorrer: [preencher: reações comuns, por exemplo vermelhidão, inchaço e sensibilidade], e, com menos frequência, [preencher: reações raras e complicações].

## 3. Quando não fazer
O procedimento não é indicado em caso de: [preencher: contraindicações]. Declaro que não estou em nenhuma dessas situações ou que avisei a profissional.

## 4. O que eu declaro
- Respondi a verdade na ficha de anamnese e não escondi doença, alergia, gestação, medicamento ou procedimento anterior.
- Recebi e vou seguir as orientações de antes e de depois.
- Tive a oportunidade de fazer perguntas, e elas foram respondidas.
- Sei que posso desistir deste consentimento a qualquer momento antes do procedimento.

## 5. Se algo não estiver bem
Vou avisar a clínica imediatamente se tiver dor forte, febre, mudança na cor da pele, falta de ar ou qualquer reação que me preocupe, e procurar um pronto atendimento se for uma emergência.

{cidade}, {data}.`;

const ORIENTACOES = `{nome}, estas são as orientações para o seu procedimento em {clínica}: {procedimentos}.

## Antes
- Avise se estiver com gripe, febre, com lesão na pele da região ou se começou a tomar algum medicamento.
- Venha com a pele limpa, sem maquiagem nem creme na região.
- [preencher: outros cuidados de antes, por exemplo evitar sol ou bebida alcoólica por 24 horas].

## Nas primeiras 24 horas
- Não massageie nem aperte a região.
- Evite exercício físico, sauna e banho muito quente.
- [preencher: outros cuidados das primeiras horas].

## Nos dias seguintes
- Use protetor solar e evite sol direto na região.
- [preencher: cuidados dos dias seguintes e por quanto tempo].

## Fale com a clínica se tiver
- Dor forte ou que aumenta.
- Febre, calor intenso, secreção ou mudança na cor da pele.
- Qualquer reação que preocupe você.

Se for uma emergência, procure o pronto atendimento mais próximo.`;

export const MODELOS_PRONTOS: ModeloPronto[] = [
  {
    chave: 'contrato',
    nome: 'Contrato de prestação de serviços',
    tipo: 'contrato',
    nivel: 'reforcado',
    descricao: 'Partes, serviços, valor, faltas, desistência e aceite pela internet. Peça a um advogado para revisar.',
    texto: CONTRATO,
  },
  {
    chave: 'garantia',
    nome: 'Termo de garantia',
    tipo: 'garantia',
    nivel: 'reforcado',
    descricao: 'O que a garantia cobre, por quanto tempo e como usar.',
    texto: GARANTIA,
  },
  {
    chave: 'termo',
    nome: 'Termo do procedimento',
    tipo: 'termo',
    nivel: 'reforcado',
    descricao: 'O consentimento da cliente: riscos, contraindicações e o que ela declara.',
    texto: TERMO,
  },
  {
    chave: 'orientacoes',
    nome: 'Orientações de antes e depois',
    tipo: 'orientacoes',
    nivel: 'simples',
    descricao: 'Os cuidados do procedimento, para ela confirmar que leu.',
    texto: ORIENTACOES,
  },
];
