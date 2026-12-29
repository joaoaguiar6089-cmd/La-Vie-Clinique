import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Download, Loader2, MessageCircle, PencilLine, ShieldCheck } from 'lucide-react';
import type { ClinicProfile, DocumentoDaClinica } from '../../types';
import { definirClinicaDoLink } from '../../lib/estadoDaClinica';
import { getClinicProfileOnce } from '../../services/databaseService';
import {
  abrirDocumentoPublico,
  aceitarDocumentoPublico,
  ErroDoDocumento,
  mensagemParaACliente,
  pedirCorrecaoDoDocumento,
  type Identidade,
  type ProvaPublica,
} from '../../services/documentoPublicoApi';
import { codigoLegivel } from '../../utils/documentosDaClinica';
import { formatarTelefone, formatCpf, formatDateOnly } from '../../utils/formatters';
import { chaveDeNome } from '../../utils/templateMatching';
import { buildWhatsAppUrl } from '../../utils/whatsapp';
import { ClinicLogo } from '../ClinicLogo';
import { ProvedorDaMarcaDosDocumentos } from '../documentos/MarcaDosDocumentos';
import { dataHoraDaProva } from './DocumentoPrintable';
import { JanelaDoDocumento } from './JanelaDoDocumento';
import { QuadroDeAssinatura } from './QuadroDeAssinatura';
import { TextoDoDocumento } from './TextoDoDocumento';

type Tela =
  | { nome: 'carregando' }
  | { nome: 'erro'; mensagem: string; podeTentar?: boolean }
  | { nome: 'confirmar' }
  | { nome: 'documento'; documento: DocumentoDaClinica; prova?: ProvaPublica };

const campo =
  'w-full h-[52px] px-4 text-[16px] rounded-xl bg-white border border-ink/20 text-ink focus:outline-hidden focus:border-brand';
const botaoPreto =
  'w-full min-h-[52px] px-5 rounded-xl bg-ink text-white text-[16px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50';
const botaoClaro =
  'w-full min-h-[52px] px-5 rounded-xl bg-white border border-ink/20 text-ink text-[16px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50';

const Erro: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="flex items-start gap-2 p-3.5 rounded-xl bg-danger-bg text-danger text-[14px] leading-snug">
    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
    <span>{children}</span>
  </div>
);

/**
 * A página que a cliente abre pelo link `?documento=<id>`, sem login: confirma CPF e nascimento, lê,
 * confere os dados dela e aceita ou pede correção. Tudo pelo servidor (`server/documentos.ts`); a
 * página não lê o documento do banco e não guarda nada no aparelho.
 */
