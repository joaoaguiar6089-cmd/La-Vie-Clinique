/**
 * Confere, num navegador de verdade, o endereço das telas e o botão voltar do painel:
 *   - cada tela tem o seu endereço, abre direto por ele e sobrevive a recarregar a página;
 *   - o voltar fecha a janela aberta sem trocar de tela, e sem janela vai à tela anterior;
 *   - com algo digitado, o voltar pergunta antes de descartar — quantas vezes for apertado;
 *   - trocar de tela pelo "Mais" do celular não deixa um "voltar" que não faz nada;
 *   - as janelas abrem opacas: nenhuma é desenhada com a tela de trás aparecendo por dentro.
 *
 *   VITE_PLATAFORMA=zulia VITE_EMULADORES=1 npm run build
 *   PLATAFORMA=zulia npx -y firebase-tools@15 emulators:exec --only auth,firestore,storage \
 *     --config zulia/firebase.json --project demo-zulia "npx tsx scripts/verificar-navegacao-do-painel.ts"
 *
 * (Depois, `npm run build` de novo, sem as variáveis, antes de publicar qualquer coisa.)
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { apagarEnderecosDaClinica } from '../server/enderecoDaClinica';
import { MARCA_DA_PLATAFORMA } from '../src/utils/marca';
import { VERSAO_DOS_DOCUMENTOS } from '../src/utils/documentosLegais';
import { criarClinica } from './criar-clinica';
import { abrirZulia } from './zuliaAdmin';

// O Playwright não é dependência do projeto: vem instalado no ambiente (o da nuvem do Claude tem).
const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { chromium } = require('playwright') as { chromium: any };

if (process.env.PLATAFORMA !== 'zulia' || !process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Rode dentro dos emuladores, com PLATAFORMA=zulia (ver o topo do arquivo).');
  process.exit(1);
}
if (!readFileSync('dist/index.html', 'utf8').includes(`<title>${MARCA_DA_PLATAFORMA}</title>`)) {
  console.error('O dist/ não é do modo Zulia: rode VITE_PLATAFORMA=zulia VITE_EMULADORES=1 npm run build.');
  process.exit(1);
}

let falhas = 0;
const ok = (nome: string, condicao: boolean, extra = '') => {
  console.log(`${condicao ? '  ok  ' : ' FALHA'}  ${nome}${extra ? `  — ${extra}` : ''}`);
  if (!condicao) falhas++;
};

const PORTA = 3921;
const SITE = `http://127.0.0.1:${PORTA}`;
const EMAIL = 'dona@navegacao.invalid';
const SENHA = `Nav-${crypto.randomUUID()}`;

async function main() {
  const zulia = abrirZulia({ emulador: true });
  const servidor = spawn('node', ['server.js'], {
    env: { ...process.env, PORT: String(PORTA), PLATAFORMA: 'zulia' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const navegador = await chromium.launch();
  const aceite = { versao: VERSAO_DOS_DOCUMENTOS, em: new Date().toISOString(), uid: 'teste', email: null, ip: null };
  const clinica = await criarClinica(zulia, { nome: 'Clínica Navegação', email: EMAIL, admin: 'Nina', aceite });
  try {
    await zulia.auth.updateUser(clinica.uid, { password: SENHA });
    for (let i = 0; i < 60 && !(await fetch(SITE).then((r) => r.ok).catch(() => false)); i++) {
      await new Promise((r) => setTimeout(r, 250));
    }

    const abrir = async (caminho: string, opcoes: object = {}) => {
      const pagina = await (await navegador.newContext({ viewport: { width: 1366, height: 860 }, ...opcoes })).newPage();
      pagina.setDefaultTimeout(15_000);
      await pagina.goto(SITE + caminho);
      await pagina.fill('input[type=email]', EMAIL);
      await pagina.fill('input[type=password]', SENHA);
      await pagina.click('button[type=submit]');
      await pagina.waitForFunction(() => !document.querySelector('input[type=password]'));
      await pagina.locator('main h1').first().waitFor();
      return {
        pagina,
        /** O caminho, com `+janela` quando o topo do histórico é de uma janela aberta. */
        onde: async (): Promise<string> => {
          await pagina.waitForTimeout(350);
          return pagina.evaluate(() => location.pathname + (history.state?.laviePainel ? '+janela' : ''));
        },
      };
    };

    console.log('\nNo computador');
    const { pagina, onde } = await abrir('/painel/agenda');
    const menu = (nome: string) => pagina.locator(`button[aria-label="${nome}"]`).first().click();
    const agendar = async () => {
      await pagina.getByRole('button', { name: 'Agendar', exact: true }).click();
      await pagina.getByRole('dialog').first().waitFor();
    };
    const conferir = async (nome: string, esperado: string) => {
      const atual = await onde();
      ok(nome, atual === esperado, atual);
    };
    await conferir('o endereço abre direto na agenda', '/painel/agenda');
    await menu('Estoque');
    await conferir('trocar de tela troca o endereço', '/painel/estoque');
    await pagina.goBack();
    await conferir('o voltar vai à tela anterior', '/painel/agenda');
    await pagina.goForward();
    await conferir('o avançar volta para ela', '/painel/estoque');
    await pagina.reload();
    await pagina.locator('main h1').first().waitFor();
    ok('recarregar fica na mesma tela', /estoque/i.test(await pagina.locator('main h1').first().innerText()));
    await menu('Agenda');
    await agendar();
    await conferir('a janela empilha a entrada dela', '/painel/agenda+janela');
    const opacidades: number[] = await pagina.evaluate(() => {
      document.getAnimations().forEach((a) => {
        a.pause();
        a.currentTime = 1;
      });
      const lista: number[] = [];
      for (let e = document.querySelector('[role=dialog] header') as Element | null; e; e = e.parentElement) {
        lista.push(Number(getComputedStyle(e).opacity));
      }
      document.getAnimations().forEach((a) => a.finish());
      return lista;
    });
    ok('a janela é opaca no primeiro quadro', opacidades.length > 0 && opacidades.every((o) => o === 1));
    await pagina.goBack();
    await conferir('o voltar fecha só a janela', '/painel/agenda');
    ok('e ela fechou', (await pagina.getByRole('dialog').count()) === 0);

    await agendar();
    await pagina.locator('[role=dialog] textarea').first().fill('algo digitado');
    await pagina.goBack();
    await conferir('com algo digitado, o voltar não fecha', '/painel/agenda+janela');
    ok('e pergunta se descarta', (await pagina.getByRole('button', { name: /^descartar/i }).count()) > 0);
    await pagina.goBack();
    await conferir('o segundo voltar também não troca de tela', '/painel/agenda+janela');
    ok('e o texto continua lá', (await pagina.locator('[role=dialog] textarea').first().inputValue()) === 'algo digitado');
    await pagina.getByRole('button', { name: /^descartar/i }).last().click();
    await conferir('descartar fecha e limpa o histórico', '/painel/agenda');
    await pagina.goBack();
    await conferir('e o voltar seguinte vai à tela anterior', '/painel/estoque');

    console.log('\nNo celular');
    const celular = await abrir('/', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    ok('a raiz abre a Hoje e não muda de endereço', (await celular.onde()) === '/');
    await celular.pagina.getByRole('button', { name: /^mais$/i }).click();
    ok('o "Mais" empilha a entrada dele', (await celular.onde()) === '/+janela');
    await celular.pagina.getByRole('button', { name: 'Estoque' }).click();
    ok('escolher uma tela no "Mais" vai para ela', (await celular.onde()) === '/painel/estoque');
    await celular.pagina.goBack();
    ok('um voltar só já está na Hoje', (await celular.onde()) === '/');
  } finally {
    await navegador.close();
    servidor.kill();
    await zulia.auth.deleteUser(clinica.uid).catch(() => {});
    await zulia.db.recursiveDelete(zulia.db.doc(`clinicas/${clinica.id}`));
    await apagarEnderecosDaClinica(zulia.db, clinica.id);
    await zulia.encerrar();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
