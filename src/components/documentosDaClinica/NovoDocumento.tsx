import React, { useMemo, useState } from 'react';
import { FileText, Loader2, PencilLine, Printer, Send, Trash2 } from 'lucide-react';
import type { ClinicProfile, DocumentoDaClinica, ModeloDeDocumento, NivelDoAceite, Patient, Quote } from '../../types';
import { posso } from '../../lib/estadoDaClinica';
import { savePatient } from '../../services/databaseService';
import { enviarDocumento, excluirRascunho, frasesDosImpedimentos, mensagemDoErroDoDocumento, salvarRascunho } from '../../services/documentosDaClinica';
import {
  camposUsados,
  clienteDoCadastro,
  clinicaDoPerfil,
  hojeNaClinica,
  impedimentosDoEnvio,
  textoDoDocumento,
  valoresDoOrcamento,
  type CampoDoDocumento,
} from '../../utils/documentosDaClinica';
import { formatBRL, formatCpf } from '../../utils/formatters';
import { resolveQuoteStatus } from '../../utils/quoteCalc';
import { chaveDeNome } from '../../utils/templateMatching';
import { ConfirmDialog, type ConfirmRequest } from '../ConfirmDialog';
import { ListaSuspensa } from '../common/ListaSuspensa';
import { SidePanel } from '../common/SidePanel';
import { AvisoTinta, BotaoPilula, BotaoPrincipal, CampoTinta, INPUT_TINTA } from '../common/Tinta';
import { PatientSearchSelect } from '../quotes/PatientSearchSelect';
import { CampoDoTexto } from './CampoDoTexto';
import { EscolhaDoNivel } from './EditorDeModelo';
import { TextoDoDocumento } from './TextoDoDocumento';

type ValoresDoRascunho = NonNullable<DocumentoDaClinica['valores']>;

const DO_DOCUMENTO: { campo: keyof ValoresDoRascunho & CampoDoDocumento; rotulo: string; exemplo: string }[] = [
  { campo: 'procedimentos', rotulo: 'Procedimentos', exemplo: 'Limpeza de pele (3 sessões)' },
  { campo: 'valor', rotulo: 'Valor', exemplo: 'R$ 450,00 (quatrocentos e cinquenta reais)' },
  { campo: 'pagamento', rotulo: 'Forma de pagamento', exemplo: '3 vezes de R$ 150,00 no cartão' },
];

/**
 * Do modelo ao envio, em dois passos: escolher (modelo, cliente, orçamento) e conferir o texto já
 * com os dados. O que falta no cadastro dela é preenchido ali mesmo e vai para o cadastro.
 *
 * Serve também para retomar um rascunho e para escrever a nova versão depois de um pedido de correção.
 */
