# Módulo de Orçamentos — especificação fechada

Documento de referência para a implementação do gerador de orçamentos da La Vie.
Consolida o design aprovado (`Orcamento La Vie.pdf`, página 1), os comentários do
João (página 2 do mesmo arquivo) e as decisões tomadas na sessão de levantamento.

Status: **aprovado, pronto para implementar** — 2026-09-08.

---

## 1. Navegação e acesso

- Novo item **"Orçamentos"** no menu lateral (`Navbar.tsx`, array `railItems`) e no
  menu mobile (hoje são botões fixos, não geram do array — precisa de um terceiro).
- `currentView` em `App.tsx` passa a aceitar `'quotes'`; o render é um ternário hoje
  e vira uma cadeia condicional.
- **Todas as profissionais veem todos os orçamentos** (sem escopo por autor). A
  secretaria precisa achar o orçamento de qualquer cliente para dar seguimento.
- O painel oferece: listar, filtrar por cliente, criar, editar rascunho, duplicar,
  substituir, baixar PDF e copiar/enviar link.

## 2. Dados e ciclo de vida

- Coleção `quotes` no Firestore, seguindo o padrão de `databaseService.ts`.
- **ID do documento = `crypto.randomUUID()`.** O link público não pode ser
  adivinhável — leitura liberada, **escrita somente autenticada**.
- Numeração `AAAA-####` via `runTransaction` sobre `counters/quotes_<ano>`,
  reiniciando a cada ano. O número é **gerado no primeiro salvamento**, não ao abrir
  o formulário: abrir e desistir não queima número. É imutável depois de gerado.
- Status: `rascunho` · `enviado` · `pago` · `recusado` · `expirado` · `cancelado`.
  - `expirado` é **calculado na hora** (comparando `dataValidade` com hoje), nunca
    gravado — sem job agendado.
  - `enviado` é marcado **automaticamente** no primeiro compartilhamento do link.
  - `pago` e `recusado` são o **desfecho, decidido pela profissional** (a cliente
    não marca nada pelo link). Em rascunho ou enviado — inclusive o enviado que
    passou da validade —, a linha do orçamento mostra **"Pagou"** e **"Recusou"**,
    tanto na tela de Orçamentos quanto na aba de orçamentos da paciente.
    Orçamento substituído não recebe desfecho: quem vale é o novo.
  - **Pagou** abre a folha de pagamento: data do pagamento (padrão hoje; é a data
    que o faturamento usa, em `pagoEm`). "Confirmar e criar nota de recibo" grava o
    pago e abre o formulário da **nota de recibo** (forma de pagamento, comprovante —
    ver `docs/recibos-spec.md`); "Só confirmar o pagamento" grava sem recibo, e a
    linha passa a oferecer **"Criar nota de recibo"** no lugar do antigo "Anexar
    comprovante". O comprovante anexado direto ao orçamento, de antes do recibo,
    continua na folha para ver, trocar ou remover.
  - **Recusou** pede confirmação e grava `recusadoEm`. O link da cliente não muda.
  - Pago e recusado podem ser **desfeitos** (engano): o orçamento volta para
    enviado, ou para rascunho se nunca foi compartilhado, e as datas saem junto.
    Desfazer o pagamento apaga também o comprovante e as notas de recibo dele.
  - O antigo `aceito` virou `pago`: documentos gravados como aceitos são lidos
    como pagos (`normalizarQuote`), com a data de aceite no lugar da de pagamento.
  - `cancelado` é o "excluir" de um orçamento já enviado.
- **Depois de "enviado", o orçamento trava.** Qualquer ajuste vira uma
  **substituição**: cria um orçamento novo (cópia do antigo, número novo) e grava no
  antigo `substituidoPor` (id + número), exibido na listagem e na página online do
  link antigo, com link para o novo.