export const PublicDocumentEntry: React.FC = () => {
  const [clinicaConhecida] = useState(() => definirClinicaDoLink(window.location.search));
  const [id] = useState(() => new URLSearchParams(window.location.search).get('documento') || '');
  const [tela, setTela] = useState<Tela>({ nome: 'carregando' });
  const [perfil, setPerfil] = useState<ClinicProfile | null>(null);
  /** O CPF e o nascimento que ela confirmou, só na memória: cada passo é conferido de novo no servidor. */
  const [quem, setQuem] = useState<Identidade | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    if (!clinicaConhecida) {
      setTela({ nome: 'erro', mensagem: 'Este link está incompleto. Peça um novo link à clínica.' });
      return;
    }
    // A marca da clínica é enfeite: sem ela a página abre do mesmo jeito.
    void getClinicProfileOnce().then(setPerfil).catch(() => {});
    let vivo = true;
    setTela({ nome: 'carregando' });
    abrirDocumentoPublico(id)
      .then(() => vivo && setTela({ nome: 'confirmar' }))
      .catch((e) => {
        if (!vivo) return;
        const definitivo = e instanceof ErroDoDocumento && (e.status === 404 || e.status === 410);
        setTela({ nome: 'erro', mensagem: mensagemParaACliente(e), podeTentar: !definitivo });
      });
    return () => {
      vivo = false;
    };
  }, [clinicaConhecida, id, tentativa]);

  useEffect(() => {
    if (tela.nome === 'documento') window.scrollTo({ top: 0 });
  }, [tela.nome]);

  const confirmar = async (identidade: Identidade) => {
    const aberto = await abrirDocumentoPublico(id, identidade);
    if (!aberto.documento) throw new ErroDoDocumento('identidade', 403);
    setQuem(identidade);
    setTela({ nome: 'documento', documento: aberto.documento, prova: aberto.prova });
  };

  const nomeDaClinica = (tela.nome === 'documento' && tela.documento.clinica?.name) || perfil?.name || '';
  return (
    <ProvedorDaMarcaDosDocumentos perfil={perfil}>
      <div className="min-h-screen bg-surface text-ink">
        <div className="max-w-2xl mx-auto px-5 py-7 sm:py-10">
          {(perfil || nomeDaClinica) && (
            <header className="flex items-center gap-3 mb-7">
              <ClinicLogo
                clinic={{ name: nomeDaClinica, logoUrl: perfil?.logoUrl }}
                className="w-11 h-11 rounded-lg shrink-0"
                monogramClassName="bg-ink text-brand-light font-serif-luxury text-[17px]"
              />
              <p className="font-serif-luxury text-[19px] leading-tight min-w-0">{nomeDaClinica}</p>
            </header>
          )}
          {tela.nome === 'carregando' && (
            <div className="py-24 flex justify-center" role="status" aria-label="Abrindo o documento">
              <Loader2 className="w-8 h-8 text-brand animate-spin" />
            </div>
          )}
          {tela.nome === 'erro' && (
            <div className="rounded-[20px] bg-white border border-ink/10 p-7 text-center">
              <AlertCircle className="w-8 h-8 text-brand mx-auto mb-3" />
              <p className="text-[16px] leading-relaxed">{tela.mensagem}</p>
              {tela.podeTentar && (
                <button type="button" onClick={() => setTentativa((n) => n + 1)} className={`${botaoClaro} mt-5`}>
                  Tentar novamente
                </button>
              )}
              <FalarComAClinica perfil={perfil} />
            </div>
          )}
          {tela.nome === 'confirmar' && <Confirmar onConfirmar={confirmar} perfil={perfil} />}
          {tela.nome === 'documento' && quem && (
            <Documento
              documento={tela.documento}
              prova={tela.prova}
              quem={quem}
              perfil={perfil}
              onMudou={(documento, prova) => {
                setTela({ nome: 'documento', documento, prova });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}
        </div>
      </div>
    </ProvedorDaMarcaDosDocumentos>
  );
};

const FalarComAClinica: React.FC<{ perfil: ClinicProfile | null; titulo?: string }> = ({ perfil, titulo }) => {
  if (!perfil?.phone) return null;
  const url = buildWhatsAppUrl(perfil.phone, titulo ? `Olá! É sobre o documento “${titulo}”.` : 'Olá! É sobre um documento que recebi por link.');
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-4 min-h-[44px] inline-flex items-center justify-center gap-2 text-[15px] font-semibold text-info"
    >
      <MessageCircle className="w-4 h-4" />
      Falar com a clínica
    </a>
  );
};

const Confirmar: React.FC<{ perfil: ClinicProfile | null; onConfirmar: (quem: Identidade) => Promise<void> }> = ({ perfil, onConfirmar }) => {
  const [cpf, setCpf] = useState('');
  const [nascimento, setNascimento] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    const digitos = cpf.replace(/\D/g, '');
    if (digitos.length !== 11) return setErro('Digite os 11 números do CPF.');
    if (!nascimento) return setErro('Informe a data de nascimento.');
    setErro('');
    setEnviando(true);
    try {
      await onConfirmar({ cpf: digitos, nascimento });
    } catch (err) {
      setErro(mensagemParaACliente(err));
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} noValidate className="rounded-[20px] bg-white border border-ink/10 p-6 sm:p-8 max-w-md mx-auto flex flex-col gap-4">
      <div className="text-center">
        <ShieldCheck className="w-9 h-9 text-brand mx-auto mb-3" />
        <h1 className="font-serif-luxury text-[24px] leading-tight">Confirme que é você</h1>
        <p className="text-[15px] text-ink-soft mt-2 leading-relaxed">
          A clínica preparou um documento para você. Ele tem os seus dados, por isso só abre com o seu CPF e a sua data de nascimento.
        </p>
      </div>
      <div>
        <label htmlFor="doc-cpf" className="block text-[14px] font-semibold mb-1.5">
          CPF
        </label>
        <input
          id="doc-cpf"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={cpf}
          onChange={(e) => setCpf(formatCpf(e.target.value))}
          placeholder="000.000.000-00"
          className={`${campo} tabular-nums`}
        />
      </div>
      <div>
        <label htmlFor="doc-nascimento" className="block text-[14px] font-semibold mb-1.5">
          Data de nascimento
        </label>
        <input id="doc-nascimento" type="date" value={nascimento} onChange={(e) => setNascimento(e.target.value)} className={campo} />
      </div>
      {erro && <Erro>{erro}</Erro>}
      <button type="submit" disabled={enviando} className={botaoPreto}>
        {enviando && <Loader2 className="w-4 h-4 animate-spin" />}
        Abrir o documento
      </button>
      <div className="text-center">
        <FalarComAClinica perfil={perfil} />
      </div>
    </form>
  );
};

