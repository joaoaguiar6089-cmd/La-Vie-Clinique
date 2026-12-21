# Link do agendamento

A equipe gera, a partir de um agendamento, um link secreto que a cliente abre no celular, sem login.
A página mostra o card do procedimento (foto, nome, data, hora, profissional, local, orientações) e
deixa a cliente **confirmar presença**, **avisar que não vai** ou **pedir outro horário**.

```
Agenda → WhatsApp / "Confirmar pelo WhatsApp" / "Copiar link de confirmação"   (linkDeConfirmacao.ts)
        → https://<site>/?agendamento=<token>                                   (PublicAppointmentEntry + AppointmentCard)
```

## A confirmação vai sempre pelo link (2026-11-03)

Nenhum botão pede para a cliente "responder confirmando" a mensagem. Todo WhatsApp de
confirmação manda a **mensagem do link** (`mensagemDoLink`), com o endereço da página do horário:

| Onde | O que faz |
|---|---|
| Faixa "agendamentos de amanhã ainda sem confirmação" → **WhatsApp** | Gera o link e abre a conversa com a mensagem do link. |
| Detalhe do agendamento → **Confirmar pelo WhatsApp** | O mesmo (era o "Enviar no WhatsApp" do antigo "Compartilhar link com a cliente"). |
| Detalhe do agendamento → **Copiar link de confirmação** | Gera o link e copia só o endereço. Sem permissão de cópia, o link aparece num campo para copiar à mão. |
| Cartão do celular (visão de dia) → ícone do WhatsApp | O mesmo do detalhe. |
| Formulário → **Enviar link de confirmação no WhatsApp** (ao agendar) | Salva o agendamento e abre a conversa com o link. Se o link falhar, o agendamento continua salvo e o aviso aparece na tela de trás. |

Todos passam por `components/agenda/linkDeConfirmacao.ts`. A aba do WhatsApp abre **no toque**
(`abrirAbaDoWhatsApp`) e recebe o endereço quando o link é gravado — o celular bloqueia janela
aberta depois de um `await`. Pela mesma razão a cópia começa no toque, com `ClipboardItem` de
promessa. Um toque seguido de outro reaproveita o token recém-criado, para a cliente não receber
um link que já não vale.

