import crypto from 'node:crypto';
import express, { type Request, type Response, type Router } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import { ehZulia } from '../src/lib/projetoFirebase';
import { MARCA_DA_PLATAFORMA } from '../src/utils/marca';
import { ENDERECO_DO_SITE } from '../src/utils/publicLinks';
import { caminhoDaColecao } from './clinicas';
import { bancoAdmin } from './firebaseAdmin';
import { podeFazer } from '../src/utils/funcoes';
import { loginDoPedido, type LoginDoPainel } from './login';

/**
 * A parte do Google Agenda que precisa de servidor: conectar a conta Google de cada profissional e
 * enviar os eventos para o calendário dela.
 *
 * Por que servidor e não só o navegador: a autorização que o Google dá ao navegador vence em uma
 * hora, e só vale para quem está naquele computador. Se a recepção marca um horário para a
 * Dra. Karoline, é o calendário da Dra. Karoline que precisa mudar — sem ela estar logada ali.
 * Para isso o Google dá, uma vez, uma autorização permanente (refresh token). Ela é cifrada aqui
 * com uma chave que só este servidor tem, e o painel guarda no banco só a versão cifrada: quem lê
 * o banco não consegue usá-la, e o servidor não precisa de credencial do banco para nada.
 *
 * Permissão pedida: `calendar.app.created` — criar o calendário "Venus JK" e mexer só nos
 * eventos dele. O sistema não vê nem altera os compromissos pessoais da profissional.
 *
 * Rotas (todas em /api/google-agenda):
 *   GET  /status      → { configurado }
 *   GET  /conectar    → manda para a tela de autorização do Google (abre numa janela à parte)
 *   GET  /retorno     → volta do Google; cria o calendário e entrega a conta ao painel
 *   POST /sincronizar → salva e apaga eventos (exige o login do painel)
 *   POST /desconectar → revoga a autorização no Google (exige o login do painel)
 *
 * Configuração (Secrets do AI Studio): GOOGLE_AGENDA_CLIENT_ID e GOOGLE_AGENDA_CLIENT_SECRET.
 * Ver docs/google-agenda.md.
 *
 * Na Zulia, `/sincronizar` e `/desconectar` exigem também, pela claim do login, uma clínica com o
 * recurso ligado (`clinicas/{c}.recursos.googleAgenda`) — por enquanto, só a La Vie. E a conta
 * enviada tem de ser uma das guardadas em `clinicas/{c}/clinic_settings/google_agenda`: a
 * autorização cifrada de uma clínica não serve no pedido de outra.
 */

const ESCOPOS = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.app.created'];
const ESCOPO_AGENDA = 'https://www.googleapis.com/auth/calendar.app.created';
/**
 * O nome do calendário que o sistema cria na conta Google da profissional: o da plataforma. Até
 * 17/12/2026 era "La Vie Clinique"; um calendário criado antes ganha o nome novo quando a
 * profissional reconecta (ou pode ser renomeado à mão no Google, que o sistema o acha pelo id).
 */
export const NOME_DO_CALENDARIO = MARCA_DA_PLATAFORMA;
const DESCRICAO_DO_CALENDARIO = `Agendamentos do painel ${MARCA_DA_PLATAFORMA}. Alterações feitas aqui não voltam para o sistema.`;
const FUSO = 'America/Sao_Paulo';
const CANAL = 'lavie-google-agenda';
const API_AGENDA = 'https://www.googleapis.com/calendar/v3';
const MAX_OPERACOES = 50;

const clientId = () => process.env.GOOGLE_AGENDA_CLIENT_ID?.trim() || '';
const clientSecret = () => process.env.GOOGLE_AGENDA_CLIENT_SECRET?.trim() || '';
const configurado = () => !!clientId() && !!clientSecret();

const PARECE_ID = /\.apps\.googleusercontent\.com$/;
const PARECE_SEGREDO = /^GOCSPX-/;