- **Excluir depende de já ter saído da clínica**: rascunho é apagado de verdade
  (nunca foi enviado a ninguém); um orçamento já enviado vira `cancelado`, porque o
  link que a paciente tem no WhatsApp precisa continuar existindo para avisar que
  aquele orçamento não vale mais. Cancelado perde as ações de substituir e de
  registrar desfecho, e a página pública abre com uma tarja preta de cancelamento
  acima de tudo. Pago não se cancela, não se exclui nem se substitui — primeiro se
  desfaz o pagamento.
- Um orçamento **cancelado pode ser excluído em definitivo** depois — aí o link
  passa a mostrar "orçamento não encontrado", o que a confirmação avisa antes.
- Toda confirmação usa o `ConfirmDialog` (`src/components/ConfirmDialog.tsx`), nunca
  `window.confirm`: a caixa nativa é suprimida em contextos embutidos (iframe sem
  `allow-modals`, webviews, PWA) e devolve um valor sozinha sem mostrar nada — foi
  medido retornando `false` em 1ms aqui, e passando direto em outro navegador. Ou a
  exclusão nunca acontecia, ou acontecia sem perguntar.
- Valores em **reais** (`number`), consistente com `Procedure.price` e `formatBRL`.
- O documento guarda um **retrato dos dados da clínica** (`Quote.clinica`) gravado na
  emissão: nome, tagline, cidade, telefone, e-mail, Instagram e o aviso legal. Existe
  por dois motivos — a página pública não tem login e as regras não deixam ela ler
  `clinic_settings` (que contém e-mails e UIDs de acesso das profissionais); e um
  orçamento já enviado deve preservar o contato que a paciente recebeu.

## 3. Cadastro do procedimento (`ProcedureFormModal`)

- Nova seção **"Detalhes para orçamento"**: lista livre de pares título + resposta
  (produto/marca, unidades estimadas, duração do efeito, anestesia, intervalo,
  resultado visível, retoque incluso…), com adicionar, editar e excluir.
- Os quatro campos que já existem continuam onde estão (alimentam o catálogo
  público) e entram **mesclados** como detalhes ao montar o orçamento:
  - `duration` → "Tempo em clínica"
  - `sessionsRecommended` → "Sessões"
  - `recoveryTime` → "Recuperação"
  - `areasTreated` → "Áreas tratadas" (join com ", ")
- Esses detalhes **só se editam aqui**. O item do orçamento os recebe na montagem e os
  mostra como estão (PDF e página pública), sem campo para mexer — quem quiser mudar um
  detalhe muda no cadastro do procedimento.
- **"Mais de 1 sessão"** (`sessoesInclusas`): checkbox + quantidade, tanto no painel do laser
  quanto no formulário completo. É um número, separado do texto livre de `sessionsRecommended`
  ("1 a 3 sessões anuais"), porque só o número dá para o orçamento herdar. Desmarcar apaga o
  campo no banco (`deleteField`), já que a gravação é `merge: true`.

## 4. Formulário gerador (`QuoteFormModal`)

Modal com seções empilhadas, no padrão de `ProcedureFormModal` /
`ClinicSettingsModal` (`glass-card`, `glass-input`). **Tudo reativo — sem botão
"calcular".**

**Janela central no computador e hierarquia nova** (2026-11-12)
- No computador o orçamento abre como os relatórios: janela no meio da tela
  (`SidePanel formato="central"`), as quatro etapas em abas presas sob o título e,
  no rodapé preto, o total, o voltar e o seguir. Cada etapa em colunas: paciente ao
  lado da mensagem de abertura; procedimentos ao lado de "Desconto e total" (preso
  enquanto a lista rola); formas de pagamento ao lado da negociação e observações;
  a revisão centralizada. No celular continua a tela cheia, etapas no cabeçalho preto.
- Títulos de seção em serifa grande (`TituloDeSecao`, em `PecasDoOrcamento`); campos
  no padrão `CampoTinta` (rótulo dentro, 16px); as opções do item (desconto, mais de
  1 sessão, calcular por consumo) e do pagamento em pílulas que ficam pretas quando
  ligadas; cada item numerado e com o valor que soma no orçamento em destaque. Nada
  de rótulo em caixa alta bronze: bronze só sobre o preto.

