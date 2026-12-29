import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, Scale, Trash2 } from 'lucide-react';
import type { ClinicProfile, ModeloDeDocumento, NivelDoAceite, TipoDeDocumento } from '../../types';
import { excluirModeloDeDocumento, mensagemDoErroDoDocumento, novoIdDeModelo, salvarModeloDeDocumento } from '../../services/documentosDaClinica';
import {
  camposDesconhecidos,
  clinicaDoPerfil,
  hojeNaClinica,
  lacunasDoTexto,
  NIVEIS_DO_ACEITE,
  textoDoDocumento,
  TIPOS_DE_DOCUMENTO,
} from '../../utils/documentosDaClinica';
import { MODELOS_PRONTOS } from '../../utils/modelosDeDocumento';
import { ConfirmDialog, type ConfirmRequest } from '../ConfirmDialog';
import { SidePanel } from '../common/SidePanel';
import { AbasSublinhadas, AvisoTinta, BotaoPilula, CampoTinta, INPUT_TINTA, PilulasDeEscolha, RotuloTinta, Selo } from '../common/Tinta';
import { CampoDoTexto } from './CampoDoTexto';
import { TextoDoDocumento } from './TextoDoDocumento';

const CLIENTE_DE_EXEMPLO = {
  nome: 'Maria de Exemplo',
  cpf: '12345678909',
  dataNascimento: '1990-05-20',
  endereco: 'Rua das Flores, 100, Centro',
  contato: '11999990000',
};
const VALORES_DE_EXEMPLO = {
  procedimentos: 'Limpeza de pele (3 sessões)',
  valor: 'R$ 450,00 (quatrocentos e cinquenta reais)',
  pagamento: 'Pix, R$ 450,00',
};

/**
 * Cria ou muda um modelo. Enquanto está em revisão, ele não aparece para enviar: marcar como pronto
 * exige que não sobre nenhuma lacuna e, no contrato, pergunta pelo advogado.
 *
 * Mudar um modelo não mexe em documento já feito com ele: cada um guarda o próprio texto.
 */
