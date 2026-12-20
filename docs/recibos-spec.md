# Notas de recibo de pagamento

Status: **implementado** — 2026-10-15. Produtos do estoque e desconto — 2026-10-16. Várias formas
de pagamento e vários comprovantes — 2026-12-20.

A nota de recibo é o documento que a clínica manda à cliente dizendo "recebemos de você tanto, em
tal data, por tal forma, referente a isto". Sai em PDF, com a identidade do orçamento (monograma,
Cormorant, bronze, bloco preto do valor), para enviar pelo WhatsApp.

---

## 1. Onde nasce

| De onde | Como |
| --- | --- |
| **Orçamento pago** (tela de Orçamentos) | O botão principal do cartão, que antes era "Anexar comprovante", agora é **"Criar nota de recibo"**. Com recibo emitido vira "Ver recibo"; outro recibo do mesmo orçamento sai pelo "…" → "Nova nota de recibo". |
| **Marcar pago** | A folha de pagamento pede só a data. "Confirmar e criar nota de recibo" grava o pago e já abre o formulário do recibo com essa data; "Só confirmar o pagamento" não emite nada. |
| **Pagamento sem orçamento** | Link azul **"Novo recibo"** embaixo de "Novo orçamento". O formulário começa pela cliente (nome e CPF). |
| **Página da paciente** | Aba **"Pagamentos"** (botão "Novo recibo", já com ela escolhida) e o menu "Novo" → "Recibo". |
| **Linha do orçamento** (aba Orçamentos da paciente, linha do tempo) | O chip "Anexar comprovante" virou **"Criar nota de recibo"**; com recibo, "Recibo 2026-0007". |

## 2. Formulário (`ReciboFormPanel`, painel lateral)

- **Cliente**: busca no cadastro ou nome avulso (`PatientSearchSelect`) e **CPF**. Escolhida do
  cadastro, o CPF vem junto; digitado aqui para quem tinha cadastro sem CPF, ele é copiado para o
  cadastro.
- **Pagamento**: data (não aceita futuro) e, logo abaixo, **"Como ela pagou?"** (2026-12-20), com
  três modos. As formas são **Pix, cartão de débito, cartão de crédito, dinheiro**; no crédito,
  **à vista ou parcelado** (2 a 12×, com o valor da parcela).
  - **Uma forma**: valor e forma, como sempre foi.
  - **Entrada + restante**: o total recebido, a entrada (valor e forma) e o restante (forma,
    padrão crédito, e parcelas). O valor do restante é total − entrada, calculado e mostrado. A
    entrada precisa ser maior que zero e menor que o total.
  - **Várias formas**: um cartão por forma (forma, valor e, no crédito, parcelas), até 4, com
    "+ Adicionar forma", remover e "Usar o que falta: R$ X". O total recebido é a soma, só para
    leitura; vindo de orçamento, um aviso diz quanto falta ou quanto passou.
  - Trocar de modo leva junto o que já foi digitado. Ao corrigir um recibo, o modo sai das partes
    gravadas.
- Vindo de orçamento: cliente, itens **com o valor de cada um**, data do pagamento, a forma
  principal com o valor dela e o **desconto** já preenchidos. Se o orçamento aceitava mais de uma
  forma, pílulas **"Pelas formas do orçamento"** trocam forma, valor e desconto de uma vez (ex.: Pix
  com 10% de desconto). A forma "cartão com entrada" do orçamento abre o recibo direto em
  "Entrada + restante", com a entrada e as parcelas preenchidas.
- **Procedimentos e produtos**: lista numerada, como a do orçamento — "+ Adicionar procedimento"
  (busca no catálogo, entra **com o preço do catálogo**, o promocional quando há), "+ Adicionar
  produto" (busca no Estoque, entra com **1 unidade × o valor repassado à cliente**) e "+ Item fora
  do catálogo". Cada linha tem **nome editável**, **sessões** (no produto, **quantidade** — mudá-la
  refaz o valor pelo preço de uma unidade) e **valor opcional**. O nome livre existe para os
  protocolos de cada cliente dentro do mesmo procedimento ("Harmonização Glútea — Fases 1 e 2",
  "Harmonização Glútea — Fase 3"). Até 8 linhas.
- **Do orçamento**: cada item vem com o valor que saiu nele (`itemValorFinal`, já com o desconto do
  próprio item), e o **desconto do recibo = plano combinado + desconto da forma escolhida**. Assim
  a soma dos itens menos o desconto dá exatamente o valor da forma (`pagamentosSugeridos`).
