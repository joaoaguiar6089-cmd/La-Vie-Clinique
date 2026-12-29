import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Loader2 } from 'lucide-react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { lerHistorico } from '../../services/historico';
import {
  ROTULO_DA_AREA,
  UID_DA_CLIENTE,
  diaDoRegistro,
  filtrarHistorico,
  type AreaDoHistorico,
  type RegistroDoHistorico,
} from '../../utils/historico';
import { hojeISO } from '../../utils/attendances';
import { AvisoTinta, BotaoPilula, CampoDeBusca, Chip } from '../common/Tinta';
import { ListaSuspensa } from '../common/ListaSuspensa';
import { SkeletonLinhas } from '../common/Skeleton';

/**
 * Ajustes → Histórico: quem mudou o quê, e quando. Só a administradora abre, e ninguém edita nem
 * apaga — nem por aqui, nem por fora: a regra do banco recusa (`zulia/firestore.rules`, `audit_log`).
 *
 * Os registros vêm de cem em cem, do mais novo para o mais antigo, e os filtros valem para o que já
 * chegou. Por isso o botão do fim diz até que dia a lista foi: "nada encontrado" sem isso pareceria
 * "nunca aconteceu".
 */

const AREAS = Object.keys(ROTULO_DA_AREA) as AreaDoHistorico[];