const Documento: React.FC<{
  documento: DocumentoDaClinica;
  prova?: ProvaPublica;
  quem: Identidade;
  perfil: ClinicProfile | null;
  onMudou: (documento: DocumentoDaClinica, prova?: ProvaPublica) => void;
}> = ({ documento: d, prova, quem, perfil, onMudou }) => {
  const [aceito, setAceito] = useState(false);
  const [nome, setNome] = useState('');
  const [assinatura, setAssinatura] = useState('');
  const [corrigindo, setCorrigindo] = useState(false);
  const [correcao, setCorrecao] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState<'' | 'aceite' | 'correcao'>('');
  const [vendoPdf, setVendoPdf] = useState(false);
  const cliente = d.cliente;
  const aguarda = d.situacao === 'enviado' && d.nivel !== 'papel';
  const reforcado = d.nivel === 'reforcado';

  useEffect(() => setErro(''), [aceito, nome, assinatura, correcao]);

  const aceitar = async () => {
    if (!aceito) return setErro('Marque que leu e aceita o documento.');
    if (reforcado && chaveDeNome(nome) !== chaveDeNome(cliente?.nome)) {
      return setErro(`Digite o seu nome completo como está no documento: ${cliente?.nome}.`);
    }
    if (reforcado && !assinatura) return setErro('Assine no quadro antes de aceitar.');
    setErro('');
    setEnviando('aceite');
    try {
      const r = await aceitarDocumentoPublico(d.id, quem, {
        codigo: d.codigo || '',
        aceito: true,
        ...(reforcado ? { nome, assinatura } : {}),
      });
      onMudou(r.documento, r.prova);
    } catch (e) {
      setErro(mensagemParaACliente(e));
    } finally {
      setEnviando('');
    }
  };

  const pedirCorrecao = async () => {
    if (!correcao.trim()) return setErro('Escreva o que precisa ser corrigido.');
    setErro('');
    setEnviando('correcao');
    try {
      const r = await pedirCorrecaoDoDocumento(d.id, quem, correcao);
      onMudou(r.documento);
    } catch (e) {
      setErro(mensagemParaACliente(e));
    } finally {
      setEnviando('');
    }
  };

  const dados: [string, string | undefined][] = [
    ['Nome', cliente?.nome],
    ['CPF', cliente?.cpf ? formatCpf(cliente.cpf) : undefined],
    ['Nascimento', formatDateOnly(cliente?.dataNascimento)],
    ['Endereço', cliente?.endereco],
    ['Telefone', formatarTelefone(cliente?.contato)],
  ];

  return (
    <div className="flex flex-col gap-5">
      {d.situacao === 'aceito' && (
        <div role="status" className="rounded-[20px] bg-ok-bg border border-ok-line p-5 text-ok">
          <p className="flex items-start gap-2.5 text-[17px] font-semibold leading-snug">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            {d.aceitoComo === 'papel' ? 'Documento assinado no papel' : 'Documento aceito'}
          </p>
          <p className="text-[15px] mt-1.5 leading-relaxed">
            {dataHoraDaProva(d.aceitoEm)}. Baixe o PDF e guarde a sua cópia: ele leva o registro do aceite.
          </p>
          <button type="button" onClick={() => setVendoPdf(true)} className={`${botaoPreto} mt-4`}>
            <Download className="w-4 h-4" />
            Ver e baixar o PDF
          </button>
        </div>
      )}
      {d.situacao === 'correcao' && (
        <div role="status" className="rounded-[20px] bg-warn-bg border border-warn-line p-5 text-warn">
          <p className="flex items-start gap-2.5 text-[17px] font-semibold leading-snug">
            <Clock className="w-5 h-5 shrink-0 mt-0.5" />
            Pedido de correção enviado
          </p>
          <p className="text-[15px] mt-1.5 leading-relaxed">
            Você pediu: “{d.pedidoDeCorrecao?.texto}”. A clínica vai corrigir e mandar um link novo. Este não precisa mais de resposta.
          </p>
          <FalarComAClinica perfil={perfil} titulo={d.titulo} />
        </div>
      )}
      {d.situacao === 'enviado' && d.nivel === 'papel' && (
        <div className="rounded-[20px] bg-white border border-ink/10 p-5 text-[15px] leading-relaxed">
          Este documento é assinado no papel, na clínica. Aqui você pode ler o texto antes.
        </div>
      )}

      <div>
        <h1 className="font-serif-luxury text-[27px] leading-tight">{d.titulo}</h1>
        {aguarda && (
          <p className="text-[15px] text-ink-soft mt-2 leading-relaxed">
            Confira os seus dados, leia até o fim e, embaixo, aceite ou peça uma correção.
          </p>
        )}
      </div>

      <section aria-label="Seus dados" className="rounded-[20px] bg-white border border-ink/10 p-5">
        <h2 className="font-sans text-[15px] font-semibold mb-3">Seus dados neste documento</h2>
        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3">
          {dados
            .filter(([, valor]) => valor)
            .map(([rotulo, valor]) => (
              <div key={rotulo}>
                <dt className="text-[13px] text-ink-soft">{rotulo}</dt>
                <dd className="text-[16px] break-words">{valor}</dd>
              </div>
            ))}
        </dl>
      </section>

      <section aria-label="Texto do documento" className="rounded-[20px] bg-white border border-ink/10 p-5 sm:p-7">
        <TextoDoDocumento texto={d.texto || ''} className="text-[16px]" />
      </section>

      {aguarda && !corrigindo && (
        <section aria-label="Aceite" className="rounded-[20px] bg-white border border-ink/10 p-5 sm:p-7 flex flex-col gap-4">
          <h2 className="font-serif-luxury text-[22px] leading-tight">Está tudo certo?</h2>
          <label className="flex items-start gap-3 text-[16px] leading-snug cursor-pointer">
            <input type="checkbox" checked={aceito} onChange={(e) => setAceito(e.target.checked)} className="w-6 h-6 mt-px shrink-0 accent-[#1A1A1A]" />
            <span>Li o documento inteiro, confirmo que os meus dados estão certos e aceito o que está escrito.</span>
          </label>
          {reforcado && (
            <>
              <div>
                <label htmlFor="doc-nome" className="block text-[14px] font-semibold mb-1.5">
                  Digite o seu nome completo
                </label>
                <input id="doc-nome" type="text" autoComplete="off" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={cliente?.nome} className={campo} />
              </div>
              <QuadroDeAssinatura onMudar={setAssinatura} />
            </>
          )}
          {erro && <Erro>{erro}</Erro>}
          <button type="button" onClick={aceitar} disabled={!!enviando} className={botaoPreto}>
            {enviando === 'aceite' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
            Aceitar o documento
          </button>
          <button
            type="button"
            onClick={() => {
              setErro('');
              setCorrigindo(true);
            }}
            disabled={!!enviando}
            className={botaoClaro}
          >
            <PencilLine className="w-4 h-4" />
            Pedir uma correção
          </button>
          <p className="text-[13px] text-ink-soft leading-relaxed">
            Ao aceitar, ficam registrados a data, a hora, o endereço de internet (IP), o aparelho usado e o código que identifica este texto. É o que prova
            que foi você quem aceitou, e este texto exato.
          </p>
        </section>
      )}

      {aguarda && corrigindo && (
        <section aria-label="Pedir correção" className="rounded-[20px] bg-white border border-ink/10 p-5 sm:p-7 flex flex-col gap-4">
          <div>
            <h2 className="font-serif-luxury text-[22px] leading-tight">O que precisa ser corrigido?</h2>
            <p className="text-[15px] text-ink-soft mt-1.5 leading-relaxed">A clínica recebe o pedido, corrige e manda um link novo.</p>
          </div>
          <textarea
            aria-label="O que precisa ser corrigido"
            value={correcao}
            onChange={(e) => setCorrecao(e.target.value)}
            rows={4}
            maxLength={1000}
            autoFocus
            placeholder="Por exemplo: meu endereço mudou para…"
            className="w-full p-4 text-[16px] rounded-xl bg-white border border-ink/20 focus:outline-hidden focus:border-brand"
          />
          {erro && <Erro>{erro}</Erro>}
          <button type="button" onClick={pedirCorrecao} disabled={!!enviando} className={botaoPreto}>
            {enviando === 'correcao' && <Loader2 className="w-4 h-4 animate-spin" />}
            Enviar pedido de correção
          </button>
          <button
            type="button"
            onClick={() => {
              setErro('');
              setCorrigindo(false);
            }}
            disabled={!!enviando}
            className={botaoClaro}
          >
            Voltar
          </button>
        </section>
      )}

      <p className="text-[12px] text-ink-soft leading-relaxed break-all">Código deste texto: {codigoLegivel(d.codigo)}</p>

      <JanelaDoDocumento documento={vendoPdf ? d : null} prova={prova} onClose={() => setVendoPdf(false)} />
    </div>
  );
};