**Identificação**
- Número: automático, somente leitura.
- Emissão: hoje. Validade: emissão + prazo padrão configurável (30 dias), editável.
- Paciente: busca com filtro por digitação sobre o cadastro (`Patient`), preenchendo
  nome e contato; permite paciente avulso digitado na hora.
- Checkbox "Já teve avaliação" → revela campo de data; a data só aparece no PDF se o
  checkbox estiver marcado.
- **Sem "responsável pelo orçamento"**: esse campo foi removido. A única profissional
  que existe no orçamento é a de cada procedimento (seção seguinte) — nem sempre é a
  mesma pessoa que faz tudo, então não fazia sentido ter uma "responsável geral".

**Mensagem de abertura**
- Textarea pré-preenchida pelo template configurável
  (`"{primeiroNome}, abaixo está o plano que desenhamos para você. Conte com a gente
  para alcançar sua melhor versão ✨"`), totalmente editável.

**Procedimentos** (repetível, ordenável)
- Abaixo da lista, lado a lado e do mesmo tamanho: **"+ Adicionar procedimento"** (preto, a
  ação principal; abre a busca no catálogo) e **"+ Adicionar produto"** (branco). Embaixo deles,
  menor, **"+ Procedimento fora do catálogo"** (item em branco). No celular os dois grandes
  ficam um sobre o outro. (2026-11-01)
- O item nasce com categoria, título, valor (`promotionalPrice` quando houver, senão
  `price`), as sessões do cadastro e os detalhes pré-preenchidos. Título, valor e sessões
  seguem editáveis no item; **os detalhes não** — ver seção 3.
- **Profissional por procedimento**: cada item tem a sua, porque nem sempre é a mesma
  pessoa que realiza tudo. Vem da atribuição do próprio procedimento no catálogo
  (`assignedDoctorIds`); sem atribuição, o item nasce sem profissional e quem emite
  escolhe na hora, item a item — não existe mais um padrão herdado do orçamento.
- Valor: editável.
- Checkbox **desconto** → digita-se o **novo valor**; o sistema calcula o percentual,
  que é o que aparece no PDF ("desconto de 11%").
- Checkbox **mais de 1 sessão** → campo de quantidade. Já vem marcado e preenchido quando o
  procedimento tem `sessoesInclusas` (laser de 10 sessões nasce com 10); continua editável, e
  o item de fora do catálogo nasce desmarcado.
- **Sem nota de preço.** A linha abaixo do valor mostra apenas o desconto e, quando
  houver, a quantidade de sessões.

**Custos escondidos por padrão — o olho** (2026-11-01)
- O orçamento costuma ser preenchido junto com a cliente. Por isso, no item "calcular por consumo
  de produto", o **custo por unidade**, o **valor de compra**, o **repassado à cliente** e a
  **margem** ficam escondidos por padrão; aparecem só a quantidade, o valor por unidade para a
  cliente e o **valor da linha** (quantidade × valor para a cliente — a soma delas é o valor do
  item).
- O **valor da linha é editável** (2026-12-20): ver "Calculadora da linha", logo abaixo.
- Um olho pequeno e discreto no canto do título "Procedimentos e produtos" mostra tudo de novo.
  É o mesmo interruptor do "Ver custo e margem" do custo de material, lá embaixo: ligar um liga o
  outro. Volta a ficar desligado a cada abertura do formulário (`mostrarCustos` em
  `useOrcamentoEmEdicao`).

**Calculadora da linha e campos com vírgula** (2026-12-20)
- O preço não fica mais preso à unidade do estoque. Na linha de consumo (e no custo de material e
  no detalhe de materiais do Financeiro, que usam o mesmo `EditorDeMateriais`), as caixas de total
  — **"Valor da linha"** / **"Total para a cliente"** e **"Total custo do produto"** — viram campos,
  com um lápis. A regra é a mesma em todo lugar:
  - mudou a quantidade: o preço por unidade fica e o total é refeito;
  - mudou o preço por unidade: o total é refeito;
  - digitou o total: preço por unidade = total ÷ quantidade (`unitarioPeloTotal`).