"Marcar como confirmado" continua existindo para quando a cliente responde por outro caminho.
O antigo modelo de mensagem das Configurações (`agendaConfirmacaoTemplate`, "pode confirmar pra
gente?") e o "enviar também as orientações" saíram: as orientações de preparo já aparecem na
página do link.

## O texto da mensagem (2026-12-21)

O texto se edita em **Ajustes → Mensagens** (`SecaoMensagens`), com uma prévia montada pela mesma
função do envio. Vale para todos os botões da tabela acima e para o conector do Claude.

| Campo do perfil | O que é |
|---|---|
| `mensagemDeConfirmacao` | O modelo, com `{nome}`, `{procedimento}`, `{data}`, `{hora}`, `{clinica}`, `{link}` e `{maps}`. Vazio = o texto padrão. |
| `googleMapsUrl` | O link colado em **Ajustes → Contato e endereço**. Vai na mensagem ("LINK DO GOOGLE MAPS: …") e no endereço da página do agendamento, no lugar da busca pelo endereço. |

- Texto sem `{link}`: o link vai no fim. Sem ele a cliente não teria como responder.
- Sem o link do mapa: a linha do `{maps}` não vai.
- O campo antigo `agendaConfirmacaoTemplate` **não** é reaproveitado: quem o tinha preenchido
  voltaria a mandar o modelo sem link.

As regras ficam em `utils/mensagensDoWhatsApp.ts`, as mesmas dos textos da ficha, do orçamento e do
recibo (ver `mensagens-whatsapp.md`).

## Como funciona

A página pública não pode ler `attendances`, `procedures` nem `patients` (as regras exigem login).
Então a equipe grava uma **cópia enxuta** do agendamento em `appointment_links/{token}` — o mesmo
padrão do espelho público do perfil da clínica — e a mantém em dia.

| Peça | Onde | O que faz |
|---|---|---|
| Token | `Attendance.linkToken` | `crypto.randomUUID()`. É o segredo: o id do atendimento (`atd-<timestamp>`) é adivinhável. |
| Cópia pública | `appointment_links/{token}` | Só o que a cliente precisa ver. Sem observações, preço, id ou contato da paciente. |
| Resposta | `resposta`, `respostaPendente`, `respondidoEm` | **Única** escrita permitida a quem não tem login. |
| Aplicação | `aplicarRespostaDoLink` (chamada em `App.tsx`) | O painel, quando aberto, copia a resposta para o atendimento e zera `respostaPendente`. |

O link é criado (ou a cópia renovada) **quando a equipe toca no WhatsApp ou em "Copiar link de
confirmação"**, nunca automaticamente: agendamento que não é enviado não custa cota do banco.

## O que cada resposta faz

| Resposta da cliente | No atendimento | Na agenda |
|---|---|---|
| Confirmar presença | `confirmadoEm` = instante em que ela respondeu | Cartão verde "Confirmado" |
| Não vou poder ir | `avisoAusenciaEm` | Cartão "Cliente não vai". **Só sinaliza** — o status não muda. O botão **Faltou** some (ela avisou); ficam Remarcar e Excluir. |
| Preciso alterar (data + hora + recado) | `pedidoRemarcacao` | Cartão "Pediu alteração" e faixa **Respostas das clientes**: **Aprovar** remarca de verdade (`remarcarAtendimento`, o novo já nasce confirmado) ou **Recusar**. |

As três respostas se excluem — a última vale (`efeitoDaResposta`). Mudar a data ou a hora do
agendamento pela equipe zera as respostas: elas eram sobre o horário antigo.

Aprovar confere a agenda: **sala ocupada impede** (`conflitosDeSala`), **profissional ocupada só avisa**
(`conflitosDe`) e pedido com data que já passou é recusado no diálogo.

## Manter a cópia em dia

Cada gravação de um atendimento que tem `linkToken` atualiza o link (`sincronizarLinkDoAtendimento`):
data, hora, profissional, título e `situacao` (`ativo` / `remarcado` / `encerrado`).

- `remarcado` é estado final: o token passa para o agendamento novo (`remarcarAtendimento`), e o
  registro antigo o perde.
- Excluir o agendamento apaga o link.
- A sincronização **nunca lança**: o link é um espelho e o atendimento já foi gravado. Se falhar,
  a página fica desatualizada — nunca a agenda.

## Segurança (`firestore.rules`)

- `get` é público e vale por id; **`list` é só da equipe**, para ninguém enumerar tokens.
- Sem login só se pode `update`, com o agendamento `ativo`, e só os campos `resposta`,
  `respostaPendente` e `respondidoEm`. O `tipo` tem de estar na lista, data e hora no formato certo,
  recado até 300 caracteres.
- Foto e logo só entram na cópia se forem `http(s)`. Imagem em base64 (fallback de quando o envio
  ao Storage falha) estouraria o limite de 1 MB do documento.

## Depois de publicar o código

1. **Publicar as regras do Firestore** — sem isso a página pública cai no `if false` do fim do
   arquivo e não abre, e o WhatsApp e o "Copiar link" mostram o aviso de regras não publicadas:

   ```
   firebase deploy --only firestore:rules
   ```

2. Publicar o site pelo Google AI Studio (a partir da `main`).
3. O link sai com o endereço do site (`ENDERECO_DO_SITE` em `utils/publicLinks.ts`), ou com o
   **Endereço público do sistema** (Configurações) quando ele abre sem login.

## Fora do escopo

- Envio automático de WhatsApp e notificação push para a equipe: não há backend. A equipe vê as
  respostas ao abrir o painel.
- Horários livres para a cliente escolher: ela digita data e hora, e a equipe valida ao aprovar.

## Verificação

```
npx tsc --noEmit
npx tsx scripts/verificar-agendamento-link.ts
```

O script confere o que vaza (ou não) para a página pública, o efeito de cada resposta, a
validação do pedido de horário e o que a equipe precisa resolver.
