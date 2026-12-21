# Mensagens do WhatsApp

Os textos que a clínica manda às clientes se editam em **Ajustes → Mensagens** (`SecaoMensagens`),
com uma prévia montada pela mesma função do envio. As regras ficam em `utils/mensagensDoWhatsApp.ts`.

| Mensagem | Campo do perfil | Campos do texto | Onde sai |
|---|---|---|---|
| Confirmação do agendamento | `mensagemDeConfirmacao` | `{nome}` `{procedimento}` `{data}` `{hora}` `{clinica}` `{link}` `{maps}` | Botões da agenda e conector do Claude (ver `agendamento-link-spec.md`) |
| Ficha de anamnese | `mensagemDaAnamnese` | `{nome}` `{procedimento}` `{profissional}` `{clinica}` `{link}` | `ShareAnamnesisLinkModal` |
| Orçamento | `mensagemDoOrcamento` | `{nome}` `{numero}` `{clinica}` `{link}` | `QuoteShareModal` |
| Recibo | `mensagemDoRecibo` | `{nome}` `{valor}` `{numero}` `{clinica}` | `ReciboPreviewModal`, junto do PDF |

- Vazio = o texto padrão (`MENSAGENS[tipo].padrao`). O formulário mostra o padrão e grava vazio
  enquanto ninguém o muda.
- Texto sem `{link}`, nas mensagens que têm link: o link vai no fim.
- Na ficha, `{profissional}` é a escolhida na tela de envio.
- Campo de outra mensagem (`{hora}` no recibo) não é preenchido; os Ajustes avisam.

Uma mensagem nova entra em `CamposPorMensagem` e `MENSAGENS`, com o campo dela em `ClinicProfile` e
o exemplo em `mensagemDeExemplo`.

```
npx tsx scripts/verificar-mensagens.ts
npx tsx scripts/verificar-agendamento-link.ts
```