/**
 * Os dois valores estão cada um no seu campo?
 *
 * Trocá-los é fácil, e o sintoma engana: o Google responde `invalid_client` nos dois casos — com
 * os campos trocados ele diz isso na tela de autorização, e com a chave errada só depois, na troca
 * do código. Nenhuma das duas mensagens fala em inversão.
 *
 * O motivo de conferir **antes** de redirecionar, porém, não é a mensagem: o ID vai como parâmetro
 * na URL da tela do Google. Com os campos trocados, é a chave secreta que viaja na URL — e aí ela
 * fica no histórico do navegador, no `Referer` e nos registros de quem estiver no caminho. Uma
 * chave que vazou assim tem de ser trocada no Google. Esta checagem existe para que isso não
 * chegue a acontecer.
 *
 * Só o **campo do ID** barra a conexão, porque é ele que põe a chave na URL. O formato da chave
 * secreta vira aviso no `/status` e nada mais: travar a integração porque o Google mudou o
 * prefixo `GOCSPX-` um dia seria derrubar uma instalação que funciona por causa de cosmético.
 */
const problemaQueImpedeConectar = (): string => {
  if (PARECE_SEGREDO.test(clientId())) {
    return (
      'os dois valores estão trocados nos Secrets do AI Studio: GOOGLE_AGENDA_CLIENT_ID está com ' +
      'a chave secreta (a que começa com GOCSPX-). O ID do cliente é o que termina em ' +
      '.apps.googleusercontent.com'
    );
  }
  if (!PARECE_ID.test(clientId())) {
    return 'GOOGLE_AGENDA_CLIENT_ID não parece um ID de cliente — ele termina em .apps.googleusercontent.com';
  }
  return '';
};

/** O que o `/status` conta: o que barra, mais o formato da chave secreta. */
const problemaNasChaves = (): string =>
  problemaQueImpedeConectar() ||
  (PARECE_SEGREDO.test(clientSecret())
    ? ''
    : 'GOOGLE_AGENDA_CLIENT_SECRET não parece uma chave secreta do Google — ela começa com GOCSPX-');
const enderecoDeRetorno = () =>
  process.env.GOOGLE_AGENDA_REDIRECT_URI?.trim() || `${ENDERECO_DO_SITE}/api/google-agenda/retorno`;

// ==========================================
// CIFRA DA AUTORIZAÇÃO
// ==========================================

/** Chave AES derivada do client secret: um segredo a menos para configurar. */
const chaveDaCifra = (segredo: string): Buffer =>
  Buffer.from(crypto.hkdfSync('sha256', segredo, Buffer.alloc(0), 'lavie-google-agenda-v1', 32));

export const cifrar = (texto: string, segredo: string): string => {
  const iv = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv('aes-256-gcm', chaveDaCifra(segredo), iv);
  const corpo = Buffer.concat([cifra.update(texto, 'utf8'), cifra.final()]);
  return `v1.${Buffer.concat([iv, cifra.getAuthTag(), corpo]).toString('base64url')}`;
};

/** Lança se o texto foi adulterado ou cifrado com outro segredo. */
export const decifrar = (cifrado: string, segredo: string): string => {
  if (!cifrado.startsWith('v1.')) throw new Error('formato desconhecido');
  const bruto = Buffer.from(cifrado.slice(3), 'base64url');
  const decifra = crypto.createDecipheriv('aes-256-gcm', chaveDaCifra(segredo), bruto.subarray(0, 12));
  decifra.setAuthTag(bruto.subarray(12, 28));
  return Buffer.concat([decifra.update(bruto.subarray(28)), decifra.final()]).toString('utf8');
};

// ==========================================
// LOGIN DO PAINEL E CLÍNICA
// ==========================================

export interface OpcoesDaAgenda {
  /** Para os testes: as rotas como na Zulia (por clínica) ou no legado. */
  zulia?: boolean;
  /** Para os testes: outro banco (um emulador). */
  banco?: () => Firestore | null;
  /** Para os testes: outra conferência de login. */
  login?: (req: Request) => Promise<LoginDoPainel | null>;
}