- Exemplo: 60 ml de ácido hialurônico por R$ 3.250 → digitar "3.250,00" no total dá R$ 54,1667
  por ml, e o item soma exatamente R$ 3.250,00. A divisão é gravada **sem arredondar**; quem
  arredonda é a linha (`valorClienteDaLinha`, em centavos), então quantidade × preço volta ao total
  digitado — por ml ou por frasco de 10 ml, tanto faz.
- Sem quantidade, o total fica desabilitado, com a dica "informe a quantidade".
- O item de produto ganha o terceiro campo, **"Total da linha"**, com a mesma regra
  (`ajustarItemDoProduto(item, { total })`).
- **Todos os campos de valor desta rotina aceitam vírgula** (`CampoDecimal`, texto com teclado
  numérico): quantidade, preços por unidade, totais, valor de tabela, novo valor com desconto,
  desconto em %, entrada, e o custo/repasse/caixa do cadastro do estoque. A leitura é a brasileira
  (`lerNumeroBR`): "3.250,00" → 3250; "54,17"; "0,0035"; sem vírgula, o ponto é casa decimal
  ("1.5" → 1,5), exceto em campo de dinheiro, onde "3.250" é milhar. O campo guarda o que se
  digita (não some o "2," no meio) e, ao sair, reescreve com vírgula.

**Produtos do estoque** (2026-10-16)
- Ao lado de "+ Adicionar procedimento", **"+ Adicionar produto"** (`ProdutoSearchAdd`) busca
  nos produtos ativos do Estoque. O item nasce com `produtoId`, `categoria: 'Produto'`, o nome do
  produto, **quantidade 1** e o **valor repassado à cliente** como valor unitário.
- No item de produto: nome editável, **Quantidade (unidade)** e **Valor por unidade**; o total da
  linha (`valorTabela`) = quantidade × valor unitário, refeito a cada mudança. Produto cadastrado em
  caixa mostra embaixo da quantidade quantas unidades vêm nela — "(5 por embalagem)", lido do
  estoque (`rotuloDaEmbalagem`); o mesmo vale na linha de produto do recibo. O desconto do item
  vale sobre esse total. Sem profissional, sem sessões e sem "calcular por consumo".
- O valor unitário é gravado (`valorUnitario`) porque o estoque tem preço de quatro casas: derivado
  do total arredondado, R$ 0,0035 o ml viraria zero ao mudar a quantidade. **O custo do produto
  nunca entra no item** — o orçamento é público pelo link.
- No PDF e na página pública, a nota do item mostra a quantidade ("2 frascos", "50 U").
- No custo de material (interno), o material do item de produto é o próprio produto na
  quantidade vendida, e a margem já conta o que a clínica pagou por ele.
- Produto não conta como procedimento na sugestão do desconto de plano combinado.

**Navegação entre etapas**
- O rodapé leva à etapa seguinte; só o botão **"Salvar orçamento"**, na etapa 4, grava. Os dois
  botões têm `key` próprio e nenhum é `type="submit"`: com o mesmo elemento nos dois ramos, o clique
  em "Revisar" terminava num botão que já era o de salvar, e o orçamento era gravado sem revisão.

**Totais**
- Subtotal = soma dos valores finais.
- Checkbox **desconto plano combinado** → percentual digitado, com sugestão de
  2% × nº de procedimentos limitada ao teto configurável. Abatimento visível em
  tempo real.

**Pagamento — uma ou mais formas aceitas**
- Lista repetível de formas de pagamento, no mesmo padrão dos procedimentos: cada
  linha tem forma (Pix/Cartão/Dinheiro), desconto opcional e — se for cartão —
  parcelas e o limite de parcelas sem juros. Botão **"+ Adicionar forma de
  pagamento"**; sempre ao menos uma.
