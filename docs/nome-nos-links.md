# Nome da clínica nos links

Os links que vão para a paciente (ficha de anamnese, orçamento, confirmação do agendamento)
levam o nome da clínica no endereço, para ela reconhecer de quem é o link:

    https://venusjk.ai.studio/la-vie?anamnese=tpl-123

Antes, a clínica ia pelo código: `https://venusjk.ai.studio/?anamnese=tpl-123&c=u9JYfN`. Esses
links continuam abrindo, e os sem `c` continuam sendo da La Vie.

## Como funciona

- **Um nome por clínica**, único na plataforma. Pode ser o da clínica ou o da profissional
  (`dra-karoline`). Letras minúsculas sem acento, números e hífen, de 3 a 40 caracteres. Alguns
  nomes são reservados (os caminhos do site, como `api`, `login`, `privacidade`, e os da
  plataforma); a lista está em `src/utils/enderecoNoLink.ts`.
- **O nome nasce sozinho** na primeira vez que alguém da equipe abre o painel: sai do nome da
  clínica, sem o subtítulo ("La Vie - Clínica de Estética…" → `la-vie`). Se já for de outra
  clínica, ganha "-2", "-3"…
- **A admin troca** em Configurações → Contato e endereço → "Nome da clínica nos links". O resto
  da equipe só vê.
- **O nome anterior continua da clínica**: os links já enviados com ele abrem, e nenhuma outra
  clínica pode pegá-lo. Os nomes só ficam livres quando a clínica é apagada.
- Sem nome ainda (o painel acabou de abrir, ou o servidor não respondeu), os links saem com `c=`,
  como antes.

## Onde mora

| O quê | Onde | Quem grava |
| --- | --- | --- |
| O nome de agora | `clinicas/{c}.endereco` | só o servidor (a equipe lê) |
| A reserva de cada nome | `enderecos_das_clinicas/{nome}` → `{ clinicaId }` | só o servidor; o navegador não lê nem grava (regra geral fechada) |

- `server/enderecoDaClinica.ts`: as rotas `POST /api/endereco-da-clinica/garantir` (qualquer
  pessoa da equipe; cria o nome se não houver) e `/trocar` (só a admin), a reserva em transação,
  e a consulta de nome → clínica, com cache de alguns minutos.
- `server.ts`: num link `/<nome>?…`, consulta a reserva e põe na página
  `<meta name="venus-clinica" content="<id>">`. A página da paciente lê essa meta
  (`definirClinicaDoLink`, em `src/lib/estadoDaClinica.ts`) e segue como num link com `c=`. O
  cartão do WhatsApp também sai com a clínica certa.
- `src/utils/publicLinks.ts` (`montarLinkPublico`): monta o link com o nome, ou com `c=` sem ele.
  O conector do Claude usa a mesma função.

Na prévia do AI Studio (só a parte visual, sem o servidor), os links com nome dizem que o link
não vale: quem descobre a clínica é o servidor. No site publicado, abrem normalmente.

## Verificação

    npx tsx scripts/verificar-endereco-da-clinica.ts

Ponta a ponta, num navegador, com os emuladores:

    VITE_PLATAFORMA=zulia VITE_EMULADORES=1 npm run build
    PLATAFORMA=zulia npx -y firebase-tools@15 emulators:exec --only auth,firestore,storage \
      --config zulia/firebase.json --project demo-zulia "npx tsx scripts/verificar-ponta-a-ponta-nome-nos-links.ts"

Depois, `npm run build` de novo, sem as variáveis.