const criarConferencias = (opcoes: OpcoesDaAgenda) => {
  const zulia = opcoes.zulia ?? ehZulia;
  const banco = opcoes.banco ?? bancoAdmin;
  const verificar = opcoes.login ?? loginDoPedido;

  /** O login do painel (ver `server/login.ts`), ou `null` com a resposta já dada. */
  const exigirLogin = async (req: Request, res: Response): Promise<LoginDoPainel | null> => {
    try {
      const login = await verificar(req);
      if (login && zulia && login.clinicaId && !podeFazer(login.papel, 'agenda')) {
        res.status(403).json({ erro: 'sem-permissao' });
        return null;
      }
      if (login && (!zulia || login.clinicaId)) return login;
    } catch (e) {
      console.warn('[google-agenda] não foi possível conferir o login:', e);
    }
    res.status(401).json({ erro: 'login' });
    return null;
  };

  /**
   * Na Zulia: a clínica do login tem o recurso, e `tokenCifrado` é de uma conta dela. Responde e
   * devolve `false` quando não. No legado, sempre `true` (uma clínica só).
   */
  const conferirClinica = async (login: LoginDoPainel, tokenCifrado: unknown, res: Response): Promise<boolean> => {
    if (!zulia) return true;
    const db = banco();
    if (!db || !login.clinicaId) {
      res.status(503).json({ erro: 'servidor-nao-configurado' });
      return false;
    }
    try {
      const [clinica, config] = await Promise.all([
        db.doc(`clinicas/${login.clinicaId}`).get(),
        db.doc(`${caminhoDaColecao(login.clinicaId, 'clinic_settings')}/google_agenda`).get(),
      ]);
      if (clinica.data()?.recursos?.googleAgenda !== true) {
        res.status(403).json({ erro: 'recurso-indisponivel' });
        return false;
      }
      const contas = Object.values((config.data()?.contas || {}) as Record<string, { tokenCifrado?: unknown }>);
      if (typeof tokenCifrado !== 'string' || !contas.some((c) => c?.tokenCifrado === tokenCifrado)) {
        res.status(403).json({ erro: 'conta-de-outra-clinica' });
        return false;
      }
      return true;
    } catch (e) {
      console.warn('[google-agenda] não foi possível conferir a clínica:', e);
      res.status(503).json({ erro: 'indisponivel' });
      return false;
    }
  };

  return { exigirLogin, conferirClinica };
};

// ==========================================
// GOOGLE: AUTORIZAÇÃO E AGENDA
// ==========================================

class ContaInvalida extends Error {}

const lerParteDoJwt = (parte: string): any => JSON.parse(Buffer.from(parte, 'base64url').toString('utf8'));

/** Resposta inesperada da API do Google Agenda. */
class ErroDoGoogle extends Error {
  constructor(
    readonly status: number,
    contexto: string
  ) {
    super(`${contexto}: HTTP ${status}`);
  }
}

/** Autorizações de 1 hora já trocadas, por conta — evita uma troca a cada envio. */
const acessos = new Map<string, { token: string; ate: number }>();

const tokenDeAcesso = async (tokenCifrado: string): Promise<string> => {
  const guardado = acessos.get(tokenCifrado);
  if (guardado && guardado.ate > Date.now()) return guardado.token;

  let refreshToken: string;
  try {
    refreshToken = decifrar(tokenCifrado, clientSecret());
  } catch {
    throw new ContaInvalida('autorização ilegível');
  }

  const resposta = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId(),
      client_secret: clientSecret(),
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const corpo: any = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    if (corpo?.error === 'invalid_grant') throw new ContaInvalida('o Google recusou a autorização');
    throw new Error(`token: HTTP ${resposta.status} ${corpo?.error || ''}`);
  }

  if (acessos.size > 200) acessos.clear();
  acessos.set(tokenCifrado, {
    token: corpo.access_token,
    ate: Date.now() + Math.max(60, (corpo.expires_in || 3600) - 120) * 1000,
  });
  return corpo.access_token;
};