- **A primeira da lista é a principal**: o valor dela é o que aparece no bloco preto
  do total. As demais entram como alternativas logo abaixo — o mesmo padrão do
  design original ("se preferir Pix à vista"), agora generalizado para N formas em
  vez de só duas fixas.
- **Cartão parcelado com limite de parcelas sem juros**: cada forma "cartão" tem um
  campo "sem juros até quantas parcelas" (padrão: até 12×, ou seja todas). Quando o
  número de parcelas escolhido passa desse limite, o formulário, o PDF e a página
  pública mostram o aviso "sem juros até Nx" — o valor da parcela continua nominal
  (`valor ÷ parcelas`), porque sem a taxa da operadora não há como calcular o valor
  real com juros; é só um aviso de que a partir dali pode entrar juros da maquininha.
- **Cartão com entrada** (2026-12-20): na forma cartão, a pílula **"Com entrada"** abre o valor da
  entrada (R$) e a forma dela — **"Entrada no Pix"** ou **"Em dinheiro"**. O restante vai para o
  cartão, nas parcelas escolhidas. É **só para constar no documento**: não mexe em status nem em
  recebimentos (quem acompanha pagamento a pagamento é o parcelado sem cartão). Grava
  `entrada` e `formaDaEntrada` na opção; entrada zerada ou desligada some ao salvar. A entrada
  que cobre o valor todo mostra aviso. No formulário, no PDF e no link a linha fica
  "Cartão de crédito, 5×" com a nota "entrada de R$ 1.000,00 no Pix, o restante no cartão" e o
  valor "R$ 1.000,00 + 5 × R$ 450,00", num texto só (`descricaoDaFormaDePagamento`, mesmo motivo
  de `valorDoParcelado`). O recibo de um orçamento assim já abre em "Entrada + restante".
- Textarea de negociação (entrada, datas combinadas) e campo de observações — ambos
  saem como notas abaixo das formas de pagamento no PDF, aplicando-se ao orçamento
  inteiro, não a uma forma específica.

**Parcelado sem cartão — a negociação direta** (2026-11-21)
- Em "Negociação e observações", a pílula **"Pagamento parcelado sem cartão"** liga a negociação
  direta com a clínica: **entrada** (opcional, em reais) e **quantas vezes** o resto se divide
  (1 a 24). A parcela é sempre (total − entrada) ÷ parcelas, calculada — nunca gravada. O campo
  "Negociação" continua sendo a descrição livre (datas combinadas, Pix todo dia 20…).
- Grava `pagamento.parcelamento = { entrada?, parcelas }`. O valor negociado é o total do
  orçamento (a forma principal). No PDF e no link, uma linha "Parcelado sem cartão ·
  R$ 5.000,00 + 5 × R$ 1.040,00" abaixo das formas.
- **Cada pagamento que chega é uma nota de recibo** do orçamento (data, valor, forma e o
  comprovante). O botão do cartão vira **"Registrar a entrada"** / **"Registrar pagamento"**, e o
  formulário do recibo já vem com o valor do próximo pagamento (a entrada, depois a parcela; o
  último é sempre o que falta, para o arredondamento não deixar centavo pendente). Os itens saem
  sem valor no recibo, porque cada recibo é só uma parte do total. Valor acima do que falta não
  salva. O recibo grava qual pagamento é (`parcelaDoOrcamento`: "Entrada (1 de 6)",
  "Pagamento 3 de 6") e o saldo depois dele, que saem na grade do PDF.
- O orçamento guarda o espelho dos pagamentos em `recebimentos` (data e valor, sem CPF), refeito
  por `sincronizarRecebimentosDoOrcamento` a cada recibo emitido, corrigido ou excluído — os
  recibos são a verdade. A soma decide o status sozinha:
  - entrou alguma coisa e falta: **enviado**, exibido como **"Em negociação"** (rótulo, não status
    gravado). Rascunho que recebe a entrada sai do rascunho e trava a edição. Não vence pela
    validade, não se substitui e não oferece "Recusou";
  - a soma alcançou o total: **pago**, com `pagoEm` no dia do último pagamento;
  - o único recibo foi excluído: volta para onde estava.
