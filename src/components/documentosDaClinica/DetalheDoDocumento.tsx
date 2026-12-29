import React, { useEffect, useState } from 'react';
import { Ban, CheckCircle2, ChevronRight, Copy, FileText, Loader2, MessageCircle, Paperclip, PencilLine, Printer, ShieldAlert, X } from 'lucide-react';
import type { ArquivoAssinado, ClinicProfile, DocumentoDaClinica, ProvaDoAceite } from '../../types';
import { auth } from '../../lib/firebase';
import {
  COMPROVANTE_TIPOS_ACEITOS,
  enviarDocumentoAssinado,
  problemaNoArquivoDeComprovante,
  urlDoArquivo,
  type AssinadoEnviado,
} from '../../services/comprovantes';
import {
  cancelarDocumento,
  linkDoDocumento,
  mensagemDoErroDoDocumento,
  provaDoAceite,
  registrarPapelAssinado,
  salvarRascunho,
  textoConfere,
} from '../../services/documentosDaClinica';
import { primeiroNomeDe } from '../../utils/agendamentoLink';
import {
  aparelhoLegivel,
  codigoLegivel,
  hojeNaClinica,
  NIVEIS_DO_ACEITE,
  novaVersaoDe,
  podeAnexarAssinado,
  podeCancelar,
  podeCorrigir,
  situacaoLegivel,
  temLinkParaACliente,
} from '../../utils/documentosDaClinica';
import { montarMensagem } from '../../utils/mensagensDoWhatsApp';
import { buildWhatsAppUrl } from '../../utils/whatsapp';
import { dataCurta } from '../documentos/estiloA4';
import { ConfirmDialog, type ConfirmRequest } from '../ConfirmDialog';
import { SidePanel } from '../common/SidePanel';
import { AvisoTinta, BotaoPilula, BotaoPrincipal, CampoTinta, INPUT_TINTA, Selo } from '../common/Tinta';
import { dataHoraDaProva } from './DocumentoPrintable';
import { JanelaDoDocumento } from './JanelaDoDocumento';
import { SELO_DA_SITUACAO } from './seloDaSituacao';
import { TextoDoDocumento } from './TextoDoDocumento';

/**
 * Um documento já enviado: em que pé está, o link para mandar, o PDF e, quando há, a prova do aceite.
 * O texto não muda mais aqui; para corrigir, faz-se a próxima versão.
 */
export const DetalheDoDocumento: React.FC<{
  documento: DocumentoDaClinica | null;
  /** Todos, para mostrar as outras versões. */
  documentos: DocumentoDaClinica[];
  clinic: ClinicProfile;
  /** O telefone de hoje no cadastro, que pode ser mais novo que o do documento. */
  contato?: string;
  /** No arquivo: só ler e baixar. */
  somenteLeitura?: boolean;
  onAbrirVersao: (d: DocumentoDaClinica) => void;
  onFechar: () => void;
}> = ({ documento, ...resto }) => (documento ? <Detalhe key={documento.id} documento={documento} {...resto} /> : null);