const chamarAgenda = async (
  metodo: string,
  caminho: string,
  acesso: string,
  corpo?: unknown
): Promise<{ status: number; json: any }> => {
  const resposta = await fetch(`${API_AGENDA}${caminho}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${acesso}`,
      ...(corpo ? { 'Content-Type': 'application/json' } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const json = resposta.status === 204 ? null : await resposta.json().catch(() => null);
  return { status: resposta.status, json };
};

interface EventoRecebido {
  titulo: string;
  descricao: string;
  local?: string;
  inicio: string;
  fim: string;
}

const DATA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00$/;
const ID_DO_EVENTO = /^[a-v0-9]{5,1024}$/;

const textoAte = (valor: unknown, max: number): string | null =>
  typeof valor === 'string' && valor.length <= max ? valor : null;

/** Só aceita o formato que o painel monta — o servidor não repassa campo livre ao Google. */
const validarEvento = (bruto: any): EventoRecebido | null => {
  const titulo = textoAte(bruto?.titulo, 300);
  const descricao = textoAte(bruto?.descricao, 2000);
  const local = bruto?.local === undefined ? undefined : textoAte(bruto.local, 500);
  if (titulo === null || descricao === null || local === null) return null;
  if (!DATA_HORA.test(bruto?.inicio) || !DATA_HORA.test(bruto?.fim) || bruto.fim <= bruto.inicio) {
    return null;
  }
  return { titulo, descricao, local: local || undefined, inicio: bruto.inicio, fim: bruto.fim };
};

const corpoDoEvento = (evento: EventoRecebido) => ({
  summary: evento.titulo,
  description: evento.descricao,
  ...(evento.local ? { location: evento.local } : {}),
  start: { dateTime: evento.inicio, timeZone: FUSO },
  end: { dateTime: evento.fim, timeZone: FUSO },
  status: 'confirmed',
  extendedProperties: { private: { origem: 'lavie-clinique' } },
});

type Resultado = { eventoId: string; ok: true } | { eventoId: string; ok: false; erro: string };

class CalendarioApagado extends Error {}

/**
 * Cria ou atualiza. Tenta atualizar primeiro: o caso comum é o horário já existir. Atualizar um
 * evento apagado o traz de volta, então "excluiu e voltou a agendar" também funciona.
 */
const salvarEvento = async (
  acesso: string,
  calendario: string,
  eventoId: string,
  evento: EventoRecebido
): Promise<void> => {
  const base = `/calendars/${encodeURIComponent(calendario)}/events`;
  const corpo = corpoDoEvento(evento);

  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const atualizado = await chamarAgenda('PUT', `${base}/${eventoId}`, acesso, corpo);
    if (atualizado.status === 200) return;
    if (atualizado.status !== 404) throw new ErroDoGoogle(atualizado.status, 'atualizar');

    const criado = await chamarAgenda('POST', base, acesso, { ...corpo, id: eventoId });
    if (criado.status === 200) return;
    // 409: outro painel criou o mesmo evento agora há pouco — atualiza o dele.
    if (criado.status === 409) continue;
    if (criado.status === 404) throw new CalendarioApagado();
    throw new ErroDoGoogle(criado.status, 'criar');
  }
  throw new Error('conflito ao criar o evento');
};

const apagarEvento = async (acesso: string, calendario: string, eventoId: string): Promise<void> => {
  const { status } = await chamarAgenda(
    'DELETE',
    `/calendars/${encodeURIComponent(calendario)}/events/${eventoId}`,
    acesso
  );
  // 404/410: já não está lá, que é o que se queria.
  if (status !== 204 && status !== 200 && status !== 404 && status !== 410) {
    throw new ErroDoGoogle(status, 'apagar');
  }
};

/**
 * Salva eventos no calendário de uma conta, do próprio servidor — para o agendamento que nasce
 * fora do painel (o conector do Claude, `server/conectorClaudeAgenda.ts`). Mesma validação e mesmo
 * envio do `/sincronizar`; quem chama já conferiu que a conta é da clínica (ela vem do banco).
 *
 * Lança quando não dá para falar com o Google (servidor sem as chaves, autorização recusada,
 * calendário apagado): quem chama trata como "o painel envia quando abrir".
 */
export async function salvarEventosPeloServidor(
  tokenCifrado: string,
  calendarioId: string,
  eventos: { eventoId: string; evento: unknown }[]
): Promise<{ eventoId: string; ok: boolean }[]> {
  if (!configurado()) throw new Error('Google Agenda não configurado no servidor');
  if (eventos.length > MAX_OPERACOES) throw new Error('eventos demais');
  const acesso = await tokenDeAcesso(tokenCifrado);
  const resultados: { eventoId: string; ok: boolean }[] = [];
  for (const { eventoId, evento: bruto } of eventos) {
    const evento = validarEvento(bruto);
    if (!ID_DO_EVENTO.test(eventoId) || !evento) {
      resultados.push({ eventoId, ok: false });
      continue;
    }
    try {
      await salvarEvento(acesso, calendarioId, eventoId, evento);
      resultados.push({ eventoId, ok: true });
    } catch (e) {
      if (e instanceof CalendarioApagado) throw e;
      if (e instanceof ErroDoGoogle && e.status === 401) acessos.delete(tokenCifrado);
      console.warn('[google-agenda] falha ao salvar evento pelo servidor:', e);
      resultados.push({ eventoId, ok: false });
    }
  }
  return resultados;
}

// ==========================================
// PÁGINA DE RETORNO DA JANELA DE AUTORIZAÇÃO
// ==========================================

/**
 * A janela de autorização termina aqui. Ela entrega o resultado ao painel pelo `BroadcastChannel`
 * (e pelo `localStorage`, de reserva) em vez de `window.opener`: depois de passar pelas páginas do
 * Google, a janela costuma perder a referência a quem a abriu.
 */
const paginaDeRetorno = (resultado: Record<string, unknown>): string => {
  const dados = JSON.stringify(resultado).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Google Agenda · ${MARCA_DA_PLATAFORMA}</title></head>
<body style="font-family:system-ui,sans-serif;padding:32px;color:#2b2420;line-height:1.5">
<p id="mensagem">Concluindo…</p>
<script>
  var r = ${dados};
  try { new BroadcastChannel(${JSON.stringify(CANAL)}).postMessage(r); } catch (e) {}
  try { localStorage.setItem(${JSON.stringify(`${CANAL}:`)} + r.estado, JSON.stringify(r)); } catch (e) {}
  document.getElementById('mensagem').textContent = r.ok
    ? 'Google Agenda conectado (' + r.conta.email + '). Pode fechar esta janela.'
    : 'Não foi possível conectar: ' + r.erro;
  setTimeout(function () { window.close(); }, r.ok ? 1200 : 15000);
</script>
</body></html>`;
};

const ESTADO_VALIDO = /^[A-Za-z0-9-]{8,64}$/;

const codificarEstado = (estado: string, calendario?: string) =>
  Buffer.from(JSON.stringify({ e: estado, c: calendario || '' })).toString('base64url');

const decodificarEstado = (bruto: unknown): { estado: string; calendario: string } | null => {
  if (typeof bruto !== 'string' || bruto.length > 1000) return null;
  try {
    const { e, c } = JSON.parse(Buffer.from(bruto, 'base64url').toString('utf8'));
    if (typeof e !== 'string' || !ESTADO_VALIDO.test(e) || typeof c !== 'string') return null;
    return { estado: e, calendario: c };
  } catch {
    return null;
  }
};

/**
 * O que deu errado na **troca do código pela autorização**, em português e com o que fazer.
 *
 * `invalid_client` é o caso que acontece de verdade, e é enganoso: a tela de consentimento
 * apareceu e o Google devolveu o código, então o ID do cliente existe e o endereço de retorno
 * bate. O que não bate é a chave secreta. Quase sempre uma destas três: a chave é de outro
 * cliente OAuth (o do Firebase, criado sozinho, é o que mais confunde), a chave foi trocada no
 * Google depois de copiada, ou a chave nova entrou nos Secrets sem publicar o app de novo — o
 * servidor só recebe Secret ao publicar.
 */
const mensagemDaTrocaDaAutorizacao = (erro: string, status: number): string => {
  if (erro === 'invalid_client') {
    return (
      'a chave secreta que o servidor tem não é a deste ID de cliente. Confira, nos Secrets do ' +
      'AI Studio, se GOOGLE_AGENDA_CLIENT_ID e GOOGLE_AGENDA_CLIENT_SECRET são do mesmo cliente ' +
      'OAuth, e publique o app de novo — Secret novo só chega ao servidor na publicação'
    );
  }
  if (erro === 'invalid_grant') {
    return 'o código do Google venceu ou já tinha sido usado. Tente conectar de novo';
  }
  return `o Google recusou a troca da autorização (${erro || status})`;
};

/** O código vem pela URL: só é mostrado se tiver cara de código do Google. */
const mensagemDoErroDoGoogle = (erro: string): string =>
  erro === 'access_denied'
    ? 'a autorização foi cancelada na tela do Google'
    : /^[a-z_]{1,60}$/.test(erro)
      ? `o Google respondeu "${erro}"`
      : 'o Google não concluiu a autorização';

// ==========================================
// ROTAS
// ==========================================

export const criarRotasGoogleAgenda = (opcoes: OpcoesDaAgenda = {}): Router => {
  const rotas = express.Router();
  const { exigirLogin, conferirClinica } = criarConferencias(opcoes);

  // O painel também roda fora deste endereço (dentro do AI Studio, por exemplo) e chama estas
  // rotas de lá. Liberar a origem é seguro porque nada aqui depende de cookie: o que autoriza é o
  // login do painel no cabeçalho Authorization.
  rotas.use((req, res, next) => {
    res.set({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Max-Age': '600',
      'Cache-Control': 'no-store',
    });
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  rotas.get('/status', (_req, res) => {
    const problema = configurado() ? problemaNasChaves() : '';
    res.json({ configurado: configurado(), ...(problema ? { problema } : {}) });
  });

  rotas.get('/conectar', (req, res) => {
    if (!configurado()) {
      res.status(503).type('html').send(paginaDeRetorno({ ok: false, estado: '', erro: 'a integração ainda não foi configurada no servidor' }));
      return;
    }
    const estado = typeof req.query.estado === 'string' ? req.query.estado : '';
    if (!ESTADO_VALIDO.test(estado)) {
      res.status(400).send('Pedido inválido.');
      return;
    }
    // Depois da validação do estado, para o painel receber a explicação em vez de ficar esperando.
    const problema = problemaQueImpedeConectar();
    if (problema) {
      res.status(503).type('html').send(paginaDeRetorno({ ok: false, estado, erro: problema }));
      return;
    }

    const calendario = typeof req.query.calendario === 'string' ? req.query.calendario.slice(0, 300) : '';
    const email = typeof req.query.email === 'string' ? req.query.email.trim().slice(0, 200) : '';

    const parametros = new URLSearchParams({
      client_id: clientId(),
      redirect_uri: enderecoDeRetorno(),
      response_type: 'code',
      scope: ESCOPOS.join(' '),
      // offline + consent: o Google só entrega a autorização permanente assim, inclusive para
      // quem já tinha conectado antes e está reconectando.
      access_type: 'offline',
      prompt: 'consent',
      state: codificarEstado(estado, calendario),
      ...(email.includes('@') ? { login_hint: email } : {}),
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${parametros}`);
  });

  rotas.get('/retorno', async (req, res) => {
    const decodificado = decodificarEstado(req.query.state);
    const responder = (resultado: Record<string, unknown>) =>
      res.type('html').send(paginaDeRetorno({ estado: decodificado?.estado || '', ...resultado }));

    if (!decodificado) {
      res.status(400).send('Pedido inválido.');
      return;
    }
    if (typeof req.query.error === 'string') {
      responder({ ok: false, erro: mensagemDoErroDoGoogle(req.query.error) });
      return;
    }
    if (!configurado() || typeof req.query.code !== 'string') {
      responder({ ok: false, erro: 'resposta do Google incompleta' });
      return;
    }

    try {
      const troca = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: req.query.code,
          client_id: clientId(),
          client_secret: clientSecret(),
          redirect_uri: enderecoDeRetorno(),
          grant_type: 'authorization_code',
        }),
      });
      const tokens: any = await troca.json().catch(() => ({}));
      if (!troca.ok) {
        responder({ ok: false, erro: mensagemDaTrocaDaAutorizacao(String(tokens?.error || ''), troca.status) });
        return;
      }
      // Na tela do Google dá para desmarcar a permissão da agenda e autorizar só o resto.
      if (!String(tokens.scope || '').split(' ').includes(ESCOPO_AGENDA)) {
        responder({ ok: false, erro: 'a permissão do Google Agenda não foi marcada na tela do Google. Conecte de novo e deixe a caixa da agenda marcada' });
        return;
      }
      if (!tokens.refresh_token) {
        responder({ ok: false, erro: 'o Google não entregou a autorização permanente. Tente conectar de novo' });
        return;
      }

      // Veio direto do Google, por HTTPS e em troca do código: dá para ler sem conferir assinatura.
      let email = '';
      try {
        email = String(lerParteDoJwt(String(tokens.id_token).split('.')[1])?.email || '');
      } catch {
        // Sem e-mail o painel mostra só "conectado".
      }

      const acesso = tokens.access_token as string;
      let calendarioId = '';
      // Reconectando: reaproveita o calendário que já existe, em vez de criar um segundo
      // calendário do sistema na mesma conta.
      if (decodificado.calendario) {
        const caminho = `/calendars/${encodeURIComponent(decodificado.calendario)}`;
        const existente = await chamarAgenda('GET', caminho, acesso);
        if (existente.status === 200) {
          calendarioId = decodificado.calendario;
          // Calendário de antes da troca de nome ("La Vie Clinique"): passa a ter o nome de agora.
          // Se o Google recusar, a conexão segue igual, só com o nome antigo.
          if (existente.json?.summary !== NOME_DO_CALENDARIO) {
            await chamarAgenda('PATCH', caminho, acesso, {
              summary: NOME_DO_CALENDARIO,
              description: DESCRICAO_DO_CALENDARIO,
            }).catch(() => undefined);
          }
        }
      }
      if (!calendarioId) {
        const criado = await chamarAgenda('POST', '/calendars', acesso, {
          summary: NOME_DO_CALENDARIO,
          description: DESCRICAO_DO_CALENDARIO,
          timeZone: FUSO,
        });
        if (criado.status !== 200 || !criado.json?.id) {
          responder({ ok: false, erro: `não foi possível criar o calendário (HTTP ${criado.status})` });
          return;
        }
        calendarioId = criado.json.id;
      }

      const tokenCifrado = cifrar(tokens.refresh_token, clientSecret());
      acessos.set(tokenCifrado, { token: acesso, ate: Date.now() + 50 * 60 * 1000 });
      responder({
        ok: true,
        conta: { email, calendarioId, tokenCifrado, conectadoEm: new Date().toISOString() },
      });
    } catch (e) {
      console.warn('[google-agenda] falha ao concluir a conexão:', e);
      responder({ ok: false, erro: 'falha de comunicação com o Google. Tente de novo' });
    }
  });

  rotas.post('/sincronizar', express.json({ limit: '256kb' }), async (req, res) => {
    if (!configurado()) {
      res.status(503).json({ erro: 'nao-configurado' });
      return;
    }
    const login = await exigirLogin(req, res);
    if (!login) return;

    const { tokenCifrado, calendarioId, operacoes } = req.body || {};
    if (
      typeof tokenCifrado !== 'string' ||
      typeof calendarioId !== 'string' ||
      !calendarioId ||
      calendarioId.length > 300 ||
      !Array.isArray(operacoes) ||
      operacoes.length > MAX_OPERACOES
    ) {
      res.status(400).json({ erro: 'pedido-invalido' });
      return;
    }
    if (!(await conferirClinica(login, tokenCifrado, res))) return;

    let acesso: string;
    try {
      acesso = await tokenDeAcesso(tokenCifrado);
    } catch (e) {
      if (e instanceof ContaInvalida) {
        res.status(409).json({ erro: 'conta-invalida', motivo: e.message });
        return;
      }
      console.warn('[google-agenda] falha ao renovar a autorização:', e);
      res.status(502).json({ erro: 'google-indisponivel' });
      return;
    }

    const resultados: Resultado[] = [];
    for (const op of operacoes) {
      const eventoId = typeof op?.eventoId === 'string' ? op.eventoId : '';
      if (!ID_DO_EVENTO.test(eventoId)) {
        resultados.push({ eventoId, ok: false, erro: 'id-invalido' });
        continue;
      }
      try {
        if (op.acao === 'apagar') {
          await apagarEvento(acesso, calendarioId, eventoId);
        } else if (op.acao === 'salvar') {
          const evento = validarEvento(op.evento);
          if (!evento) {
            resultados.push({ eventoId, ok: false, erro: 'evento-invalido' });
            continue;
          }
          await salvarEvento(acesso, calendarioId, eventoId, evento);
        } else {
          resultados.push({ eventoId, ok: false, erro: 'acao-invalida' });
          continue;
        }
        resultados.push({ eventoId, ok: true });
      } catch (e) {
        if (e instanceof CalendarioApagado) {
          // A profissional apagou o calendário do sistema no Google: só reconectando.
          res.status(409).json({ erro: 'conta-invalida', motivo: 'o calendário do sistema foi apagado no Google' });
          return;
        }
        // 401: a autorização de 1 hora guardada não vale mais. A próxima tentativa troca outra —
        // e, se a profissional tiver removido o acesso, é essa troca que diz "conta-invalida".
        if (e instanceof ErroDoGoogle && e.status === 401) acessos.delete(tokenCifrado);
        console.warn('[google-agenda] falha numa operação:', e);
        resultados.push({ eventoId, ok: false, erro: 'falha' });
      }
    }
    res.json({ resultados });
  });

  rotas.post('/desconectar', express.json({ limit: '16kb' }), async (req, res) => {
    const login = await exigirLogin(req, res);
    if (!login) return;
    const tokenCifrado = req.body?.tokenCifrado;
    if (!(await conferirClinica(login, tokenCifrado, res))) return;
    if (typeof tokenCifrado === 'string' && configurado()) {
      acessos.delete(tokenCifrado);
      try {
        const refreshToken = decifrar(tokenCifrado, clientSecret());
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: refreshToken }),
        });
      } catch (e) {
        // Desconectar no painel vale mesmo assim; a profissional pode remover o acesso pela
        // conta Google dela.
        console.warn('[google-agenda] não foi possível revogar a autorização:', e);
      }
    }
    res.json({ ok: true });
  });

  rotas.use((_req, res) => {
    res.status(404).json({ erro: 'rota-inexistente' });
  });

  return rotas;
};