export const NovoDocumento: React.FC<{
  rascunho: DocumentoDaClinica | null;
  /** A versão que esta corrige, quando há uma. */
  anterior?: DocumentoDaClinica | null;
  clinic: ClinicProfile;
  pacientes: Patient[];
  quotes: Quote[];
  /** Só os prontos para usar. */
  modelos: ModeloDeDocumento[];
  onVerModelos: () => void;
  onEnviado: (id: string) => void;
  onFechar: () => void;
}> = ({ rascunho, anterior, clinic, pacientes, quotes, modelos, onVerModelos, onEnviado, onFechar }) => {
  const [id] = useState(() => rascunho?.id || crypto.randomUUID());
  const [criadoEm] = useState(() => rascunho?.createdAt || new Date().toISOString());
  const [gravado, setGravado] = useState(!!rascunho);
  const [passo, setPasso] = useState<1 | 2>(rascunho ? 2 : 1);
  const [modeloId, setModeloId] = useState(rascunho?.modeloId || (modelos.length === 1 ? modelos[0].id : ''));
  const [pacienteId, setPacienteId] = useState(rascunho?.pacienteId || '');
  const [quoteId, setQuoteId] = useState(rascunho?.orcamentoId || '');
  const [nivel, setNivel] = useState<NivelDoAceite>(rascunho?.nivel || modelos.find((m) => m.id === modeloId)?.nivel || 'reforcado');
  const [titulo, setTitulo] = useState(rascunho?.titulo || '');
  const [textoBase, setTextoBase] = useState(rascunho?.textoBase || '');
  const [valores, setValores] = useState<ValoresDoRascunho>(rascunho?.valores || {});
  const [tipo, setTipo] = useState(rascunho?.tipo || 'outro');
  const [ajustando, setAjustando] = useState(false);
  const [ocupado, setOcupado] = useState<'' | 'salvar' | 'enviar' | 'cadastro'>('');
  const [erro, setErro] = useState('');
  const [confirmacao, setConfirmacao] = useState<ConfirmRequest | null>(null);

  const paciente = pacientes.find((p) => p.id === pacienteId);
  const quote = quotes.find((q) => q.id === quoteId);
  const orcamentosDela = useMemo(
    () =>
      paciente
        ? quotes.filter(
            (q) =>
              (q.pacienteId === paciente.id || (!q.pacienteId && chaveDeNome(q.pacienteNome) === chaveDeNome(paciente.nome))) &&
              !['cancelado', 'recusado'].includes(resolveQuoteStatus(q))
          )
        : [],
    [quotes, paciente]
  );

  const escolherModelo = (novo: string) => {
    setModeloId(novo);
    const m = modelos.find((x) => x.id === novo);
    if (m) setNivel(m.nivel);
  };

  const escolherOrcamento = (novo: string) => {
    setQuoteId(novo);
    const q = quotes.find((x) => x.id === novo);
    if (q) setValores(valoresDoOrcamento(q));
  };

  const conferir = () => {
    const m = modelos.find((x) => x.id === modeloId);
    if (!m) return setErro('Escolha o modelo.');
    if (!paciente) return setErro('Escolha a cliente. Se ela ainda não tem cadastro, cadastre antes em Pacientes.');
    setErro('');
    // Voltar ao passo 1 e trocar só a cliente não apaga o texto ajustado; trocar o modelo, sim.
    if (rascunhoDoModelo !== m.id) {
      setTitulo(m.nome);
      setTextoBase(m.texto);
      setTipo(m.tipo);
      setRascunhoDoModelo(m.id);
    }
    setPasso(2);
  };
  const [rascunhoDoModelo, setRascunhoDoModelo] = useState(rascunho?.modeloId || '');

  const documento: DocumentoDaClinica = {
    id,
    titulo: titulo.trim(),
    tipo,
    nivel,
    situacao: 'rascunho',
    versao: rascunho?.versao || 1,
    versaoAnteriorId: rascunho?.versaoAnteriorId,
    modeloId: modeloId || undefined,
    pacienteId,
    pacienteNome: paciente?.nome || rascunho?.pacienteNome || '',
    orcamentoId: quote?.id || (quoteId ? rascunho?.orcamentoId : undefined),
    orcamentoNumero: quote?.numero || (quoteId ? rascunho?.orcamentoNumero : undefined),
    textoBase,
    valores,
    createdAt: criadoEm,
    criadoPorUid: rascunho?.criadoPorUid,
  };
  const fontes = useMemo(
    () => ({ cliente: clienteDoCadastro(paciente || {}), clinica: clinicaDoPerfil(clinic), hoje: hojeNaClinica() }),
    [paciente, clinic]
  );
  const { texto } = textoDoDocumento(documento, fontes);
  const impedimentos = passo === 2 ? impedimentosDoEnvio(documento, fontes) : [];
  const faltando = impedimentos.flatMap((i) => (i.tipo === 'campos' ? i.campos : []));
  const usados = camposUsados(textoBase);

  const gravar = async () => {
    await salvarRascunho(documento);
    setGravado(true);
  };

  const guardar = async () => {
    setOcupado('salvar');
    setErro('');
    try {
      await gravar();
      onFechar();
    } catch (e) {
      setErro(mensagemDoErroDoDocumento(e));
      setOcupado('');
    }
  };

  const enviar = async () => {
    setOcupado('enviar');
    setErro('');
    try {
      await gravar();
      await enviarDocumento(id, texto);
      onEnviado(id);
    } catch (e) {
      setErro(mensagemDoErroDoDocumento(e));
      setOcupado('');
    }
  };

  const pedirExclusao = () =>
    setConfirmacao({
      titulo: 'Excluir este rascunho?',
      mensagem: 'Ele ainda não foi enviado. A cliente não recebeu nada.',
      textoConfirmar: 'Excluir',
      onConfirmar: async () => {
        try {
          await excluirRascunho(id);
          onFechar();
        } catch (e) {
          setErro(mensagemDoErroDoDocumento(e));
        }
      },
    });

  if (passo === 1) {
    return (
      <SidePanel
        aberto
        onFechar={onFechar}
        titulo="Novo documento"
        sobretitulo="Documentos"
        rodape={
          modelos.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              {erro && <AvisoTinta tom="erro">{erro}</AvisoTinta>}
              <BotaoPrincipal onClick={conferir}>Conferir o texto</BotaoPrincipal>
            </div>
          ) : undefined
        }
      >
        {modelos.length === 0 ? (
          <div className="px-5 sm:px-8 py-5 flex flex-col items-start gap-4">
            <p className="text-[16px] text-ink leading-relaxed">
              Para enviar um documento, é preciso ter um modelo revisado e marcado como pronto.
            </p>
            <BotaoPilula icone={FileText} onClick={onVerModelos}>
              Ver os modelos
            </BotaoPilula>
          </div>
        ) : (
          <div className="px-5 sm:px-8 py-5 flex flex-col gap-5">
            <ListaSuspensa
              rotulo="Modelo"
              placeholder="Escolha o modelo"
              valor={modeloId}
              onMudar={escolherModelo}
              opcoes={modelos.map((m) => ({ valor: m.id, rotulo: m.nome }))}
            />
            <PatientSearchSelect
              soCadastradas
              patients={pacientes}
              pacienteId={pacienteId || undefined}
              pacienteNome={paciente?.nome || ''}
              onSelect={(p) => {
                setPacienteId(p.id || '');
                if (p.id !== pacienteId) setQuoteId('');
              }}
            />
            {orcamentosDela.length > 0 && (
              <ListaSuspensa
                rotulo="Orçamento (opcional)"
                placeholder="Preenche os valores do texto"
                valor={quoteId}
                onMudar={escolherOrcamento}
                opcoes={[
                  ...(quoteId ? [{ valor: '', rotulo: 'Sem orçamento' }] : []),
                  ...orcamentosDela.map((q) => ({
                    valor: q.id,
                    rotulo: `Nº ${q.numero}`,
                    detalhe: `${formatBRL(q.total || 0)} · ${(q.itens || []).map((i) => i.titulo).join(', ')}`,
                  })),
                ]}
              />
            )}
            <EscolhaDoNivel valor={nivel} onMudar={setNivel} />
          </div>
        )}
      </SidePanel>
    );
  }

  return (
    <>
      <SidePanel
        aberto
        onFechar={onFechar}
        onVoltar={rascunho ? undefined : () => setPasso(1)}
        titulo={anterior ? `Versão ${documento.versao}` : 'Conferir o texto'}
        sobretitulo="Documentos"
        subtitulo={documento.pacienteNome}
        largura="larga"
        etapa={passo}
        bloqueado={!!ocupado}
        rodape={
          <div className="flex flex-col gap-2.5">
            {erro && <AvisoTinta tom="erro">{erro}</AvisoTinta>}
            <div className="flex items-center justify-end gap-2.5">
              <BotaoPilula tom="contorno" onClick={guardar} disabled={!!ocupado}>
                {ocupado === 'salvar' ? 'Salvando…' : 'Guardar'}
              </BotaoPilula>
              <BotaoPilula icone={ocupado === 'enviar' ? Loader2 : nivel === 'papel' ? Printer : Send} onClick={enviar} disabled={!!ocupado || impedimentos.length > 0}>
                {ocupado === 'enviar' ? 'Preparando…' : nivel === 'papel' ? 'Preparar o papel' : 'Preparar o envio'}
              </BotaoPilula>
            </div>
          </div>
        }
      >
        <div className="px-5 sm:px-8 py-5 flex flex-col gap-5">
          {anterior?.pedidoDeCorrecao && (
            <AvisoTinta tom="alerta">
              <strong>Ela pediu:</strong> “{anterior.pedidoDeCorrecao.texto}”
            </AvisoTinta>
          )}
          {anterior && (
            <p className="text-[14px] text-ink-soft leading-relaxed -mt-1">Quando você enviar esta versão, o link da anterior deixa de valer.</p>
          )}
          {impedimentos.length > 0 && (
            <AvisoTinta tom="alerta">
              <ul className="flex flex-col gap-1">
                {frasesDosImpedimentos(impedimentos).map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </AvisoTinta>
          )}

          {paciente ? (
            <DadosDaCliente
              paciente={paciente}
              faltando={faltando}
              // Na correção, o que ela pediu para mudar costuma ser um dado do cadastro.
              abrirTodos={!!anterior}
              ocupado={ocupado === 'cadastro'}
              onSalvar={async (mudou) => {
                setOcupado('cadastro');
                setErro('');
                try {
                  await savePatient({ ...paciente, ...mudou });
                } catch (e) {
                  setErro(`Não foi possível salvar no cadastro: ${(e as Error).message}`);
                } finally {
                  setOcupado('');
                }
              }}
            />
          ) : (
            <AvisoTinta tom="erro">O cadastro desta cliente não está mais na lista de pacientes.</AvisoTinta>
          )}

          <CampoTinta rotulo="Nome do documento" htmlFor="documento-titulo">
            <input id="documento-titulo" type="text" value={titulo} maxLength={160} onChange={(e) => setTitulo(e.target.value)} className={INPUT_TINTA} />
          </CampoTinta>
          {DO_DOCUMENTO.filter((c) => usados.includes(c.campo)).map((c) => (
            <CampoTinta key={c.campo} rotulo={c.rotulo} htmlFor={`documento-${c.campo}`}>
              <textarea
                id={`documento-${c.campo}`}
                rows={2}
                value={valores[c.campo] || ''}
                onChange={(e) => setValores((v) => ({ ...v, [c.campo]: e.target.value }))}
                placeholder={c.exemplo}
                className={`${INPUT_TINTA} resize-y leading-snug`}
              />
            </CampoTinta>
          ))}
          {rascunho && <EscolhaDoNivel valor={nivel} onMudar={setNivel} />}

          <section aria-label="Texto do documento">
            <div className="flex items-center justify-between gap-3 mb-2">
              <h3 className="font-sans text-[16px] font-semibold text-ink">{ajustando ? 'Ajustar o texto' : 'Como a cliente vai ler'}</h3>
              <button type="button" onClick={() => setAjustando((a) => !a)} className="min-h-[44px] px-2 inline-flex items-center gap-1.5 text-[14px] font-semibold text-info">
                {!ajustando && <PencilLine className="w-4 h-4" />}
                {ajustando ? 'Ver como fica' : 'Ajustar o texto'}
              </button>
            </div>
            {ajustando ? (
              <>
                <p className="text-[14px] text-ink-soft mb-3 leading-snug">O ajuste vale só para este documento. O modelo continua como está.</p>
                <CampoDoTexto id="documento-texto" valor={textoBase} onMudar={setTextoBase} />
              </>
            ) : (
              <div className="rounded-2xl bg-white border border-ink/10 p-5 sm:p-7">
                <h2 className="font-serif-luxury text-[24px] leading-tight mb-4">{titulo}</h2>
                <TextoDoDocumento texto={texto} destacarLacunas />
              </div>
            )}
          </section>
          {gravado && (
            <button type="button" onClick={pedirExclusao} disabled={!!ocupado} className="self-start min-h-[44px] inline-flex items-center gap-1.5 text-[14px] font-semibold text-danger">
              <Trash2 className="w-4 h-4" />
              Excluir o rascunho
            </button>
          )}
        </div>
      </SidePanel>
      <ConfirmDialog pedido={confirmacao} onFechar={() => setConfirmacao(null)} />
    </>
  );
};