- O cartão mostra a barra do que já entrou e quanto falta; a folha de pagamento lista os recibos e
  o "Registrar pagamento · Parcela 2 de 5 · R$ 1.040,00". A página da cliente mostra a barra e
  "Recebido R$ X de R$ Y · falta R$ Z".
- **Faturamento:** o parcelado entra **pagamento a pagamento**, cada um no dia do recibo — a
  entrada de novembro é dinheiro de novembro, mesmo que a última parcela só chegue em abril. O
  ticket médio e o ranking de procedimentos contam o orçamento quando ele é quitado.

## 5. Regras de cálculo (`src/utils/quoteCalc.ts`)

```
valorFinalItem        = temDesconto ? valorComDesconto : valorTabela
percentualDesconto    = (valorTabela - valorFinalItem) / valorTabela * 100   // exibição
subtotal              = Σ valorFinalItem
descontoCombinadoValor= temDescontoCombinado ? subtotal * pct / 100 : 0
totalBruto            = subtotal - descontoCombinadoValor
```

**Pagamento — uma linha por forma aceita** (generaliza a regra híbrida original,
que valia só para "cartão principal + Pix alternativo"):

```
para cada opção de pagamento:
  descontoValor = temDesconto ? totalBruto * pct / 100 : 0
  valorFinal    = totalBruto - descontoValor
  entrada       = forma === 'cartao' && entrada > 0 ? min(entrada, valorFinal) : 0
  restante      = valorFinal - entrada        // o desconto da forma vale antes da entrada
  parcelas      = forma === 'cartao' ? parcelas escolhidas : 1
  parcela       = parcelas > 1 ? restante / parcelas : null
  parcelasComJurosAPartir =
    forma === 'cartao' && parcelas > parcelasSemJuros ? parcelasSemJuros + 1 : null

total = opcoesPagamento[0].valorFinal   // a primeira da lista é a principal
```

A primeira opção dá o número do bloco preto; as demais aparecem como linhas
alternativas logo abaixo, cada uma com seu próprio valor e (se cartão) o aviso de
"sem juros até Nx" quando as parcelas escolhidas passam do limite. Arredondar para
2 casas na exibição.

## 6. PDF

Layout da página 1 do design aprovado — **sem** os retângulos bege, que eram apenas
os destaques dos comentários.

Estrutura: cabeçalho (quadrado "LV" + nome da clínica + tagline/cidade | nº do
orçamento, emissão e validade) → hairline → "Preparado para" (nome, contato e, se
houver, data da avaliação), em largura inteira → mensagem de abertura → lista de
itens (categoria bronze em caixa alta, título em Cormorant, "com {profissional}" em
9,5px logo abaixo, valor de tabela riscado quando há desconto, sub-linha com
"desconto de X% · N sessões", grade de detalhes `auto-fit`
`minmax(148px, 1fr)`) → rodapé de valores em duas colunas (pagamento à esquerda,
bloco preto de subtotal/desconto combinado/total à direita) → aviso legal +
contatos da clínica.

**Multi-página:**
- Página 1: cabeçalho completo → preparado para → mensagem → itens que couberem.
- Páginas seguintes: **cabeçalho reduzido** (nº do orçamento + nome da cliente) →
  itens restantes.
- **Um item nunca é dividido** entre páginas: não coube inteiro, desce inteiro.
- **Pagamento + totais + rodapé legal andam juntos**, sempre na última página; se não
  couberem com o último item, geram página nova.
- Numeração "1/3" no canto inferior de todas as páginas.
- A distribuição é feita por **medição real de altura no DOM** (render escondido,
  mede, monta as páginas) — nunca por estimativa.

