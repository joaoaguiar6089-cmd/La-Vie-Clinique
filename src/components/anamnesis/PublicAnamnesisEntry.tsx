import React, { useEffect, useState } from 'react';
import { buildPublicLink } from '../../utils/publicLinks';
import { definirClinicaDoLink } from '../../lib/estadoDaClinica';
import { nomeDaClinica } from '../../utils/marca';
import { AnamnesisTemplate, AnamnesisRecord, Patient, ClinicProfile, AnamnesisQuestion, MapaDeAreasPublico } from '../../types';
import {
  getAnamnesisTemplateById,
  getGeneralQuestionsOnce,
  getClinicProfileOnce,
  getMapasDeAreasPublicos,
} from '../../services/databaseService';
import {
  abrirFichaPublica,
  salvarFichaPublica,
  mensagemDoErroDaFicha,
  type ContextoDoLink,
  type RespostaAbrirFicha,
} from '../../services/fichaPublicaApi';
import { OnlinePatientAnamnesisForm } from './OnlinePatientAnamnesisForm';
import { PrintableAnamnesisSheet } from './PrintableAnamnesisSheet';
import { ProvedorDaMarcaDosDocumentos } from '../documentos/MarcaDosDocumentos';
import { ehZulia } from '../../lib/projetoFirebase';
import { mapaDoTemplate } from '../../utils/laserAreas';
import { anamneseFechada } from '../../utils/evaluations';
import { resolveOrientationImage } from '../../utils/orientationImage';
import { resolveConsentTerm } from '../../utils/consentTerm';
import {
  Loader2,
  AlertTriangle,
  CheckCircle2,
  MessageCircle,
  Copy,
  Check,
  Edit3,
  FileDown,
  Sparkles,
  IdCard,
  Calendar,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';

const formatCpf = (raw: string): string => {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  return digits
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
};

/**
 * Confirmação de identidade antes de exibir uma ficha já fechada (atendimento realizado).
 *
 * Quem confere é o servidor (`server/fichaPublica.ts`): ele só entrega a ficha e o cadastro depois
 * que CPF e nascimento batem, e limita as tentativas. Antes a conferência acontecia aqui, no
 * navegador, com o cadastro inteiro já baixado — não protegia nada.
 */
const IdentityConfirmGate: React.FC<{
  pedeNascimento: boolean;
  onConfirmar: (cpf: string, nascimento: string) => Promise<void>;
}> = ({ pedeNascimento, onConfirmar }) => {
  const [cpf, setCpf] = useState('');
  const [birth, setBirth] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setEnviando(true);
    try {
      await onConfirmar(cpf.replace(/\D/g, ''), birth);
    } catch (err) {
      setError(
        mensagemDoErroDaFicha(err, 'Não foi possível conferir seus dados agora. Verifique sua conexão e tente novamente.')
      );
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center px-4">
      <form onSubmit={handleSubmit} className="w-full max-w-sm bg-white rounded-3xl shadow-[0_6px_22px_rgba(0,0,0,.06)] p-6 space-y-4">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-full bg-surface border border-[rgba(26,26,26,.1)] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6 text-brand" />
          </div>
          <h2 className="font-serif-luxury text-[21px] font-semibold text-ink">Confirme sua identidade</h2>
          <p className="text-[13px] text-muted">
            Sua ficha já foi complementada pela equipe. Confirme seus dados para visualizá-la.
          </p>
        </div>

        <div>
          <label className="block text-[13px] font-semibold text-ink mb-1.5">CPF</label>
          <div className="relative">
            <IdCard className="w-[18px] h-[18px] absolute left-4 top-1/2 -translate-y-1/2 text-muted-light" />
            <input
              type="text"
              inputMode="numeric"
              value={cpf}
              onChange={(e) => setCpf(formatCpf(e.target.value))}
              placeholder="000.000.000-00"
              required
              className="w-full h-[50px] pl-11 pr-4 text-[14px] rounded-xl bg-white border border-[rgba(26,26,26,.12)] text-ink focus:outline-hidden focus:border-brand"
            />
          </div>
        </div>

        {pedeNascimento && (
          <div>
            <label className="block text-[13px] font-semibold text-ink mb-1.5">Data de nascimento</label>
            <div className="relative">
              <Calendar className="w-[18px] h-[18px] absolute left-4 top-1/2 -translate-y-1/2 text-muted-light" />
              <input
                type="date"
                value={birth}
                onChange={(e) => setBirth(e.target.value)}
                required
                className="w-full h-[50px] pl-11 pr-4 text-[14px] rounded-xl bg-white border border-[rgba(26,26,26,.12)] text-ink focus:outline-hidden focus:border-brand"
              />
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[13px]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={enviando}
          className="w-full h-[50px] rounded-xl bg-brand text-white text-[15px] font-semibold flex items-center justify-center gap-2 hover:bg-brand-hover active:scale-97 transition-all disabled:opacity-60"
        >
          {enviando && <Loader2 className="w-4 h-4 animate-spin" />}
          Ver minha ficha
        </button>
      </form>
    </div>
  );
};

type Screen = 'loading' | 'error' | 'confirmar' | 'form' | 'success';

const DEFAULT_CLINIC: ClinicProfile = {
  name: nomeDaClinica(),
  // O slogan da La Vie só no legado: na plataforma, sem o perfil da clínica, não há slogan.
  tagline: ehZulia ? '' : 'Excelência Médica e Estética Avançada',
  professionals: [],
  phone: '',
  instagram: '',
  address: '',
  cityState: '',
};

export const PublicAnamnesisEntry: React.FC = () => {
  // Antes de qualquer leitura: a clínica do link (`c=`). No modo legado, sempre vale (raiz).
  const [clinicaConhecida] = useState(() => definirClinicaDoLink(window.location.search));
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const anamneseParam = params.get('anamnese') || '';
  const pacienteParam = params.get('paciente') || '';
  const fichaParam = params.get('ficha') || '';
  const profissionalParam = params.get('profissional') || '';

  const [screen, setScreen] = useState<Screen>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [clinicProfile, setClinicProfile] = useState<ClinicProfile>(DEFAULT_CLINIC);
  const [template, setTemplate] = useState<AnamnesisTemplate | null>(null);
  const [generalQuestions, setGeneralQuestions] = useState<AnamnesisQuestion[]>([]);
  const [initialPatient, setInitialPatient] = useState<Patient | null>(null);
  const [existingRecord, setExistingRecord] = useState<AnamnesisRecord | null>(null);
  const [prefillGerais, setPrefillGerais] = useState<Record<string, any> | undefined>(undefined);
  const [wasGenericLink, setWasGenericLink] = useState(false);
  const [savedRecord, setSavedRecord] = useState<AnamnesisRecord | null>(null);
  const [copied, setCopied] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  /** A ficha está fechada e o servidor pediu CPF (e nascimento, quando há um para conferir). */
  const [pedeNascimento, setPedeNascimento] = useState(false);
  /** Espelho público dos mapas de áreas. Vazio até chegar, ou se a clínica não publicou nenhum. */
  const [mapasDeAreas, setMapasDeAreas] = useState<MapaDeAreasPublico[]>([]);
  // Incrementado por "Tentar novamente" — reexecuta o carregamento sem recarregar a página inteira.
  const [reloadToken, setReloadToken] = useState(0);

  /** O contexto do link, como o servidor entende: a ficha, ou o modelo e a paciente. */
  const contextoDoLink: ContextoDoLink = fichaParam
    ? { ficha: fichaParam }
    : { anamnese: anamneseParam, paciente: pacienteParam || undefined };

  /**
   * MODE A — a paciente volta à ficha já criada, pelo link pessoal. A imagem orientativa mora na
   * ficha-modelo, não no registro — por isso ela é buscada aqui junto do resto. A leitura é
   * best-effort: uma ficha-modelo apagada (ou um registro antigo sem `templateId`) apenas deixa a
   * ficha sem a imagem, nunca quebra a abertura.
   */
  const aplicarFichaDoLink = async (resposta: RespostaAbrirFicha, ativo: () => boolean): Promise<boolean> => {
    const record = resposta.ficha;
    if (!record) {
      setErrorMsg('Não encontramos essa ficha. O link pode estar incorreto ou ter expirado.');
      setScreen('error');
      return false;
    }
    const [gq, tplDoRegistro] = await Promise.all([
      getGeneralQuestionsOnce(),
      record.templateId ? getAnamnesisTemplateById(record.templateId).catch(() => null) : Promise.resolve(null),
    ]);
    if (!ativo()) return false;
    setGeneralQuestions(gq);
    setInitialPatient(resposta.paciente);
    setExistingRecord(record);
    setTemplate({
      id: record.templateId || '',
      procedimentoNome: record.procedimentoNome,
      // A categoria vem junto porque é ela que liga a etapa de áreas do laser. Sem isto, a
      // paciente que voltasse ao próprio link para revisar não veria mais o manequim — e
      // as áreas que ela já tinha marcado sumiriam da tela sem explicação.
      categoria: tplDoRegistro?.categoria,
      tem_foto: true,
      fotoModeloUrl: record.fotoModeloUrl,
      imagemOrientativaUrl: tplDoRegistro?.imagemOrientativaUrl,
      imagemOrientativaTitulo: tplDoRegistro?.imagemOrientativaTitulo,
      imagemOrientativaDescricao: tplDoRegistro?.imagemOrientativaDescricao,
      termoConsentimentoAtivo: tplDoRegistro?.termoConsentimentoAtivo,
      termoConsentimentoSecoes: tplDoRegistro?.termoConsentimentoSecoes,
      perguntasEspecificas: record.perguntasSnapshot?.especificas || [],
    });
    return true;
  };

  /** MODE B com paciente — a ficha dela deste procedimento, se já existir, ou as respostas anteriores. */
  const aplicarPacienteDoLink = (tpl: AnamnesisTemplate, resposta: RespostaAbrirFicha) => {
    setInitialPatient(resposta.paciente);
    const sameTemplateRecord = resposta.ficha;
    if (sameTemplateRecord) {
      // Já existe uma ficha desta paciente para este procedimento — reabrir para editar/visualizar
      setExistingRecord(sameTemplateRecord);
      setTemplate({
        id: sameTemplateRecord.templateId || tpl.id,
        procedimentoNome: sameTemplateRecord.procedimentoNome,
        tem_foto: true,
        fotoModeloUrl: sameTemplateRecord.fotoModeloUrl,
        imagemOrientativaUrl: tpl.imagemOrientativaUrl,
        imagemOrientativaTitulo: tpl.imagemOrientativaTitulo,
        imagemOrientativaDescricao: tpl.imagemOrientativaDescricao,
        termoConsentimentoAtivo: tpl.termoConsentimentoAtivo,
        termoConsentimentoSecoes: tpl.termoConsentimentoSecoes,
        perguntasEspecificas: sameTemplateRecord.perguntasSnapshot?.especificas || tpl.perguntasEspecificas,
      });
    } else if (resposta.respostasAnteriores) {
      setPrefillGerais({ ...resposta.respostasAnteriores });
    }
  };

  const confirmarIdentidade = async (cpf: string, nascimento: string) => {
    const resposta = await abrirFichaPublica({
      ...contextoDoLink,
      cpf,
      nascimento: pedeNascimento ? nascimento : undefined,
    });
    if (fichaParam) {
      if (await aplicarFichaDoLink(resposta, () => true)) setScreen('form');
      return;
    }
    if (template) aplicarPacienteDoLink(template, resposta);
    setScreen('form');
  };

  /** Grava pelo servidor, no contexto do link — ou da ficha, depois que ela passa a existir. */
  const salvarPeloServidor = (patient: Patient, record: AnamnesisRecord, textoAceito: string): Promise<AnamnesisRecord> =>
    salvarFichaPublica({
      ...(existingRecord
        ? { ficha: existingRecord.id }
        : { anamnese: anamneseParam || record.templateId, paciente: pacienteParam || undefined }),
      dadosPaciente: {
        nome: patient.nome,
        contato: patient.contato,
        dataNascimento: patient.dataNascimento,
        genero: patient.genero,
        cpf: patient.cpf,
        email: patient.email,
      },
      dadosFicha: {
        respostasGerais: record.respostasGerais,
        respostasEspecificas: record.respostasEspecificas,
        fotoPacienteUrl: record.fotoPacienteUrl,
        fotoModeloUrl: record.fotoModeloUrl,
        areasSolicitadas: record.areasSolicitadas,
        professionalId: record.professionalId,
        profissionalNome: record.profissionalNome,
        perguntasSnapshot: record.perguntasSnapshot,
        procedimentoNome: record.procedimentoNome,
      },
      aceite: { aceito: true, texto: textoAceito },
    });

  useEffect(() => {
    let cancelled = false;
    // Rede de segurança: nenhuma leitura do Firestore tem timeout próprio, então uma conexão ruim
    // (ou uma regra de segurança que pendura a resposta) deixava a paciente olhando para
    // "Carregando sua ficha..." para sempre, sem nada a fazer além de fechar a aba.
    let settled = false;
    const watchdog = setTimeout(() => {
      if (cancelled || settled) return;
      setErrorMsg(
        'A ficha está demorando mais do que o esperado para abrir. Verifique sua conexão e toque em "Tentar novamente".'
      );
      setScreen('error');
    }, 20000);

    async function load() {
      if (!clinicaConhecida) {
        settled = true;
        setErrorMsg('Este link está incompleto. Peça um novo link à clínica.');
        setScreen('error');
        return;
      }
      try {
        // A marca da clínica é enfeite: buscada em paralelo e sem poder derrubar o carregamento.
        // Quando ela era o primeiro `await` da sequência, uma leitura negada (a paciente não tem
        // login) travava tudo o que vinha depois — inclusive a própria ficha.
        void getClinicProfileOnce()
          .then((clinic) => {
            if (!cancelled && clinic) setClinicProfile(clinic);
          })
          .catch((err) => console.warn('Perfil da clínica indisponível na página pública:', err));

        // Os mapas de áreas seguem a mesma regra do perfil: buscados em paralelo e incapazes de
        // derrubar o carregamento. Só fazem falta nas fichas de procedimento vendido por área, e
        // mesmo lá a ficha continua preenchível sem eles — as áreas ficam para combinar no
        // atendimento.
        void getMapasDeAreasPublicos()
          .then((mapas) => {
            if (!cancelled) setMapasDeAreas(mapas);
          })
          .catch((err) => console.warn('Mapas de áreas indisponíveis na página pública:', err));

        // MODE A — returning to an already-created ficha via its personal link
        if (fichaParam) {
          const resposta = await abrirFichaPublica({ ficha: fichaParam });
          if (cancelled) return;
          if (resposta.precisaConfirmar) {
            setPedeNascimento(resposta.precisaConfirmar.pedeNascimento);
            setScreen('confirmar');
            return;
          }
          if (await aplicarFichaDoLink(resposta, () => !cancelled)) setScreen('form');
          return;
        }

        // MODE B — fresh share link (template, optionally pre-associated to a patient)
        if (anamneseParam) {
          const tpl = await getAnamnesisTemplateById(anamneseParam);
          if (cancelled) return;
          if (!tpl) {
            setErrorMsg('Não encontramos essa ficha de anamnese. Peça um novo link à clínica.');
            setScreen('error');
            return;
          }
          const gq = await getGeneralQuestionsOnce();
          if (cancelled) return;
          setGeneralQuestions(gq);
          setTemplate(tpl);

          if (pacienteParam) {
            // A paciente e as fichas dela vêm do servidor, que segue um cadastro juntado depois do
            // envio do link e só devolve a ficha deste procedimento.
            const resposta = await abrirFichaPublica({ anamnese: anamneseParam, paciente: pacienteParam });
            if (cancelled) return;
            if (resposta.precisaConfirmar) {
              setPedeNascimento(resposta.precisaConfirmar.pedeNascimento);
              setScreen('confirmar');
              return;
            }
            aplicarPacienteDoLink(tpl, resposta);
          } else {
            setWasGenericLink(true);
          }

          setScreen('form');
          return;
        }

        setErrorMsg('Link inválido — faltam informações para abrir a ficha de anamnese.');
        setScreen('error');
      } catch (err) {
        console.error('Erro ao carregar ficha pública:', err);
        if (!cancelled) {
          setErrorMsg(
            mensagemDoErroDaFicha(err, 'Não foi possível carregar a ficha agora. Verifique sua conexão e tente novamente.')
          );
          setScreen('error');
        }
      }
    }

    load().finally(() => {
      settled = true;
      clearTimeout(watchdog);
    });
    return () => {
      cancelled = true;
      clearTimeout(watchdog);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadToken]);

  const handleSaved = (record: AnamnesisRecord) => {
    if (!existingRecord) {
      setSavedRecord(record);
      setExistingRecord(record);
      setScreen('success');
    }
  };

  const personalLink = savedRecord
    ? buildPublicLink(clinicProfile, { ficha: savedRecord.id })
    : '';

  const handleCopyPersonalLink = () => {
    navigator.clipboard.writeText(personalLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const patientPhoneDigits = savedRecord?.pacienteContato?.replace(/\D/g, '') || '';
  const selfWaText = encodeURIComponent(
    `Guardando o link da minha Ficha de Anamnese (${savedRecord?.procedimentoNome || ''}) na ${
      clinicProfile.name
    } para consultar depois:\n\n${personalLink}`
  );
  const selfWaUrl = patientPhoneDigits
    ? `https://wa.me/${patientPhoneDigits.startsWith('55') ? patientPhoneDigits : `55${patientPhoneDigits}`}?text=${selfWaText}`
    : '';

  const clinicPhoneDigits = clinicProfile.phone?.replace(/\D/g, '') || '';
  const waConfirmText = encodeURIComponent(
    `Olá, ${clinicProfile.name}! Acabei de preencher minha Ficha de Anamnese online para o procedimento *${
      savedRecord?.procedimentoNome || ''
    }*.\n\n👤 Paciente: *${savedRecord?.pacienteNome || ''}*\n📅 Data: ${new Date().toLocaleDateString(
      'pt-BR'
    )}\n\nJá enviei minhas respostas. Até breve!`
  );
  const waConfirmUrl = clinicPhoneDigits
    ? `https://wa.me/${clinicPhoneDigits.startsWith('55') ? clinicPhoneDigits : `55${clinicPhoneDigits}`}?text=${waConfirmText}`
    : `https://wa.me/?text=${waConfirmText}`;

  if (screen === 'loading') {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center px-4">
        <div className="text-center space-y-3">
          <Loader2 className="w-8 h-8 text-brand animate-spin mx-auto" />
          <p className="text-[14px] text-muted">Carregando sua ficha de anamnese...</p>
        </div>
      </div>
    );
  }

  if (screen === 'error') {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white rounded-3xl shadow-[0_6px_22px_rgba(0,0,0,.06)] p-8 text-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-red-50 text-danger border border-red-200 mx-auto flex items-center justify-center">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h2 className="font-serif-luxury text-[21px] font-semibold text-ink">Não foi possível abrir a ficha</h2>
          <p className="text-[14px] text-muted leading-relaxed">{errorMsg}</p>
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              setScreen('loading');
              setReloadToken((n) => n + 1);
            }}
            className="inline-flex items-center justify-center gap-2 w-full h-[50px] rounded-xl bg-brand text-white text-[15px] font-semibold hover:bg-brand-hover active:scale-97 transition-all"
          >
            <RefreshCw className="w-4 h-4" />
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'confirmar') {
    return <IdentityConfirmGate pedeNascimento={pedeNascimento} onConfirmar={confirmarIdentidade} />;
  }

  if (screen === 'success' && savedRecord) {
    const firstName = savedRecord.pacienteNome?.split(' ')[0] || '';
    return (
      <div className="min-h-screen bg-surface py-8 sm:py-16 px-4">
        <div className="max-w-lg mx-auto text-center space-y-5 animate-fadeIn">
          <div className="w-[76px] h-[76px] rounded-full bg-brand text-white mx-auto flex items-center justify-center shadow-[0_6px_22px_rgba(166,124,82,.3)]">
            <CheckCircle2 className="w-9 h-9" />
          </div>
          <div>
            <h2 className="font-serif-luxury text-[32px] font-medium text-ink">Ficha enviada</h2>
            <p className="text-[15px] text-ink-soft mt-2 max-w-md mx-auto leading-relaxed">
              Obrigado, <strong className="text-ink">{firstName}</strong>. Suas informações foram registradas
              com segurança no prontuário digital da clínica.
            </p>
          </div>

          <div className="bg-white rounded-3xl shadow-[0_6px_22px_rgba(0,0,0,.06)] p-6 text-left space-y-5">
            <div>
              <span className="text-[13px] font-semibold text-brand">Seu atendimento</span>
              <div className="mt-2 space-y-2">
                <div className="flex justify-between text-[14px]">
                  <span className="text-muted">Procedimento</span>
                  <span className="font-semibold text-ink">{savedRecord.procedimentoNome}</span>
                </div>
                <div className="flex justify-between text-[14px]">
                  <span className="text-muted">Protocolo digital</span>
                  <span className="font-semibold text-ink" style={{ fontFamily: 'ui-monospace, Menlo, monospace' }}>
                    #{savedRecord.id.slice(-8).toUpperCase()}
                  </span>
                </div>
              </div>
            </div>

            {wasGenericLink && (
              <div className="bg-surface rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-ink font-semibold text-[14px]">
                  <Sparkles className="w-4 h-4 text-brand" />
                  Guarde este link — ele é só seu
                </div>
                <p className="text-[13px] text-muted leading-relaxed">
                  Use este link pessoal para voltar, revisar ou corrigir suas respostas até a sua consulta.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={personalLink}
                    className="w-full h-11 px-3 text-[13px] rounded-xl bg-white border border-[rgba(26,26,26,.1)] text-ink-soft select-all focus:outline-hidden"
                    style={{ fontFamily: 'ui-monospace, Menlo, monospace' }}
                  />
                  <button
                    type="button"
                    onClick={handleCopyPersonalLink}
                    className="w-11 h-11 rounded-xl bg-ink text-white flex items-center justify-center shrink-0 hover:bg-black transition-all"
                  >
                    {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                {selfWaUrl && (
                  <a
                    href={selfWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-emerald-700 hover:underline"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Enviar este link para o meu WhatsApp
                  </a>
                )}
              </div>
            )}

            <a
              href={waConfirmUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full h-[52px] rounded-2xl bg-whatsapp text-white hover:bg-whatsapp font-semibold text-[15px] shadow-xs active:scale-97 transition-all"
            >
              <MessageCircle className="w-[18px] h-[18px]" />
              Falar com a clínica no WhatsApp
            </a>

            <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-3 border-t border-[rgba(26,26,26,.07)] pt-4">
              <button
                type="button"
                onClick={() => setShowPdfModal(true)}
                className="flex items-center gap-2 text-[13px] text-brand hover:text-brand-hover font-semibold transition-colors"
              >
                <FileDown className="w-4 h-4" />
                Ver / baixar PDF da ficha
              </button>
              <span className="hidden sm:inline text-muted-light">•</span>
              <button
                type="button"
                onClick={() => setScreen('form')}
                className="flex items-center gap-2 text-[13px] text-muted hover:text-ink font-semibold transition-colors"
              >
                <Edit3 className="w-4 h-4" />
                Continuar editando respostas
              </button>
            </div>
          </div>
        </div>

        {showPdfModal && (
          // O PDF com a cor, as fontes e o logo da clínica (do espelho público do perfil).
          <ProvedorDaMarcaDosDocumentos perfil={clinicProfile}>
            <PrintableAnamnesisSheet
              mapasDeAreas={mapasDeAreas}
              record={savedRecord}
              clinicProfile={clinicProfile}
              onClose={() => setShowPdfModal(false)}
              viewerRole="paciente"
              orientationImage={resolveOrientationImage(template)}
              consentSections={resolveConsentTerm(template)}
            />
          </ProvedorDaMarcaDosDocumentos>
        )}
      </div>
    );
  }

  // screen === 'form'
  if (!template) return null;

  /**
   * Fechada quando houve atendimento realizado (`encerradaEm`, gravado pelo app da equipe) ou
   * quando a profissional já havia complementado a ficha no modelo antigo — este segundo campo
   * continua sendo honrado para nenhuma ficha travada hoje destravar.
   */
  const isLocked = !!existingRecord && anamneseFechada(existingRecord);

  // A confirmação de identidade da ficha fechada já aconteceu no servidor (tela 'confirmar'), antes
  // de a ficha chegar aqui. Fichas de cadastros sem CPF abrem direto — não há contra o que conferir.
  if (isLocked && existingRecord) {
    return (
      <div className="min-h-screen bg-surface">
        <div className="max-w-3xl mx-auto pt-6 sm:pt-12 px-3 sm:px-6 pb-3 text-center">
          <p className="text-[13px] text-ink-soft bg-white inline-block px-4 py-2 rounded-full border border-[rgba(26,26,26,.1)]">
            Seu atendimento já foi realizado — esta ficha virou documento do seu prontuário e não
            pode mais ser editada. Você ainda pode salvar o PDF com as suas respostas.
          </p>
        </div>
        <ProvedorDaMarcaDosDocumentos perfil={clinicProfile}>
          <PrintableAnamnesisSheet
            mapasDeAreas={mapasDeAreas}
            record={existingRecord}
            clinicProfile={clinicProfile}
            onClose={() => {}}
            viewerRole="paciente"
            orientationImage={resolveOrientationImage(template)}
            consentSections={resolveConsentTerm(template)}
          />
        </ProvedorDaMarcaDosDocumentos>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface py-6 sm:py-12 px-5 sm:px-6">
      <OnlinePatientAnamnesisForm
        template={template}
        generalQuestions={generalQuestions}
        clinicProfile={clinicProfile}
        initialPatient={initialPatient}
        existingRecord={existingRecord}
        prefillRespostasGerais={prefillGerais}
        professionalId={profissionalParam || undefined}
        mapaDeAreas={mapaDoTemplate(template, mapasDeAreas)}
        onSubmit={salvarPeloServidor}
        onSaved={handleSaved}
      />
    </div>
  );
};