const Detalhe: React.FC<{
  documento: DocumentoDaClinica;
  documentos: DocumentoDaClinica[];
  clinic: ClinicProfile;
  contato?: string;
  /** No arquivo: só ler e baixar. */
  somenteLeitura?: boolean;
  onAbrirVersao: (d: DocumentoDaClinica) => void;
  onFechar: () => void;
}> = ({ documento: d, documentos, clinic, contato, somenteLeitura, onAbrirVersao, onFechar }) => {
  const [prova, setProva] = useState<ProvaDoAceite | null>(null);
  const [erroDaProva, setErroDaProva] = useState('');
  const [confere, setConfere] = useState<boolean | null>(null);
  const [vendoPdf, setVendoPdf] = useState(false);
  const [anexando, setAnexando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [gravado, setGravado] = useState(0);
  const [erro, setErro] = useState('');
  const [confirmacao, setConfirmacao] = useState<ConfirmRequest | null>(null);

  const aceito = d.situacao === 'aceito';
  const papel = d.nivel === 'papel';

  useEffect(() => {
    if (!aceito) return;
    let vivo = true;
    provaDoAceite(d.id)
      .then((p) => {
        if (!vivo) return;
        setProva(p);
        if (!p) setErroDaProva('O registro do aceite não foi encontrado. Avise o suporte.');
      })
      .catch((e) => vivo && setErroDaProva(mensagemDoErroDoDocumento(e)));
    return () => {
      vivo = false;
    };
  }, [aceito, d.id]);

  // A conta do código é refeita aqui, sobre o texto que está no banco agora.
  useEffect(() => {
    let vivo = true;
    textoConfere(d).then((r) => vivo && setConfere(r)).catch(() => {});
    return () => {
      vivo = false;
    };
  }, [d.texto, d.titulo, d.versao, d.codigo]);

  const link = linkDoDocumento(clinic, d.id);
  const mensagem = montarMensagem('documento', clinic, {
    nome: primeiroNomeDe(d.pacienteNome),
    documento: d.titulo,
    clinica: clinic.name || '',
    link,
  });
  const urlDoWhatsApp = buildWhatsAppUrl(contato, mensagem);
  const versoes = documentos
    .filter((o) => o.id !== d.id && (o.versaoAnteriorId === d.id || o.id === d.versaoAnteriorId || o.id === d.substituidoPor))
    .sort((a, b) => b.versao - a.versao);
  const proximaEmRascunho = documentos.find((o) => o.versaoAnteriorId === d.id && o.situacao === 'rascunho');

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setErro('Não deu para copiar. Toque e segure o link para copiar.');
    }
  };

  const fazerNovaVersao = async () => {
    if (proximaEmRascunho) return onAbrirVersao(proximaEmRascunho);
    setOcupado(true);
    setErro('');
    try {
      const nova = novaVersaoDe(d, crypto.randomUUID(), new Date().toISOString(), auth.currentUser?.uid);
      await salvarRascunho(nova);
      onAbrirVersao(nova);
    } catch (e) {
      setErro(mensagemDoErroDoDocumento(e));
      setOcupado(false);
    }
  };

  const pedirCancelamento = () =>
    setConfirmacao({
      titulo: 'Cancelar este documento?',
      mensagem: papel ? 'Ele fica guardado como cancelado.' : 'O link deixa de abrir para a cliente. O documento fica guardado como cancelado.',
      textoConfirmar: 'Cancelar o documento',
      textoCancelar: 'Voltar',
      onConfirmar: async () => {
        setOcupado(true);
        setErro('');
        try {
          await cancelarDocumento(d.id);
        } catch (e) {
          setErro(mensagemDoErroDoDocumento(e));
        } finally {
          setOcupado(false);
        }
      },
    });

  return (
    <>
      <SidePanel
        aberto
        onFechar={onFechar}
        titulo={d.titulo}
        sobretitulo="Documentos"
        subtitulo={d.pacienteNome}
        largura="larga"
        bloqueado={ocupado}
        gravado={gravado}
      >
        <div className="px-5 sm:px-8 py-5 flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Selo className={SELO_DA_SITUACAO[d.situacao]}>{situacaoLegivel(d)}</Selo>
            <span className="text-[14px] text-ink-soft">
              Versão {d.versao} · aceite {NIVEIS_DO_ACEITE[d.nivel].rotulo.toLowerCase()}
            </span>
          </div>

          {erro && <AvisoTinta tom="erro">{erro}</AvisoTinta>}
          {confere === false && (
            <AvisoTinta tom="erro" icone={ShieldAlert}>
              O texto guardado não confere com o código do envio. Não use este documento e avise o suporte.
            </AvisoTinta>
          )}

          {d.situacao === 'correcao' && d.pedidoDeCorrecao && (
            <div className="rounded-2xl bg-warn-bg border border-warn-line p-4 text-warn">
              <p className="text-[15px] font-semibold">Ela pediu uma correção em {dataCurta(d.pedidoDeCorrecao.em)}</p>
              <p className="text-[16px] mt-1.5 leading-relaxed whitespace-pre-wrap break-words">“{d.pedidoDeCorrecao.texto}”</p>
            </div>
          )}

          {!somenteLeitura && temLinkParaACliente(d) && d.situacao === 'enviado' && (
            <section aria-label="Enviar para a cliente" className="flex flex-col gap-3">
              {urlDoWhatsApp ? (
                <a
                  href={urlDoWhatsApp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[56px] rounded-2xl bg-ink text-white text-[16px] font-semibold flex items-center justify-center gap-2"
                >
                  <MessageCircle className="w-5 h-5" />
                  Enviar pelo WhatsApp
                </a>
              ) : (
                <AvisoTinta tom="alerta">O cadastro dela está sem WhatsApp. Copie o link e mande por outro caminho.</AvisoTinta>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  aria-label="Link do documento"
                  value={link}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-line-soft text-[14px] text-ink-soft"
                />
                <BotaoPilula tom="contorno" icone={copiado ? CheckCircle2 : Copy} onClick={copiar}>
                  {copiado ? 'Copiado' : 'Copiar'}
                </BotaoPilula>
              </div>
              <p className="text-[14px] text-ink-soft leading-relaxed">
                O link abre com o CPF e a data de nascimento dela. Depois do aceite, ela baixa o PDF no mesmo link.
              </p>
            </section>
          )}

          {aceito && <Prova documento={d} prova={prova} erro={erroDaProva} confere={confere} />}

          {anexando ? (
            <AnexarAssinado
              documento={d}
              onRegistrado={() => {
                setAnexando(false);
                setGravado((n) => n + 1);
              }}
              onFechar={() => setAnexando(false)}
            />
          ) : (
            <div className="flex flex-wrap gap-2.5">
              <BotaoPilula tom="contorno" icone={papel && !aceito ? Printer : FileText} onClick={() => setVendoPdf(true)} disabled={aceito && !prova && !erroDaProva}>
                {papel && !aceito ? 'Abrir para imprimir' : 'Ver o PDF'}
              </BotaoPilula>
              {!somenteLeitura && podeAnexarAssinado(d) && (
                <BotaoPilula tom={papel ? 'preto' : 'contorno'} icone={Paperclip} onClick={() => setAnexando(true)}>
                  Anexar assinado
                </BotaoPilula>
              )}
              {!somenteLeitura && podeCorrigir(d) && (
                <BotaoPilula tom={d.situacao === 'correcao' ? 'preto' : 'contorno'} icone={PencilLine} onClick={fazerNovaVersao} disabled={ocupado}>
                  {proximaEmRascunho ? `Abrir a versão ${proximaEmRascunho.versao}` : d.situacao === 'correcao' ? 'Fazer a correção' : 'Corrigir em nova versão'}
                </BotaoPilula>
              )}
            </div>
          )}

          <section aria-label="Texto do documento" className="rounded-2xl bg-white border border-ink/10 p-5 sm:p-7">
            <h2 className="font-serif-luxury text-[24px] leading-tight mb-4">{d.titulo}</h2>
            <TextoDoDocumento texto={d.texto || ''} />
          </section>

          {versoes.length > 0 && (
            <section aria-label="Outras versões">
              <h3 className="font-sans text-[16px] font-semibold text-ink mb-2">Outras versões</h3>
              <ul className="flex flex-col gap-2">
                {versoes.map((v) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      onClick={() => onAbrirVersao(v)}
                      className="w-full min-h-[52px] text-left rounded-2xl bg-card border border-ink/10 px-4 py-3 flex items-center gap-3 hover:border-ink/30"
                    >
                      <span className="flex-1 text-[15px] text-ink">Versão {v.versao}</span>
                      <Selo className={SELO_DA_SITUACAO[v.situacao]}>{situacaoLegivel(v)}</Selo>
                      <ChevronRight className="w-4 h-4 text-ink-soft" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="text-[12px] text-ink-soft leading-relaxed break-all">Código do texto: {codigoLegivel(d.codigo)}</p>
          {!somenteLeitura && podeCancelar(d) && (
            <button type="button" onClick={pedirCancelamento} disabled={ocupado} className="self-start min-h-[44px] inline-flex items-center gap-1.5 text-[14px] font-semibold text-danger">
              <Ban className="w-4 h-4" />
              Cancelar o documento
            </button>
          )}
        </div>
      </SidePanel>
      <JanelaDoDocumento documento={vendoPdf ? d : null} prova={prova} paraAssinar={papel && !aceito} onClose={() => setVendoPdf(false)} />
      <ConfirmDialog pedido={confirmacao} onFechar={() => setConfirmacao(null)} />
    </>
  );
};

/** O que ficou registrado no aceite, para a equipe ler sem abrir o PDF. */
const Prova: React.FC<{ documento: DocumentoDaClinica; prova: ProvaDoAceite | null; erro: string; confere: boolean | null }> = ({
  documento: d,
  prova,
  erro,
  confere,
}) => {
  if (erro) return <AvisoTinta tom="erro">{erro}</AvisoTinta>;
  if (!prova) return <div role="status" aria-label="Carregando o registro" className="h-28 rounded-2xl bg-line-soft animate-pulse" />;
  const papel = prova.nivel === 'papel';
  const linhas: [string, string | undefined][] = papel
    ? [
        ['Assinado em', dataCurta(prova.assinadoEm)],
        ['Registrado', dataHoraDaProva(prova.em)],
        ['Por', prova.registradoPorNome],
      ]
    : [
        ['Quando', dataHoraDaProva(prova.em)],
        ['IP', prova.ip],
        ['Aparelho', aparelhoLegivel(prova.aparelho) || prova.aparelho],
        ['Nome digitado', prova.nomeDigitado],
      ];
  // O código da prova e o do documento são gravados juntos: diferentes, algo foi mexido.
  const bate = prova.codigo === d.codigo && confere !== false;
  return (
    <section aria-label="Registro do aceite" className="rounded-2xl bg-ok-bg border border-ok-line p-4 sm:p-5">
      <p className="flex items-center gap-2 text-[16px] font-semibold text-ok">
        <CheckCircle2 className="w-5 h-5 shrink-0" />
        {papel ? 'Assinado no papel' : 'Aceito por ela, pelo link'}
      </p>
      <dl className="mt-3 flex flex-col gap-2">
        {linhas
          .filter(([, v]) => v)
          .map(([rotulo, valor]) => (
            <div key={rotulo} className="flex flex-col sm:flex-row sm:gap-3">
              <dt className="text-[13px] text-ink-soft sm:w-32 shrink-0 sm:pt-0.5">{rotulo}</dt>
              <dd className="text-[15px] text-ink break-words min-w-0">{valor}</dd>
            </div>
          ))}
      </dl>
      {prova.assinatura && (
        <img src={prova.assinatura} alt={`Assinatura de ${prova.nome}`} className="mt-3 max-h-28 max-w-full rounded-xl bg-white border border-ink/10 p-2" />
      )}
      {papel && <Arquivos arquivos={prova.arquivos || []} />}
      <p className={`mt-3 text-[14px] font-semibold ${bate ? 'text-ok' : 'text-danger'}`}>
        {bate ? 'O texto é o mesmo que foi aceito.' : 'O texto não confere com o que foi aceito. Avise o suporte.'}
      </p>
    </section>
  );
};

const Arquivos: React.FC<{ arquivos: ArquivoAssinado[] }> = ({ arquivos }) => {
  const [erro, setErro] = useState('');
  const abrir = async (a: ArquivoAssinado) => {
    setErro('');
    // A aba é aberta já no toque: depois da espera o navegador do celular a bloquearia.
    const aba = window.open('', '_blank');
    try {
      const url = await urlDoArquivo(a.caminho);
      if (aba) aba.location.href = url;
      else window.location.href = url;
    } catch {
      aba?.close();
      setErro('Não foi possível abrir o arquivo. Verifique a conexão.');
    }
  };
  return (
    <div className="mt-3 flex flex-col items-start gap-1">
      {arquivos.map((a) => (
        <button key={a.caminho} type="button" onClick={() => abrir(a)} className="min-h-[44px] max-w-full inline-flex items-center gap-2 text-[15px] font-semibold text-info">
          <Paperclip className="w-4 h-4 shrink-0" />
          <span className="truncate">{a.nome}</span>
        </button>
      ))}
      {erro && <p className="text-[14px] text-danger">{erro}</p>}
    </div>
  );
};

/** A foto ou o PDF do papel que ela assinou. Registrar encerra o documento como aceito. */
const AnexarAssinado: React.FC<{ documento: DocumentoDaClinica; onRegistrado: () => void; onFechar: () => void }> = ({
  documento: d,
  onRegistrado,
  onFechar,
}) => {
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [dia, setDia] = useState(hojeNaClinica());
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const juntar = (lista: FileList | null) => {
    const novos = [...(lista || [])];
    const problema = novos.map(problemaNoArquivoDeComprovante).find(Boolean);
    setErro(problema || '');
    if (!problema) setArquivos((a) => [...a, ...novos].slice(0, 10));
  };

  const registrar = async () => {
    if (!dia) return setErro('Informe o dia em que ela assinou.');
    if (!arquivos.length) return setErro('Escolha a foto ou o PDF do documento assinado.');
    setErro('');
    setEnviando(true);
    const enviados: AssinadoEnviado[] = [];
    try {
      for (const a of arquivos) enviados.push(await enviarDocumentoAssinado(d.id, a));
    } catch (e) {
      // O envio do arquivo já explica o problema em português.
      setErro((e as Error).message);
      setEnviando(false);
      return;
    }
    try {
      await registrarPapelAssinado(d.id, dia, enviados);
      onRegistrado();
    } catch (e) {
      setErro(mensagemDoErroDoDocumento(e));
      setEnviando(false);
    }
  };

  return (
    <section aria-label="Anexar o documento assinado" className="rounded-2xl bg-card border border-ink/15 p-4 sm:p-5 flex flex-col gap-4">
      <div>
        <h3 className="font-sans text-[17px] font-semibold text-ink">Anexar o documento assinado</h3>
        <p className="text-[14px] text-ink-soft mt-1 leading-relaxed">
          Fotografe todas as folhas ou anexe o PDF. Depois de registrado, o documento fica como aceito e não muda mais.
        </p>
      </div>
      <CampoTinta rotulo="Dia da assinatura" htmlFor="assinado-dia">
        <input id="assinado-dia" type="date" value={dia} max={hojeNaClinica()} onChange={(e) => setDia(e.target.value)} className={INPUT_TINTA} />
      </CampoTinta>
      {arquivos.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {arquivos.map((a, i) => (
            <li key={`${a.name}-${i}`} className="flex items-center gap-2 rounded-xl bg-line-soft pl-3.5">
              <span className="flex-1 min-w-0 truncate text-[15px] text-ink">{a.name}</span>
              <button
                type="button"
                onClick={() => setArquivos((l) => l.filter((_, j) => j !== i))}
                disabled={enviando}
                aria-label={`Tirar ${a.name}`}
                className="w-11 h-11 flex items-center justify-center text-ink-soft"
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="min-h-[52px] rounded-2xl border border-dashed border-ink/30 flex items-center justify-center gap-2 text-[15px] font-semibold text-ink cursor-pointer focus-within:border-brand">
        <Paperclip className="w-4 h-4" />
        {arquivos.length ? 'Adicionar outra folha' : 'Escolher foto ou PDF'}
        <input
          type="file"
          accept={COMPROVANTE_TIPOS_ACEITOS}
          multiple
          className="sr-only"
          disabled={enviando}
          onChange={(e) => {
            juntar(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
      {erro && <AvisoTinta tom="erro">{erro}</AvisoTinta>}
      <BotaoPrincipal onClick={registrar} disabled={enviando} icone={enviando ? Loader2 : undefined}>
        {enviando ? 'Enviando…' : 'Registrar como assinado'}
      </BotaoPrincipal>
      <BotaoPilula tom="contorno" onClick={onFechar} disabled={enviando}>
        Voltar
      </BotaoPilula>
    </section>
  );
};