**Comprovante de pagamento:** orçamento pago com comprovante anexado ganha, no fim
(depois do manequim do laser, se houver), uma página por folha do comprovante:
cabeçalho reduzido → "Comprovante de pagamento" com "Pago em DD/MM/AAAA" → a folha,
inteira e sem distorção, no espaço que sobra. Foto é uma folha; PDF é uma folha por
página, até 6. Entra na numeração "N/total" e vale para a prévia do painel e para o
PDF que a cliente baixa pelo link.

**Notas de recibo:** na prévia do painel, o orçamento pago traz no fim as notas de
recibo dele, cada uma com as folhas do seu comprovante, na mesma numeração "N/total"
— é o "orçamento completo com o recibo". A página pública não as inclui (a coleção
`receipts` é só da equipe). Ver `docs/recibos-spec.md`.
- Fica fora do `paginar()`, como o manequim: a paginação medida continua só do orçamento.
- O arquivo é baixado e convertido em imagem (data URL) **antes** da exportação, em
  `usePaginasDoComprovante`. O PDF é desenhado pelo pdf.js (build `legacy`,
  carregado só quando há comprovante em PDF). "Baixar PDF" espera o comprovante carregar.
- Se o comprovante não carregar (arquivo apagado, HEIC fora do Safari, rede), a
  prévia mostra uma faixa com o motivo e o link do arquivo, e o PDF sai sem ele —
  nunca com um retângulo cinza no lugar.

**Detalhes finos:**
- A contagem de sessões só aparece **quando for mais de 1**.
- O rótulo "A partir de" (`isStartingPrice`) do catálogo é **ignorado** no orçamento —
  aqui o valor é firme.

**Exportação:** caminho já existente — `exportElementAsPDF` de
`src/utils/exportHelpers.ts`, branch de múltiplas páginas via divs `data-pdf-page`
com largura fixa de 794px (A4 @ 96dpi), fundo `#F9F8F6`.

O botão não baixa direto: abre uma **prévia** em tamanho real (`QuotePreviewModal`)
com "Baixar PDF" dentro, para quem emite conferir antes de enviar. Na hora de
exportar, a escala da prévia volta a 1 — html2canvas mede o elemento como ele está
e capturaria distorcido um `transform: scale`. O arquivo sai como
`Nome da cliente-2026-0148.pdf`.

## 7. Página online

- URL: `?orcamento=<id>` no mesmo domínio, detectada em `App.tsx` **antes** de
  qualquer autenticação — mesmo padrão de `?anamnese=` / `?ficha=`.
- **Responsiva, mobile-first**, com o mesmo conteúdo do PDF (não é o A4 encolhido).
- Botão **"Falar com a clínica"**: abre o WhatsApp da clínica com o número do
  orçamento e o link colados na mensagem, para a secretária ou profissional
  identificar de imediato. **Não escreve nada no banco** — nenhuma escrita não
  autenticada é aberta.
- Botão de **baixar PDF** (a profissional imprime na clínica ou anexa manualmente no
  WhatsApp quando quiser).
