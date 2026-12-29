import React, { useEffect, useId, useState } from 'react';
import { AlertCircle, Check, ChevronDown, Download, IdCard, Loader2, Merge, Pencil, X } from 'lucide-react';
import { posso } from '../../lib/estadoDaClinica';
import { baixarCopiaDaPaciente } from '../../services/copiaDosDados';
import { Patient } from '../../types';
import { formatCpf, formatDateOnly } from '../../utils/formatters';
import { PatientFields, PatientFormValues, formToPatient, patientToForm } from './PatientFields';

interface PatientPersonalDataCardProps {
  patient: Patient;
  /** Ausente para quem só vê o cadastro. */
  onSalvar?: (patient: Patient) => Promise<void>;
  /** "Juntar com outro cadastro": ela tem dois, e os dados se completam um no outro. */
  onJuntar?: () => void;
}

/** Rótulo + valor no modo leitura. Campo vazio vira "Não informado", nunca um buraco na grade. */
const Campo: React.FC<{ rotulo: string; valor?: string; className?: string }> = ({
  rotulo,
  valor,
  className = '',
}) => (
  <div className={className}>
    <dt className="text-label font-semibold uppercase tracking-wider text-gray-400">{rotulo}</dt>
    <dd className={`text-sm mt-0.5 ${valor ? 'text-ink' : 'text-gray-300 italic'}`}>
      {valor || 'Não informado'}
    </dd>
  </div>
);

/**
 * Quadro de dados pessoais do paciente. Na maioria dos casos ele já vem preenchido pela anamnese
 * — é lá que o paciente digita nome, CPF, nascimento e contato —, e aqui a equipe corrige o que
 * veio errado ou completa o que faltou, sem precisar abrir uma ficha.
 *
 * O que é gravado é só o documento do paciente: as fichas e orçamentos já emitidos guardam o nome
 * e o contato que valiam no dia da emissão, e isso é proposital — documento já enviado não muda
 * retroativamente porque o cadastro mudou.
 *
 * Começa recolhido, numa linha só: ele fica logo abaixo do cabeçalho, e aberto empurraria as ações
 * rápidas e as abas para fora da primeira dobra. Recolher no meio de uma edição só esconde o
 * formulário — o que foi digitado continua lá ao abrir de novo.
 */