- **Desconto (R$)**, opcional e digitado à mão. Com todos os itens com valor, o formulário mostra
  Subtotal / Desconto / Total; se o total não bate com o recebido, avisa (não impede — pode ser a
  entrada) e oferece "Usar R$ X como valor recebido". Desconto maior que o subtotal não salva.
- Substituiu os antigos "Referente a" e "Observações". Recibo antigo abre com o "Referente a"
  como a linha 1, e a observação dele continua no PDF.
- **Comprovantes** (opcionais, 2026-12-20): uma **lista livre** — o Pix da entrada, o papel da
  maquininha —, sem ligar cada arquivo a uma forma. Foto ou PDF, até 10 MB cada, até 6 por recibo;
  dá para escolher vários de uma vez. Cada anexado tem "Remover"; cada novo, um X. Vão para
  `recibos/<id>/comprovantes/` no Storage e sobem **antes** do recibo ser gravado: se um falhar, os
  que já subiram são apagados, nada é emitido e o número não é gasto. Ao corrigir, os removidos
  são apagados do Storage.
- Emitido, abre a **prévia** — o próximo passo é mandar para a cliente.

**Orçamento parcelado sem cartão** (2026-11-21): cada pagamento é um recibo do orçamento. O
formulário vem com o valor do próximo pagamento e mostra quanto já entrou e quanto falta; não
oferece as pílulas das formas (cada uma preencheria o total) e não aceita valor acima do que
falta. Os itens vêm sem valor. Emitir, corrigir ou excluir o recibo refaz os `recebimentos` do
orçamento e o status dele — pago sozinho quando a soma chega ao total. Ver
`docs/orcamentos-spec.md`, "Parcelado sem cartão".

## 3. Dados

- Coleção `receipts`, **só a equipe lê e escreve** (leva CPF; a cliente recebe o PDF, não um link).
- ID `crypto.randomUUID()` gerado no cliente, para o comprovante subir para a pasta certa antes.
- Numeração `AAAA-####` própria em `counters/receipts_<ano>`, na mesma transação da gravação.
- `clinica`: retrato da clínica (nome, tagline, cidade, endereço, contatos e **CNPJ**, novo campo
  em Configurações → Contato). Refeito ao editar o recibo.
- `valor` é sempre o total recebido. `forma` e `parcelas` espelham a primeira parte.
- `pagamentos[]` (2026-12-20), só quando a cliente pagou em **mais de uma forma**: `id`, `forma`,
  `valor`, `parcelas` (crédito) e `entrada: true` na parte da entrada. A soma é o `valor`. Ler por
  `partesDoPagamento()` — o recibo de uma forma só (e os antigos) vira uma parte. As listas mostram
  `rotuloCurtoDoPagamento`: "Pix + Crédito 5×".
- `comprovantes[]` (2026-12-20): a lista livre. O `comprovante` único dos recibos antigos continua
  sendo lido (`comprovantesDoRecibo()`); salvo de novo, o recibo passa para a lista.
- `itens[]`: `titulo`, `valor` (total da linha), e `sessoes` no procedimento ou `produtoId`,
  `unidade` e `quantidade` no produto. `desconto` em reais, ausente quando não há.
- `parcelaDoOrcamento` (só no recibo de orçamento parcelado sem cartão): `ordem`, `de`, `entrada`
  e `saldo` depois deste pagamento — retrato da emissão. No PDF, a condição vira "Entrada (1 de 6)"
  ou "Pagamento 3 de 6", e entra a célula "Saldo do orçamento" (ou "Quitado").
- Vínculo com orçamento por `quoteId` + `quoteNumero`. Um orçamento pode ter vários recibos
  (entrada e restante). O recibo de um orçamento da paciente aparece na página dela mesmo que quem
  pagou tenha sido outra pessoa.
- Editar mantém número e emissão. Excluir apaga o documento e todos os comprovantes; o número não
  volta.
- **Desfazer o pagamento** de um orçamento exclui também os recibos dele (a confirmação diz quais).

## 4. PDF

