/**
 * Roda de uma vez todas as conferências que não precisam de banco nem de navegador — é o que o
 * GitHub roda a cada envio (`.github/workflows/verificar.yml`).
 *
 *   npm run verificar
 *
 * Um `scripts/verificar-*.ts` novo entra sozinho. Se ele precisar dos emuladores do Firebase, ponha
 * o nome dele em `COM_EMULADOR`: esses rodam à mão, com o comando que está no topo de cada um.
 */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const COM_EMULADOR = new Set([
  'cadastro-zulia',
  'documentos',
  'dono-autenticador',
  'dono-zulia',
  'endereco-da-clinica',
  'ficha-publica',
  'ligar-funcoes',
  'migracao-la-vie',
  'navegacao-do-painel',
  'ponta-a-ponta-legado',
  'ponta-a-ponta-nome-nos-links',
  'ponta-a-ponta-zulia',
  'regras-zulia',
  'servidor-zulia',
]);

/** Conferências que valem para o modo antigo (só a La Vie), que ainda existe no código. */
const NO_MODO_LEGADO = new Set(['link-preview']);

/** Nenhuma delas leva mais que alguns segundos; além disto, travou. */
const PRAZO_MS = 90_000;

const pasta = path.dirname(fileURLToPath(import.meta.url));
const nomes = readdirSync(pasta)
  .map((arquivo) => /^verificar-(.+)\.ts$/.exec(arquivo)?.[1] || '')
  .filter((nome) => nome && nome !== 'tudo' && !COM_EMULADOR.has(nome))
  .sort();

const rodar = (nome: string) =>
  new Promise<{ nome: string; certo: boolean; saida: string }>((resolver) => {
    const processo = spawn('npx', ['tsx', path.join(pasta, `verificar-${nome}.ts`)], {
      cwd: path.dirname(pasta),
      env: NO_MODO_LEGADO.has(nome) ? { ...process.env, PLATAFORMA: 'legado' } : process.env,
      timeout: PRAZO_MS,
    });
    let saida = '';
    processo.stdout.on('data', (d) => (saida += d));
    processo.stderr.on('data', (d) => (saida += d));
    processo.on('close', (codigo) => resolver({ nome, certo: codigo === 0, saida }));
  });

async function main() {
  const fila = [...nomes];
  const falharam: string[] = [];
  const trabalhar = async () => {
    for (let nome = fila.shift(); nome; nome = fila.shift()) {
      const r = await rodar(nome);
      console.log(`${r.certo ? '  ok  ' : ' FALHA'}  ${r.nome}`);
      if (r.certo) continue;
      falharam.push(r.nome);
      console.log(r.saida.replace(/^/gm, '        '));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, availableParallelism())) }, trabalhar));
  console.log(falharam.length ? `\n${falharam.length} de ${nomes.length} falharam: ${falharam.join(', ')}` : `\nTudo certo: ${nomes.length} conferências.`);
  process.exit(falharam.length ? 1 : 0);
}

main();