export const EditorDeModelo: React.FC<{
  modelo: ModeloDeDocumento | null;
  clinic: ClinicProfile;
  /** Quem não edita modelos (recepção, financeiro) só lê. */
  somenteLeitura?: boolean;
  onFechar: () => void;
}> = ({ modelo, clinic, somenteLeitura, onFechar }) => {
  const [nome, setNome] = useState(modelo?.nome || '');
  const [tipo, setTipo] = useState<TipoDeDocumento>(modelo?.tipo || 'outro');
  const [nivel, setNivel] = useState<NivelDoAceite>(modelo?.nivel || 'reforcado');
  const [texto, setTexto] = useState(modelo?.texto || '');
  const [aba, setAba] = useState<'texto' | 'previa'>(somenteLeitura ? 'previa' : 'texto');
  /** O modelo novo começa escolhendo de onde: em branco ou de um pronto. */
  const [escolhido, setEscolhido] = useState(!!modelo);
  const [confirmacao, setConfirmacao] = useState<ConfirmRequest | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  // Mexeu no que o aviso apontava: ele sai, e volta se ainda faltar algo.
  useEffect(() => setErro(''), [nome, tipo, texto]);

  const lacunas = lacunasDoTexto(texto);
  const desconhecidos = camposDesconhecidos(texto);
  const previa = useMemo(
    () =>
      textoDoDocumento({ textoBase: texto, valores: VALORES_DE_EXEMPLO }, { cliente: CLIENTE_DE_EXEMPLO, clinica: clinicaDoPerfil(clinic), hoje: hojeNaClinica() }).texto,
    [texto, clinic]
  );

  const salvar = async (rascunho: boolean) => {
    if (!nome.trim()) return setErro('Dê um nome ao modelo.');
    if (!texto.trim()) return setErro('Escreva o texto do modelo.');
    setErro('');
    setSalvando(true);
    try {
      const agora = new Date().toISOString();
      await salvarModeloDeDocumento({
        id: modelo?.id || novoIdDeModelo(),
        nome: nome.trim(),
        tipo,
        nivel,
        texto,
        rascunho,
        createdAt: modelo?.createdAt || agora,
      });
      onFechar();
    } catch (e) {
      setErro(mensagemDoErroDoDocumento(e));
      setSalvando(false);
    }
  };

  const marcarComoPronto = () => {
    if (desconhecidos.length) return setErro(`O texto tem ${desconhecidos.join(', ')}, que não é um campo do sistema. Corrija ou tire as chaves.`);
    if (lacunas.length) return setErro(`Falta completar no texto: ${lacunas.join(' ')}`);
    if (tipo !== 'contrato') return void salvar(false);
    setConfirmacao({
      titulo: 'Um advogado já revisou este contrato?',
      mensagem: 'O contrato define direitos e obrigações da clínica. Marque como pronto depois da revisão. Até lá, ele fica guardado e não aparece para enviar.',
      textoConfirmar: 'Já foi revisado',
      textoCancelar: 'Ainda não',
      tom: 'neutro',
      icone: Scale,
      onConfirmar: () => void salvar(false),
      onCancelar: () => setConfirmacao(null),
    });
  };

  const excluir = () =>
    modelo &&
    setConfirmacao({
      titulo: `Excluir o modelo “${modelo.nome}”?`,
      mensagem: 'Os documentos já feitos com ele continuam como estão.',
      textoConfirmar: 'Excluir',
      onConfirmar: async () => {
        try {
          await excluirModeloDeDocumento(modelo);
          onFechar();
        } catch (e) {
          setErro(mensagemDoErroDoDocumento(e));
        }
      },
    });

  const comecarDe = (chave: string | null) => {
    const pronto = MODELOS_PRONTOS.find((m) => m.chave === chave);
    if (pronto) {
      setNome(pronto.nome);
      setTipo(pronto.tipo);
      setNivel(pronto.nivel);
      setTexto(pronto.texto);
    }
    setEscolhido(true);
  };

  if (!escolhido) {
    return (
      <SidePanel aberto onFechar={onFechar} titulo="Novo modelo" sobretitulo="Documentos" subtitulo="Comece em branco ou de um texto pronto.">
        <div className="px-5 sm:px-8 py-5 flex flex-col gap-2.5">
          {[{ chave: null, nome: 'Em branco', descricao: 'Escreva o seu ou cole o texto que você já usa.' }, ...MODELOS_PRONTOS].map((m) => (
            <button
              key={m.nome}
              type="button"
              onClick={() => comecarDe(m.chave)}
              className="text-left rounded-2xl bg-card border border-ink/10 p-4 hover:border-ink/30 transition-colors"
            >
              <span className="block text-[16px] font-semibold text-ink">{m.nome}</span>
              <span className="block text-[14px] text-ink-soft mt-0.5 leading-snug">{m.descricao}</span>
            </button>
          ))}
        </div>
      </SidePanel>
    );
  }

  return (
    <>
      <SidePanel
        aberto
        onFechar={onFechar}
        titulo={somenteLeitura ? nome : modelo ? 'Editar modelo' : 'Novo modelo'}
        sobretitulo="Documentos"
        largura="larga"
        bloqueado={salvando}
        alterado={texto !== (modelo?.texto || '')}
        rodape={
          somenteLeitura ? undefined : (
            <div className="flex flex-col gap-2.5">
              {erro && <AvisoTinta tom="erro">{erro}</AvisoTinta>}
              <div className="flex items-center justify-end gap-2.5">
                <BotaoPilula tom="contorno" onClick={() => salvar(modelo ? modelo.rascunho || lacunas.length > 0 : true)} disabled={salvando}>
                  Salvar
                </BotaoPilula>
                {(!modelo || modelo.rascunho) && (
                  <BotaoPilula icone={salvando ? Loader2 : CheckCircle2} onClick={marcarComoPronto} disabled={salvando}>
                    Marcar como pronto
                  </BotaoPilula>
                )}
              </div>
            </div>
          )
        }
      >
        <div className="px-5 sm:px-8 py-5 flex flex-col gap-5">
          {!somenteLeitura && (
            <>
              {lacunas.length > 0 && (
                <AvisoTinta tom="alerta">
                  {lacunas.length === 1 ? 'Falta 1 trecho' : `Faltam ${lacunas.length} trechos`} para completar. Eles estão entre colchetes, com a palavra “preencher”. O modelo só
                  aparece para enviar depois de completo e marcado como pronto.
                </AvisoTinta>
              )}
              <CampoTinta rotulo="Nome do modelo" htmlFor="modelo-nome">
                <input id="modelo-nome" type="text" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} placeholder="Contrato de prestação de serviços" className={INPUT_TINTA} />
              </CampoTinta>
              <div>
                <RotuloTinta>O que ele é</RotuloTinta>
                <PilulasDeEscolha<TipoDeDocumento>
                  rotulo="O que ele é"
                  opcoes={(Object.keys(TIPOS_DE_DOCUMENTO) as TipoDeDocumento[]).map((t) => ({ id: t, rotulo: TIPOS_DE_DOCUMENTO[t] }))}
                  valor={tipo}
                  onMudar={(t) => t && setTipo(t)}
                />
              </div>
              <EscolhaDoNivel valor={nivel} onMudar={setNivel} />
              <AbasSublinhadas
                abas={[
                  { id: 'texto' as const, rotulo: 'Escrever' },
                  { id: 'previa' as const, rotulo: 'Ver como fica' },
                ]}
                ativa={aba}
                onSelecionar={setAba}
              />
            </>
          )}
          {aba === 'texto' ? (
            <CampoDoTexto id="modelo-texto" valor={texto} onMudar={setTexto} />
          ) : (
            <div>
              <Selo className="bg-line-soft text-[#3A3833] mb-3">Com os dados de uma cliente de exemplo</Selo>
              <div className="rounded-2xl bg-white border border-ink/10 p-5 sm:p-7">
                <h2 className="font-serif-luxury text-[24px] leading-tight mb-4">{nome}</h2>
                <TextoDoDocumento texto={previa} destacarLacunas />
              </div>
            </div>
          )}
          {modelo && !somenteLeitura && (
            <button type="button" onClick={excluir} disabled={salvando} className="self-start min-h-[44px] inline-flex items-center gap-1.5 text-[14px] font-semibold text-danger">
              <Trash2 className="w-4 h-4" />
              Excluir o modelo
            </button>
          )}
        </div>
      </SidePanel>
      <ConfirmDialog pedido={confirmacao} onFechar={() => setConfirmacao(null)} />
    </>
  );
};

/** Os três níveis de aceite, com a frase que diz para que serve o escolhido. */
export const EscolhaDoNivel: React.FC<{ valor: NivelDoAceite; onMudar: (n: NivelDoAceite) => void }> = ({ valor, onMudar }) => (
  <div>
    <RotuloTinta>Como ela aceita</RotuloTinta>
    <PilulasDeEscolha<NivelDoAceite>
      rotulo="Como ela aceita"
      opcoes={(Object.keys(NIVEIS_DO_ACEITE) as NivelDoAceite[]).map((n) => ({ id: n, rotulo: NIVEIS_DO_ACEITE[n].rotulo }))}
      valor={valor}
      onMudar={(n) => n && onMudar(n)}
    />
    <p className="text-[14px] text-ink-soft mt-2 leading-snug">{NIVEIS_DO_ACEITE[valor].descricao}</p>
  </div>
);