- Validade vencida → tarja no topo ("Validade expirada em DD/MM/AAAA — fale com a
  clínica para revalidar"), com os valores ainda visíveis.
- Substituído → aviso com link para o orçamento novo.
- Pago → tarja verde "Pagamento confirmado em DD/MM/AAAA" e, havendo comprovante,
  o botão **"Ver comprovante"**. Recusado não muda nada na página.
- **O link não pode pedir senha.** A base do link vem de `utils/publicLinks.ts`:
  o endereço configurado em Configurações → "Endereço público do sistema" se ele
  abrir sem login e não for um endereço antigo do site, senão `ENDERECO_DO_SITE`
  (hoje `https://venusjk.ai.studio`). Os endereços do AI Studio
  `ais-dev-…` / `ais-pre-…` e `aistudio.google.com` pedem login do Google e nunca
  são usados. Quando o perfil guarda um endereço que não serve, o App o troca
  sozinho pelo `ENDERECO_DO_SITE`.

## 8. Configurações (`ClinicSettingsModal`)

Quatro parâmetros, com os valores do design como padrão:

1. Percentual por procedimento do desconto combinado (2%) e seu teto (10%).
2. Prazo padrão de validade (30 dias).
3. Texto do aviso legal do rodapé.
4. Template da mensagem de abertura.

## 9. Arquivos do módulo

| arquivo | papel |
| --- | --- |
| `src/utils/quoteCalc.ts` | regras de cálculo, status derivado, defaults |
| `src/utils/quoteFactory.ts` | montagem de itens, detalhes e retrato da clínica |
| `src/components/quotes/QuoteFormModal.tsx` | formulário gerador |
| `src/components/quotes/QuoteItemEditor.tsx` | edição de um procedimento do orçamento |
| `src/components/quotes/QuotePaymentOptionEditor.tsx` | edição de uma forma de pagamento (cartão com entrada) |
| `src/components/common/CampoDecimal.tsx` | campo de número que aceita vírgula e guarda o texto digitado |
| `src/utils/numeroDigitado.ts` | `lerNumeroBR` / `mostrarNumeroBR` — leitura e escrita de número no jeito brasileiro |
| `src/components/ConfirmDialog.tsx` | confirmação de ações destrutivas (não é `window.confirm` — ver seção 2) |
| `src/components/quotes/PatientSearchSelect.tsx` | busca de paciente |
| `src/components/quotes/ProcedureSearchAdd.tsx` | busca no catálogo para adicionar |
| `src/components/quotes/QuotePrintable.tsx` | páginas A4 + paginação medida |
| `src/components/quotes/QuotePreviewModal.tsx` | prévia e download do PDF |
| `src/components/quotes/usePaginasDoComprovante.ts` | comprovante (foto ou PDF) convertido nas folhas do fim do PDF |
| `src/components/quotes/QuoteShareModal.tsx` | link, WhatsApp e marcação de enviado |
| `src/components/quotes/QuoteDesfecho.tsx` | status na lista, "Pagou/Recusou", folha de pagamento e o atalho da nota de recibo |
| `src/components/quotes/CampoDeComprovante.tsx` | escolher e mostrar o comprovante (folha de pagamento e recibo) |
| `src/services/comprovantes.ts` | envio do comprovante ao Storage (`orcamentos/<id>/comprovantes/` e `recibos/<id>/comprovantes/`) |
| `src/utils/publicLinks.ts` | base dos links públicos — nunca um endereço que pede login |
| `src/components/quotes/QuotesPanel.tsx` | listagem, filtros e ações |
| `src/components/quotes/PublicQuoteEntry.tsx` | página da cliente (`?orcamento=`) |

## 10. Fora de escopo

- Hospedagem do PDF do orçamento no Storage (o PDF continua gerado na hora).
- Botão de aceite ou de pagamento pela cliente na página online — o desfecho é
  sempre marcado pela profissional.
- **Cálculo real de juros no cartão**: o sistema sabe até qual parcela é sem juros e
  avisa quando a escolha passa desse limite, mas o valor da parcela continua nominal
  (`valor ÷ parcelas`) — calcular o valor real com juros exigiria a taxa da operadora,
  que o app não tem.

Implementado além do previsto originalmente: status **cancelado** (era "fora de
escopo" na versão inicial desta spec — ver seção 2), e **múltiplas formas de
pagamento por orçamento** (a versão inicial previa uma só).

## 11. Pendência anterior a este módulo

`firestore.rules` hoje mantém `patients` e `anamnesis_records` com
`allow read, write: if true`, e os IDs são gerados como `rec-${Date.now()}` /
`pat-${Date.now()}` — previsíveis. Combinado, isso permite enumerar e ler (ou
sobrescrever) dados pessoais de pacientes. Registrado como tarefa separada; **não
faz parte desta implementação**, mas o módulo de orçamentos já nasce fechado
(UUID + escrita autenticada) para não ampliar o problema.