const diaPorExtenso = (dia: string): string => {
  const texto = new Date(`${dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return dia === hojeISO() ? `Hoje, ${texto}` : texto;
};

const horaDe = (iso: string): string => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** O que a cliente fez pelo link não tem login: o registro diz que foi ela. */
const autorDe = (r: RegistroDoHistorico): string => (r.porUid === UID_DA_CLIENTE ? 'Cliente, pelo link' : r.porNome || 'Sem nome');

export const SecaoHistorico: React.FC<{ onAbrirPaciente?: (pacienteId: string) => void }> = ({ onAbrirPaciente }) => {
  const [registros, setRegistros] = useState<RegistroDoHistorico[]>([]);
  const [proxima, setProxima] = useState<QueryDocumentSnapshot | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [area, setArea] = useState<AreaDoHistorico | null>(null);
  const [autor, setAutor] = useState('');
  const [busca, setBusca] = useState('');

  const carregar = async (depoisDe: QueryDocumentSnapshot | null) => {
    setCarregando(true);
    setErro(null);
    try {
      const pagina = await lerHistorico(depoisDe);
      setRegistros((atuais) => (depoisDe ? [...atuais, ...pagina.registros] : pagina.registros));
      setProxima(pagina.proxima);
    } catch (e) {
      console.error('Histórico de alterações:', e);
      setErro('Não foi possível ler o histórico agora. Confira a internet e tente de novo.');
    } finally {
      setCarregando(false);
    }
  };
  useEffect(() => void carregar(null), []);

  const autores = useMemo(() => {
    const porUid = new Map<string, string>();
    registros.forEach((r) => porUid.has(r.porUid) || porUid.set(r.porUid, autorDe(r)));
    return [...porUid].map(([valor, rotulo]) => ({ valor, rotulo })).sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  }, [registros]);

  const filtrados = useMemo(
    () => filtrarHistorico(registros, { area, porUid: autor || null, busca }),
    [registros, area, autor, busca]
  );
  const porDia = useMemo(() => {
    const dias = new Map<string, RegistroDoHistorico[]>();
    filtrados.forEach((r) => {
      const dia = diaDoRegistro(r.em);
      dias.set(dia, [...(dias.get(dia) || []), r]);
    });
    return [...dias];
  }, [filtrados]);

  const maisAntigo = registros[registros.length - 1];
  const filtrando = !!area || !!autor || !!busca.trim();

  return (
    <div className="space-y-5 max-w-3xl">
      <p className="text-[14px] text-ink-soft">
        Cadastros, agenda, orçamentos, recibos, ajustes e acessos da equipe. Ninguém edita nem apaga estes registros. Das fichas
        de saúde aparece só que foram enviadas ou excluídas, nunca o conteúdo.
      </p>

      <div className="space-y-3">
        <div className="grid sm:grid-cols-[minmax(0,1fr)_240px] gap-3">
          <CampoDeBusca valor={busca} onMudar={setBusca} placeholder="Paciente, orçamento, recibo…" />
          <ListaSuspensa
            rotuloAcessivel="Quem mudou"
            valor={autor}
            onMudar={setAutor}
            placeholder="Todas as pessoas"
            opcoes={[{ valor: '', rotulo: 'Todas as pessoas' }, ...autores]}
          />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Área">
          <Chip ativo={!area} onClick={() => setArea(null)}>
            Tudo
          </Chip>
          {AREAS.map((a) => (
            <Chip key={a} ativo={area === a} onClick={() => setArea(area === a ? null : a)}>
              {ROTULO_DA_AREA[a]}
            </Chip>
          ))}
        </div>
      </div>

      {erro && (
        <AvisoTinta tom="erro" icone={AlertTriangle}>
          {erro}
        </AvisoTinta>
      )}

      {carregando && registros.length === 0 ? (
        <SkeletonLinhas linhas={5} />
      ) : filtrados.length === 0 && !erro ? (
        <div className="rounded-2xl bg-card border border-line px-5 py-10 text-center">
          <p className="text-[16px] font-semibold text-ink">
            {filtrando ? 'Nada encontrado com esses filtros.' : 'Nenhuma alteração registrada ainda.'}
          </p>
          <p className="text-[14px] text-ink-soft mt-1">
            {filtrando
              ? proxima && maisAntigo
                ? `A busca foi até ${new Date(maisAntigo.em).toLocaleDateString('pt-BR')}. Dá para continuar nos mais antigos.`
                : 'A busca olhou o histórico inteiro.'
              : 'O que a equipe mudar daqui em diante aparece aqui.'}
          </p>
        </div>
      ) : (
        porDia.map(([dia, doDia]) => (
          <section key={dia} className="space-y-2">
            <h3 className="px-1 text-[13px] font-semibold text-ink-soft font-sans first-letter:uppercase">{diaPorExtenso(dia)}</h3>
            <ul className="rounded-2xl bg-card border border-line divide-y divide-line-soft">
              {doDia.map((r) => {
                const comValores = (r.mudancas || []).filter((m) => m.de !== undefined || m.para !== undefined);
                return (
                  <li key={r.id} className="px-4 py-3 flex gap-3">
                    <span className="w-11 shrink-0 pt-px text-[13px] font-semibold text-ink-soft tabular-nums">{horaDe(r.em)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] text-ink leading-snug">{r.resumo}</p>
                      <p className="mt-0.5 text-[13px] text-ink-soft">
                        {autorDe(r)} · {ROTULO_DA_AREA[r.area] || r.area}
                        {onAbrirPaciente && r.pacienteId && (
                          <>
                            {' · '}
                            <button
                              type="button"
                              onClick={() => onAbrirPaciente(r.pacienteId!)}
                              className="font-semibold text-ink underline underline-offset-2 hover:no-underline"
                            >
                              Abrir cadastro
                            </button>
                          </>
                        )}
                      </p>
                      {comValores.length > 0 && (
                        <dl className="mt-2 space-y-1">
                          {comValores.map((m, i) => (
                            <div key={`${m.campo}-${i}`} className="text-[13px] leading-snug">
                              <dt className="inline text-ink-soft">{m.campo}: </dt>
                              <dd className="inline text-ink">
                                {m.de ?? '—'} <ArrowRight className="inline w-3 h-3 text-muted" aria-label="para" />{' '}
                                <strong className="font-semibold">{m.para ?? '—'}</strong>
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {proxima && (
        <BotaoPilula
          tom="contorno"
          icone={carregando ? Loader2 : undefined}
          onClick={() => void carregar(proxima)}
          disabled={carregando}
        >
          {carregando ? 'Carregando…' : 'Ver registros mais antigos'}
        </BotaoPilula>
      )}
    </div>
  );
};