export const PatientPersonalDataCard: React.FC<PatientPersonalDataCardProps> = ({
  patient,
  onSalvar,
  onJuntar,
}) => {
  const conteudoId = useId();
  const [aberto, setAberto] = useState(false);
  const [editando, setEditando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [form, setForm] = useState<PatientFormValues>(() => patientToForm(patient));
  /**
   * "Baixar os dados dela": o ZIP com o cadastro e tudo o que é dela — o que a clínica entrega
   * quando a paciente pede os próprios dados (LGPD, art. 18). Ver services/copiaDosDados.ts.
   */
  const [baixando, setBaixando] = useState(false);
  const baixarDados = async () => {
    setBaixando(true);
    setErro(null);
    try {
      await baixarCopiaDaPaciente({ pacienteId: patient.id, nome: patient.nome });
    } catch (e) {
      console.error('Cópia dos dados da paciente:', e);
      setErro('Não foi possível montar a cópia dos dados dela agora. Tente de novo.');
    } finally {
      setBaixando(false);
    }
  };

  // Recarrega o formulário quando o paciente muda (ou quando um sync traz uma versão nova), mas
  // nunca no meio de uma edição — sobrescrever o que a pessoa está digitando é pior do que
  // mostrar por um instante um dado desatualizado.
  useEffect(() => {
    if (editando) return;
    setForm(patientToForm(patient));
    setErro(null);
  }, [patient, editando]);

  const alterar = (patch: Partial<PatientFormValues>) => setForm((atual) => ({ ...atual, ...patch }));

  const cancelar = () => {
    setEditando(false);
    setErro(null);
  };

  const salvar = async () => {
    if (!onSalvar) return;
    if (!form.nome.trim()) {
      setErro('O nome do paciente é obrigatório.');
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      await onSalvar(formToPatient(form, patient));
      setEditando(false);
    } catch (e) {
      setErro(`Não foi possível salvar: ${(e as Error).message}`);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <section className="glass-card rounded-sm">
      <h2>
        <button
          type="button"
          onClick={() => setAberto((a) => !a)}
          aria-expanded={aberto}
          aria-controls={conteudoId}
          className="w-full flex items-center gap-2 min-h-[52px] px-5 sm:px-6 text-left text-xs font-semibold uppercase tracking-widest text-brand"
        >
          <IdCard className="w-4 h-4" />
          Dados pessoais
          {editando && !aberto && (
            <span className="normal-case tracking-normal font-medium text-gray-400">
              · edição em andamento
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 ml-auto text-gray-400 transition-transform ${
              aberto ? 'rotate-180' : ''
            }`}
          />
        </button>
      </h2>

      <div id={conteudoId} hidden={!aberto} className="px-5 pb-5 sm:px-6 sm:pb-6">
        {erro && (
          <div className="mb-4 px-3 py-2 rounded-sm bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {erro}
          </div>
        )}

        {editando ? (
          <PatientFields values={form} onChange={alterar} idPrefix="paciente-edicao" />
        ) : (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            <Campo rotulo="Nome completo" valor={patient.nome} className="sm:col-span-2" />
            <Campo rotulo="Telefone / WhatsApp" valor={patient.contato} />
            <Campo rotulo="E-mail" valor={patient.email} />
            <Campo rotulo="Data de nascimento" valor={formatDateOnly(patient.dataNascimento)} />
            <Campo rotulo="CPF" valor={patient.cpf ? formatCpf(patient.cpf) : ''} />
            <Campo
              rotulo="Gênero"
              valor={
                patient.genero === 'feminino'
                  ? 'Feminino'
                  : patient.genero === 'masculino'
                  ? 'Masculino'
                  : ''
              }
            />
            <Campo rotulo="Endereço" valor={patient.endereco} className="sm:col-span-2" />
            <Campo rotulo="Observações" valor={patient.observacoes} className="sm:col-span-2" />
          </dl>
        )}

        <div className="flex justify-end gap-1.5 mt-5">
          {editando ? (
            <>
              <button
                type="button"
                onClick={cancelar}
                disabled={salvando}
                className="flex items-center gap-1.5 min-h-[40px] px-3 rounded-sm bg-white/70 border border-gray-200 text-xs font-medium text-gray-600 hover:text-ink transition-colors disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" />
                Cancelar
              </button>
              <button
                type="button"
                onClick={salvar}
                disabled={salvando}
                className="flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-sm bg-brand text-white text-xs font-semibold uppercase tracking-wider hover:bg-brand-hover transition-colors disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                {salvando ? 'Salvando...' : 'Salvar'}
              </button>
            </>
          ) : (
            <>
              {/* A cópia leva as fichas e as fotos: é de quem as alcança. */}
              {posso('saude') && <button
                type="button"
                onClick={() => void baixarDados()}
                disabled={baixando}
                title="Um arquivo ZIP com o cadastro, as fichas, os atendimentos, os orçamentos, os recibos e as fotos dela"
                className="flex items-center gap-1.5 min-h-[40px] px-3 rounded-sm text-xs font-medium text-gray-500 hover:text-brand transition-colors disabled:opacity-60"
              >
                {baixando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                {baixando ? 'Preparando a cópia…' : 'Baixar os dados dela'}
              </button>}
              {onJuntar && (
                <button
                  type="button"
                  onClick={onJuntar}
                  className="flex items-center gap-1.5 min-h-[40px] px-3 rounded-sm text-xs font-medium text-gray-500 hover:text-brand transition-colors"
                >
                  <Merge className="w-3.5 h-3.5" />
                  Juntar com outro cadastro
                </button>
              )}
              {onSalvar && <button
                type="button"
                onClick={() => setEditando(true)}
                className="flex items-center gap-1.5 min-h-[40px] px-3 rounded-sm bg-white/70 border border-gray-200 text-xs font-medium text-gray-600 hover:text-brand hover:border-brand/40 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
                Editar
              </button>}
            </>
          )}
        </div>
      </div>
    </section>
  );
};
