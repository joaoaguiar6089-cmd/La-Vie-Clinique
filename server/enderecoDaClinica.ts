import express, { type Request, type Response, type Router } from 'express';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ehZulia } from '../src/lib/projetoFirebase';
import { idDeClinicaValido } from '../src/utils/clinicas';
import {
  META_DA_CLINICA,
  TAMANHO_MAXIMO,
  enderecoDoNome,
  enderecoValido,
  motivoDoEnderecoInvalido,
} from '../src/utils/enderecoNoLink';
import { bancoAdmin } from './firebaseAdmin';
import { loginDoPedido, type LoginDoPainel } from './login';

/**
 * O nome da clínica nos links da paciente (`venusjk.ai.studio/la-vie?anamnese=…`) — o lado do
 * servidor. As regras do nome estão em `src/utils/enderecoNoLink.ts`.
 *
 * Onde mora:
 *   - `enderecos_das_clinicas/{nome}` → `{ clinicaId }`: a reserva. Um documento por nome, então
 *     dois nomes iguais não existem. Nenhuma regra libera esta coleção ao navegador: só o servidor
 *     (Admin SDK) lê e grava.
 *   - `clinicas/{c}.endereco`: o nome de agora, que o painel lê para montar os links.
 *
 * Trocar o nome não apaga a reserva do anterior: os links já enviados continuam abrindo, e outra
 * clínica não pega o nome. As reservas saem junto com a clínica, quando ela é apagada.
 *
 * Rotas (em /api/endereco-da-clinica, só na Zulia, com o login do painel):
 *   POST /garantir → `{ endereco }`: o nome da clínica; sem nome ainda, cria um a partir do nome
 *                    da clínica (qualquer pessoa da equipe — é o que o painel chama ao abrir).
 *   POST /trocar   → `{ endereco }` no corpo; só a admin.
 */

export const COLECAO_DOS_ENDERECOS = 'enderecos_das_clinicas';

export class ErroDoEndereco extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    readonly motivo?: string
  ) {
    super(codigo);
  }
}

const referencias = (db: Firestore, clinicaId: string, endereco: string) => ({
  clinica: db.doc(`clinicas/${clinicaId}`),
  reserva: db.doc(`${COLECAO_DOS_ENDERECOS}/${endereco}`),
});

/**
 * Reserva `endereco` para a clínica e faz dele o nome dela, numa transação. Lança 409 `em-uso`
 * quando é de outra clínica, 404 sem a clínica. Reservar o nome que já é dela não muda nada.
 *
 * `soSeSemNome`: o nome automático (`garantirEndereco`) — se a clínica já ganhou um nome nesse
 * meio-tempo (a admin acabou de escolher), fica o dela, e é ele que volta.
 */
export async function reservarEndereco(
  db: Firestore,
  clinicaId: string,
  endereco: string,
  { soSeSemNome = false }: { soSeSemNome?: boolean } = {}
): Promise<string> {
  const { clinica, reserva } = referencias(db, clinicaId, endereco);
  return db.runTransaction(async (tx) => {
    const [daClinica, daReserva] = await Promise.all([tx.get(clinica), tx.get(reserva)]);
    if (!daClinica.exists) throw new ErroDoEndereco(404, 'clinica-nao-encontrada');
    const jaTem = enderecoValido(daClinica.data()?.endereco);
    if (soSeSemNome && jaTem) return jaTem;
    const dono = daReserva.exists ? String(daReserva.data()?.clinicaId || '') : '';
    if (dono && dono !== clinicaId) throw new ErroDoEndereco(409, 'em-uso');
    if (!daReserva.exists) tx.set(reserva, { clinicaId, criadoEm: FieldValue.serverTimestamp() });
    if (jaTem !== endereco) {
      tx.update(clinica, { endereco, enderecoEm: FieldValue.serverTimestamp() });
    }
    return endereco;
  });
}