type DadoDoCadastro = 'nome' | 'cpf' | 'dataNascimento' | 'endereco' | 'contato';

const DO_CADASTRO: { dado: DadoDoCadastro; campo: CampoDoDocumento; rotulo: string; tipo?: string }[] = [
  { dado: 'nome', campo: 'nome', rotulo: 'Nome completo' },
  { dado: 'cpf', campo: 'cpf', rotulo: 'CPF' },
  { dado: 'dataNascimento', campo: 'nascimento', rotulo: 'Nascimento', tipo: 'date' },
  { dado: 'endereco', campo: 'endereco', rotulo: 'Endereço' },
  { dado: 'contato', campo: 'telefone', rotulo: 'WhatsApp', tipo: 'tel' },
];

/** Os dados da cliente que o documento usa e que faltam no cadastro, para completar ali mesmo. */
const DadosDaCliente: React.FC<{
  paciente: Patient;
  faltando: CampoDoDocumento[];
  abrirTodos?: boolean;
  ocupado: boolean;
  onSalvar: (mudou: Partial<Patient>) => Promise<void>;
}> = ({ paciente, faltando, abrirTodos, ocupado, onSalvar }) => {
  const [form, setForm] = useState<Partial<Record<DadoDoCadastro, string>>>({});
  const [todos, setTodos] = useState(!!abrirTodos);
  const campos = DO_CADASTRO.filter((c) => todos || faltando.includes(c.campo) || form[c.dado] !== undefined);
  const doCadastro = (d: DadoDoCadastro) => (d === 'cpf' ? formatCpf(paciente.cpf || '') : paciente[d] || '');
  const mudou = DO_CADASTRO.filter((c) => form[c.dado] !== undefined && form[c.dado] !== doCadastro(c.dado));

  if (!posso('agenda')) {
    return faltando.some((f) => DO_CADASTRO.some((c) => c.campo === f)) ? (
      <p className="text-[14px] text-ink-soft leading-relaxed">Os dados da cliente são completados no cadastro dela, por quem cuida da agenda.</p>
    ) : null;
  }
  if (campos.length === 0) {
    return (
      <button type="button" onClick={() => setTodos(true)} className="self-start min-h-[44px] text-[14px] font-semibold text-info">
        Corrigir os dados da cliente
      </button>
    );
  }

  const salvar = async () => {
    const dados: Partial<Patient> = {};
    for (const c of mudou) {
      const valor = (form[c.dado] || '').trim();
      if (c.dado === 'nome' && !valor) continue;
      dados[c.dado] = c.dado === 'cpf' ? valor.replace(/\D/g, '') : valor;
    }
    await onSalvar(dados);
    setForm({});
    setTodos(false);
  };

  return (
    <section aria-label="Dados da cliente" className="rounded-2xl bg-card border border-ink/10 p-4 flex flex-col gap-3">
      <p className="text-[15px] font-semibold text-ink">Dados da cliente</p>
      {campos.map((c) => (
        <CampoTinta key={c.dado} rotulo={c.rotulo} htmlFor={`cliente-${c.dado}`}>
          <input
            id={`cliente-${c.dado}`}
            type={c.tipo || 'text'}
            inputMode={c.dado === 'cpf' ? 'numeric' : undefined}
            autoComplete="off"
            value={form[c.dado] ?? doCadastro(c.dado)}
            onChange={(e) => setForm((f) => ({ ...f, [c.dado]: c.dado === 'cpf' ? formatCpf(e.target.value) : e.target.value }))}
            className={`${INPUT_TINTA} min-h-[24px]`}
          />
        </CampoTinta>
      ))}
      <BotaoPilula tom="contorno" onClick={salvar} disabled={ocupado || mudou.length === 0}>
        {ocupado ? 'Salvando…' : 'Salvar no cadastro dela'}
      </BotaoPilula>
    </section>
  );
};
