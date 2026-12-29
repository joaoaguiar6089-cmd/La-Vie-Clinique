/**
 * Ponta a ponta do nome da clínica nos links (`/<nome>?anamnese=…`), num navegador de verdade,
 * contra os emuladores locais:
 *
 *   1. a admin entra no painel, e a clínica ganha um nome a partir do nome dela ("clinica-alfa");
 *   2. a admin troca o nome nas Configurações (Contato e endereço);
 *   3. a ficha e o orçamento abrem sem login pelo link com o nome; o nome anterior continua
 *      abrindo; um nome que ninguém tem não abre nada; o cartão do WhatsApp sai com a clínica;
 *   4. outra clínica não consegue pegar o mesmo nome.
 *
 * Precisa do build no modo Zulia ligado aos emuladores e dos emuladores de pé:
 *
 *   VITE_PLATAFORMA=zulia VITE_EMULADORES=1 npm run build
 *   PLATAFORMA=zulia npx -y firebase-tools@15 emulators:exec --only auth,firestore,storage \
 *     --config zulia/firebase.json --project demo-zulia "npx tsx scripts/verificar-ponta-a-ponta-nome-nos-links.ts"
 *
 * (Depois, `npm run build` de novo, sem as variáveis, antes de publicar qualquer coisa.)
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { abrirZulia } from './zuliaAdmin';
import { criarClinica } from './criar-clinica';
import { COLECAO_DOS_ENDERECOS } from '../server/enderecoDaClinica';
import { MARCA_DA_PLATAFORMA } from '../src/utils/marca';
import { VERSAO_DOS_DOCUMENTOS } from '../src/utils/documentosLegais';

// O Playwright vem instalado no ambiente; não é dependência do projeto.
const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { chromium } = require('playwright') as { chromium: any };

let falhas = 0;
const ok = (nome: string, condicao: boolean, extra = '') => {
  console.log(`${condicao ? '  ok  ' : ' FALHA'}  ${nome}${extra ? `  — ${extra}` : ''}`);
  if (!condicao) falhas++;
};

if (process.env.PLATAFORMA !== 'zulia' || !process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Rode dentro dos emuladores, com PLATAFORMA=zulia (ver o topo do arquivo).');
  process.exit(1);
}
if (!readFileSync('dist/index.html', 'utf8').includes(`<title>${MARCA_DA_PLATAFORMA}</title>`)) {
  console.error('O dist/ não é do modo Zulia: rode VITE_PLATAFORMA=zulia VITE_EMULADORES=1 npm run build.');
  process.exit(1);
}

const zulia = abrirZulia({ emulador: true });
const PORTA = 3918;
const SITE = `http://127.0.0.1:${PORTA}`;
const SENHA = `E2e-${crypto.randomUUID()}`;
const IMAGENS = process.env.PASTA_DAS_IMAGENS || '.';

const esperarServidor = async () => {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${SITE}/api/ficha-publica/status`)).ok) return;
    } catch {
      // ainda subindo
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('o servidor não subiu');
};

async function main() {
  const servidor: ChildProcess = spawn('node', ['server.js'], {
    env: { ...process.env, PORT: String(PORTA), PLATAFORMA: 'zulia' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const navegador = await chromium.launch();
  try {
    await esperarServidor();
    const aceite = { versao: VERSAO_DOS_DOCUMENTOS, em: new Date().toISOString(), uid: 'teste', email: null, ip: null };
    const alfa = await criarClinica(zulia, { nome: 'Clínica Alfa', email: 'dona@alfa.invalid', admin: 'Ana Alfa', aceite, plano: 'completo' });
    const beta = await criarClinica(zulia, { nome: 'Clínica Beta', email: 'dona@beta.invalid', admin: 'Bia Beta', aceite, plano: 'completo' });
    await zulia.auth.updateUser(alfa.uid, { password: SENHA });
    await zulia.auth.updateUser(beta.uid, { password: SENHA });

    const entrar = async (email: string) => {
      const contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
      const pagina = await contexto.newPage();
      await pagina.goto(SITE);
      await pagina.fill('input[type=email]', email);
      await pagina.fill('input[type=password]', SENHA);
      await pagina.click('button[type=submit]');
      await pagina.waitForFunction(() => !document.querySelector('input[type=password]'), null, { timeout: 30000 });
      return pagina;
    };
    const nomeDe = async (c: string, espera = 40): Promise<unknown> => {
      let nome: unknown;
      for (let i = 0; i < espera && !nome; i++) {
        nome = (await zulia.db.doc(`clinicas/${c}`).get()).data()?.endereco;
        if (!nome) await new Promise((r) => setTimeout(r, 250));
      }
      return nome;
    };
    /** Abre as Configurações → Contato e endereço e devolve o campo do nome. */
    const campoDoNomeEm = async (pagina: any, esperado: string) => {
      await pagina.getByRole('button', { name: 'Ajustes da clínica' }).click();
      await pagina.getByRole('button', { name: /Contato e endereço/ }).first().click();
      const campo = pagina.locator('input[placeholder="nome-da-clinica"]');
      await campo.waitFor({ timeout: 15000 });
      await pagina
        .waitForFunction(
          (v: string) => (document.querySelector('input[placeholder="nome-da-clinica"]') as HTMLInputElement | null)?.value === v,
          esperado,
          { timeout: 15000 }
        )
        .catch(() => {});
      return campo;
    };

    // ==========================================
    console.log('\n1. O nome nasce quando a equipe entra');
    const painel = await entrar('dona@alfa.invalid');
    const errosDoConsole: string[] = [];
    painel.on('console', (m: any) => m.type() === 'error' && errosDoConsole.push(m.text()));
    ok('a Alfa ganhou o nome "clinica-alfa"', (await nomeDe(alfa.id)) === 'clinica-alfa');
    ok('… reservado para ela', (await zulia.db.doc(`${COLECAO_DOS_ENDERECOS}/clinica-alfa`).get()).data()?.clinicaId === alfa.id);

    // ==========================================
    console.log('\n2. A admin troca o nome nas Configurações');
    const campo = await campoDoNomeEm(painel, 'clinica-alfa');
    ok('o campo mostra o nome de agora', (await campo.inputValue()) === 'clinica-alfa', await campo.inputValue());
    await campo.fill('Alfa Estética');
    ok('o que se digita vira formato de link', (await campo.inputValue()) === 'alfa-estetica', await campo.inputValue());
    await painel.getByRole('button', { name: 'Salvar nome' }).click();
    await painel.getByText('Salvo. Os próximos links já saem com ele.').waitFor({ timeout: 15000 }).catch(() => {});
    ok('o nome novo foi gravado', (await zulia.db.doc(`clinicas/${alfa.id}`).get()).data()?.endereco === 'alfa-estetica');
    // O nome novo chega à tela pela assinatura do banco, um instante depois do "Salvo".
    await painel.getByText(/Exemplo de link:.*\/alfa-estetica\?/).waitFor({ timeout: 5000 }).catch(() => {});
    const exemplo = (await painel.getByText('Exemplo de link:').first().textContent().catch(() => '')) || '';
    ok('a tela mostra o link com o nome novo', exemplo.includes('/alfa-estetica?anamnese='), exemplo);
    await campo.scrollIntoViewIfNeeded();
    await painel.locator('section', { has: campo }).first().screenshot({ path: `${IMAGENS}/nome-nos-links.png` });

    // ==========================================
    console.log('\n3. Os links com o nome abrem sem login');
    let modelos = await zulia.db.collection(`clinicas/${alfa.id}/anamnesis_templates`).get();
    for (let i = 0; i < 60 && modelos.empty; i++) {
      await new Promise((r) => setTimeout(r, 500));
      modelos = await zulia.db.collection(`clinicas/${alfa.id}/anamnesis_templates`).get();
    }
    const modelo = modelos.docs.find((d) => d.data().procedimentoNome) || modelos.docs[0];
    ok('a Alfa tem fichas de anamnese (as padrão)', !!modelo);

    const hoje = new Date().toISOString();
    await zulia.db.doc(`clinicas/${alfa.id}/quotes/q-e2e`).set({
      numero: '2026-0001',
      ano: 2026,
      sequencia: 1,
      status: 'enviado',
      dataEmissao: hoje,
      dataValidade: new Date(Date.now() + 30 * 86400000).toISOString(),
      pacienteNome: 'Paciente Teste',
      jaTeveAvaliacao: false,
      textoApresentacao: 'Olá!',
      itens: [
        {
          id: 'i1',
          procedureId: 'exemplo-limpeza-de-pele',
          categoria: 'Facial',
          titulo: 'Limpeza de pele (exemplo)',
          valorTabela: 150,
          temDesconto: false,
          maisDeUmaSessao: false,
          sessoes: 1,
          detalhes: [],
        },
      ],
      temDescontoCombinado: false,
      pagamento: { opcoes: [{ id: 'p1', forma: 'pix', temDesconto: false }] },
      clinica: { name: 'Clínica Alfa' },
      total: 150,
      enviadoEm: hoje,
      createdAt: hoje,
      updatedAt: hoje,
    });

    const anonimo = await navegador.newContext();
    const abre = async (caminho: string, texto: string, espera = 30000, foto?: string): Promise<boolean> => {
      const p = await anonimo.newPage();
      await p.goto(`${SITE}${caminho}`);
      await p.waitForFunction((t: string) => document.body.innerText.includes(t), texto, { timeout: espera }).catch(() => {});
      const achou = (await p.locator('body').innerText()).includes(texto);
      if (foto) await p.screenshot({ path: `${IMAGENS}/${foto}` });
      await p.close();
      return achou;
    };
    if (modelo) {
      ok('a ficha abre pelo link com o nome', await abre(`/alfa-estetica?anamnese=${modelo.id}`, 'Clínica Alfa', 30000, 'ficha-pelo-nome.png'));
      ok('o nome anterior continua abrindo (links já enviados)', await abre(`/clinica-alfa?anamnese=${modelo.id}`, 'Clínica Alfa'));
      const html = await (await fetch(`${SITE}/alfa-estetica?anamnese=${modelo.id}`)).text();
      ok(
        'o cartão do WhatsApp leva o procedimento e a clínica',
        html.includes(`Anamnese - ${modelo.data().procedimentoNome}`) && html.includes('Clínica Alfa')
      );
    }
    ok('o orçamento abre pelo link com o nome', await abre('/alfa-estetica?orcamento=q-e2e', 'Limpeza de pele'));
    ok('o link antigo, com c=, continua abrindo', await abre(`/?orcamento=q-e2e&c=${alfa.id}`, 'Limpeza de pele'));
    ok('nome que ninguém tem não abre o orçamento', !(await abre('/ninguem-tem-esse?orcamento=q-e2e', 'Limpeza de pele', 5000)));
    ok('o nome da Beta não abre o orçamento da Alfa', !(await abre('/clinica-beta?orcamento=q-e2e', 'Limpeza de pele', 5000)));

    // ==========================================
    console.log('\n4. Outra clínica não pega o mesmo nome');
    const painelB = await entrar('dona@beta.invalid');
    ok('a Beta ganhou o nome "clinica-beta"', (await nomeDe(beta.id)) === 'clinica-beta');
    const campoB = await campoDoNomeEm(painelB, 'clinica-beta');
    await campoB.fill('clinica-alfa');
    await painelB.getByRole('button', { name: 'Salvar nome' }).click();
    const recusa = painelB.getByText('Este nome já é de outra clínica', { exact: false });
    await recusa.waitFor({ timeout: 15000 }).catch(() => {});
    ok('o nome anterior da Alfa é recusado para a Beta', await recusa.isVisible().catch(() => false));
    ok('e a Beta continua com o nome dela', (await zulia.db.doc(`clinicas/${beta.id}`).get()).data()?.endereco === 'clinica-beta');
    ok('a reserva continua da Alfa', (await zulia.db.doc(`${COLECAO_DOS_ENDERECOS}/clinica-alfa`).get()).data()?.clinicaId === alfa.id);

    ok(
      'nenhum erro de permissão no console do painel',
      !errosDoConsole.some((e) => /permission|insufficient/i.test(e)),
      errosDoConsole.filter((e) => /permission|insufficient/i.test(e)).slice(0, 2).join(' | ')
    );
  } finally {
    await navegador.close();
    servidor.kill();
    await zulia.encerrar();
  }
  console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} falha(s).`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