/** Os nomes a tentar, em ordem, para uma clínica sem nome: o do nome dela, e com número. */
const candidatos = (nome: string, clinicaId: string): string[] => {
  const base = enderecoDoNome(nome) || 'clinica';
  const numerados = Array.from({ length: 8 }, (_, i) => `${base}-${i + 2}`);
  const comId = `${base.slice(0, TAMANHO_MAXIMO - clinicaId.length - 1)}-${clinicaId.toLowerCase()}`.replace(/-{2,}/g, '-');
  return [base, ...numerados, comId].map(enderecoValido).filter(Boolean);
};

/**
 * O nome da clínica nos links; sem nome ainda, reserva um a partir do nome da clínica, com "-2",
 * "-3"… quando já está em uso.
 *
 * O nome de partida é o que a clínica usa hoje — o do perfil público, que a equipe muda nas
 * Configurações. `clinicas/{c}.nome` é o do dia em que a clínica entrou na plataforma e não
 * acompanha as mudanças (na clínica nº 1, ainda "La Vie"): só vale quando o perfil não tem nome.
 */
export async function garantirEndereco(db: Firestore, clinicaId: string): Promise<string> {
  const [clinica, perfil] = await Promise.all([
    db.doc(`clinicas/${clinicaId}`).get(),
    db.doc(`clinicas/${clinicaId}/clinic_settings/public_profile`).get(),
  ]);
  const dados = clinica.data();
  if (!dados) throw new ErroDoEndereco(404, 'clinica-nao-encontrada');
  const atual = enderecoValido(dados.endereco);
  if (atual) return atual;

  const doPerfil = typeof perfil.data()?.name === 'string' ? String(perfil.data()?.name).trim() : '';
  const nome = doPerfil || String(dados.nome || '');
  for (const endereco of candidatos(nome, clinicaId)) {
    try {
      return await reservarEndereco(db, clinicaId, endereco, { soSeSemNome: true });
    } catch (erro) {
      if (erro instanceof ErroDoEndereco && erro.codigo === 'em-uso') continue;
      throw erro;
    }
  }
  throw new ErroDoEndereco(409, 'sem-nome-livre');
}

/** Troca o nome da clínica nos links pelo que a admin escolheu. */
export async function trocarEndereco(db: Firestore, clinicaId: string, pedido: unknown): Promise<string> {
  const endereco = typeof pedido === 'string' ? pedido.trim().toLowerCase() : '';
  const motivo = motivoDoEnderecoInvalido(endereco);
  if (motivo) throw new ErroDoEndereco(400, 'invalido', motivo);
  return reservarEndereco(db, clinicaId, endereco);
}

/** Apaga as reservas de uma clínica (quando a clínica inteira é apagada). Devolve quantas. */
export async function apagarEnderecosDaClinica(db: Firestore, clinicaId: string): Promise<number> {
  const reservas = await db.collection(COLECAO_DOS_ENDERECOS).where('clinicaId', '==', clinicaId).get();
  if (reservas.empty) return 0;
  const lote = db.batch();
  reservas.docs.forEach((d) => lote.delete(d.ref));
  await lote.commit();
  return reservas.size;
}

// ==========================================
// DE NOME PARA CLÍNICA (a página que a paciente abre)
// ==========================================

const ACHADO_POR_MS = 10 * 60 * 1000;
const NAO_ACHADO_POR_MS = 60 * 1000;
const MAX_NO_CACHE = 2000;

export interface ResolvedorDeEndereco {
  (endereco: string): Promise<string | null>;
  /** Tira o nome do cache — depois de reservá-lo, para não valer um "não existe" guardado. */
  esquecer(endereco: string): void;
}

/**
 * De qual clínica é o nome do link, ou `null` quando ninguém tem esse nome (ou o servidor está sem
 * banco). Guarda as respostas por alguns minutos: cada página de paciente aberta passaria por aqui.
 */