- `PaginasDoRecibo` (`components/recibos/ReciboPrintable.tsx`), no desenho aprovado em
  2026-10-15 (modelo "Recibo La Vie Clinique com tabela"): faixa preta no alto → cabeçalho
  (monograma; o nome da clínica partido no travessão — "La Vie Clinique" grande, "Clínica de
  Estética Facial e Corporal" em caixa alta —; tagline • cidade; "Recibo Nº", emissão) →
  "Recebido de" + nome + CPF ao lado do bloco preto arredondado do valor, com o extenso →
  "Declaramos o recebimento de …, CPF …, da importância de R$ … (por extenso), referente a:" →
  **tabela** (Item / procedimento · Qtd. · Valor, linhas alternadas, "—" sem valor; no produto a
  Qtd. é a quantidade com a unidade, "2 frascos"; com desconto, **Subtotal** — só se todos os itens
  têm valor — e **Desconto**; por fim o **Total recebido**) → "O presente recibo comprova o pagamento descrito acima, dando plena quitação do
  valor recebido." → grade de data, forma, condição, orçamento e comprovante → selo "PAGO" com o
  local e a data por extenso e o nome da clínica (e CNPJ) → monograma apagado → rodapé.
  Margens laterais de 20 mm (o orçamento usa 14). Cada comprovante entra como páginas seguintes,
  uma por folha (PDF até 6), com o cabeçalho "Pago em DD/MM/AAAA · R$ … · comprovante 1 de 2 ·
  folha 1 de 2". A célula da grade diz "Anexos nas páginas 2 a 4".
- **Pago em mais de uma forma** (2026-12-20): as células Forma e Condição dão lugar ao bloco
  **"Como foi pago"**, em largura inteira, uma linha por forma com o valor dela — "Entrada · Pix
  … R$ 1.000,00", "Restante · Cartão de crédito, 5× de R$ 450,00 … R$ 2.250,00"
  (`linhasDoPagamento`). A condição do parcelado sem cartão continua na grade.
- **A folha se mede**: se o conteúdo passa da altura do A4 (muitos itens com nome longo), ela
  aperta a tabela e os espaços (nível 1) e, se precisar, o nome, o valor e a frase (nível 2).
  Sem isso a assinatura e o rodapé sairiam cortados do PDF.
- Métrica e paleta em `components/documentos/estiloA4.ts`, compartilhadas com o orçamento.
- **Orçamento completo com recibo**: a prévia do orçamento pago (`QuotePreviewModal`) traz, depois
  das páginas dele, as notas de recibo e os comprovantes delas, com a numeração "N/total" contínua.
  Só no painel — a página pública do orçamento não lê `receipts`.
- Sem `tabular-nums` nem `font-feature-settings` e com hífen inseparável nos números em sans: o
  html2canvas abria vãos ("789- 01") que a tela não mostrava. Pelo mesmo motivo os números em
  Cormorant ficam com os algarismos de texto da fonte — o html2canvas ignora o `lnum`.

## 5. Envio (`ReciboPreviewModal`)

- **"Enviar à cliente"**: no celular abre o compartilhamento do aparelho com o PDF anexado (escolhe
  o WhatsApp e a conversa). Se o navegador recusar por ter passado tempo demais desde o toque
  (gerar o PDF leva segundos), aparece "Enviar agora", com o arquivo já pronto.
- Onde não há compartilhamento de arquivo (computador): o PDF é baixado e aparece o botão da
  conversa da cliente no WhatsApp, com a mensagem pronta, para anexar o arquivo.
- **"Baixar PDF"**: `Nome da cliente - Recibo 2026-0007.pdf`.

## 6. Regras a publicar

`firestore.rules` (coleção `receipts`) e `storage.rules` (`recibos/`) mudaram. Sem publicar, a
aba Recibos mostra o aviso de permissão e o envio do comprovante falha com a mensagem do caminho:

```
firebase deploy --only firestore:rules,storage
```

ou, com a conta de serviço configurada (ver `docs/publicar-regras.md`), `npm run publicar-regras`.

## 7. Fora de escopo

- O **faturamento** (Financeiro, tela Hoje) continua somando os orçamentos pagos pelo total deles.
  Recibo avulso não entra no faturamento, e um recibo com valor diferente do total do orçamento não
  corrige o número do mês.
- Página pública do recibo por link: o recibo vai à cliente em PDF.
- O comprovante anexado direto ao orçamento (o fluxo antigo) continua visível, trocável e no PDF do
  orçamento; comprovante novo só entra pela nota de recibo.
- As regras do Firestore e do Storage **não mudaram** com as várias formas e os vários comprovantes
  (mesma coleção, mesma pasta).