export function criarResolvedorDeEndereco(
  banco: () => Firestore | null = bancoAdmin,
  agora: () => number = Date.now
): ResolvedorDeEndereco {
  const cache = new Map<string, { ate: number; clinicaId: string | null }>();

  const resolver = (async (endereco: string): Promise<string | null> => {
    const nome = enderecoValido(endereco);
    if (!nome) return null;
    const guardado = cache.get(nome);
    if (guardado && guardado.ate > agora()) return guardado.clinicaId;

    const db = banco();
    if (!db) return null;
    const clinicaId = idDeClinicaValido((await db.doc(`${COLECAO_DOS_ENDERECOS}/${nome}`).get()).data()?.clinicaId) || null;

    if (cache.size >= MAX_NO_CACHE) {
      const maisAntigo = cache.keys().next().value;
      if (maisAntigo !== undefined) cache.delete(maisAntigo);
    }
    cache.set(nome, { ate: agora() + (clinicaId ? ACHADO_POR_MS : NAO_ACHADO_POR_MS), clinicaId });
    return clinicaId;
  }) as ResolvedorDeEndereco;
  resolver.esquecer = (endereco) => void cache.delete(enderecoValido(endereco));
  return resolver;
}

/** O resolvedor do servidor no ar. */
export const clinicaDoEndereco = criarResolvedorDeEndereco();

/**
 * Põe na página o id da clínica do nome do link (`META_DA_CLINICA`), para a página da paciente
 * saber de qual clínica é sem consultar o servidor de novo (`definirClinicaDoLink`).
 */
export function marcarClinicaNoHtml(html: string, clinicaId: string): string {
  const id = idDeClinicaValido(clinicaId);
  if (!id) return html;
  return html.replace(/<\/head>/i, `    <meta name="${META_DA_CLINICA}" content="${id}" />\n  </head>`);
}

// ==========================================
// ROTAS
// ==========================================

export interface OpcoesDoEndereco {
  zulia?: boolean;
  banco?: () => Firestore | null;
  login?: (req: Request) => Promise<LoginDoPainel | null>;
  resolvedor?: ResolvedorDeEndereco;
}

export function criarRotasDoEndereco(opcoes: OpcoesDoEndereco = {}): Router {
  const zulia = opcoes.zulia ?? ehZulia;
  const banco = opcoes.banco ?? bancoAdmin;
  const verificar = opcoes.login ?? loginDoPedido;
  const resolvedor = opcoes.resolvedor ?? clinicaDoEndereco;

  const rotas = express.Router();
  rotas.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  rotas.use(express.json({ limit: '4kb' }));

  /** O login (com clínica) e o banco, ou `null` com a resposta já dada. */
  const preparar = async (req: Request, res: Response, soAdmin: boolean) => {
    if (!zulia) {
      res.status(404).json({ erro: 'so-na-plataforma' });
      return null;
    }
    const db = banco();
    if (!db) {
      res.status(503).json({ erro: 'servidor-nao-configurado' });
      return null;
    }
    let login: LoginDoPainel | null = null;
    try {
      login = await verificar(req);
    } catch (e) {
      console.warn('[endereco] não foi possível conferir o login:', e);
    }
    if (!login) {
      res.status(401).json({ erro: 'login' });
      return null;
    }
    if (!login.clinicaId) {
      res.status(403).json({ erro: 'sem-clinica' });
      return null;
    }
    if (soAdmin && login.papel !== 'admin') {
      res.status(403).json({ erro: 'so-admin' });
      return null;
    }
    return { db, clinicaId: login.clinicaId };
  };

  const responder = async (res: Response, fazer: () => Promise<string>) => {
    try {
      const endereco = await fazer();
      resolvedor.esquecer(endereco);
      res.json({ endereco });
    } catch (erro) {
      if (erro instanceof ErroDoEndereco) {
        res.status(erro.status).json({ erro: erro.codigo, ...(erro.motivo ? { motivo: erro.motivo } : {}) });
        return;
      }
      console.error('[endereco]', erro);
      res.status(500).json({ erro: 'falha' });
    }
  };

  rotas.post('/garantir', async (req, res) => {
    const p = await preparar(req, res, false);
    if (p) await responder(res, () => garantirEndereco(p.db, p.clinicaId));
  });

  rotas.post('/trocar', async (req, res) => {
    const p = await preparar(req, res, true);
    if (p) await responder(res, () => trocarEndereco(p.db, p.clinicaId, req.body?.endereco));
  });

  return rotas;
}
