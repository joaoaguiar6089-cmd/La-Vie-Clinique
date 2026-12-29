import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentoDaClinica, ProvaDoAceite } from '../../types';
import type { ProvaPublica } from '../../services/documentoPublicoApi';
import { aparelhoLegivel, blocosDoTexto, codigoLegivel, type BlocoDoTexto } from '../../utils/documentosDaClinica';
import { cpfLegivel, formatCnpj } from '../../utils/recibos';
import { esperarFontesDosDocumentos } from '../../utils/marcaDosDocumentos';
import { formatarTelefone } from '../../utils/formatters';
import { clinicMonogram } from '../ClinicLogo';
import {
  ALTURA_UTIL,
  BRONZE,
  BRONZE_SOBRE_PRETO,
  CINZA,
  CINZA_CLARO,
  CONTENT_W,
  GAP,
  HAIRLINE,
  PAD_BOTTOM,
  PAD_X,
  PRETO,
  TEXTO_DETALHE,
  dataCurta,
  estiloDaPagina,
  estiloDoNumeroDaPagina,
  estiloDoRotulo,
  semQuebra,
} from '../documentos/estiloA4';
import { LogoDaFolha, useEstiloDaMarca, useMarcaDosDocumentos } from '../documentos/MarcaDosDocumentos';
import { Trechos } from './TextoDoDocumento';

/** O que a folha usa. Serve ao documento do painel e ao que a cliente recebe pelo link. */
export type DocumentoParaImprimir = Pick<
  DocumentoDaClinica,
  'id' | 'titulo' | 'nivel' | 'situacao' | 'versao' | 'texto' | 'codigo' | 'cliente' | 'clinica' | 'enviadoEm'
>;

/**
 * Data e hora do aceite, sempre no fuso de Brasília e com o fuso escrito: a prova é a mesma em
 * qualquer aparelho.
 */
export const dataHoraDaProva = (iso?: string): string => {
  const d = new Date(iso || '');
  if (isNaN(d.getTime())) return '';
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(d);
  return `${partes.replace(',', ' às')} (horário de Brasília)`;
};

const FONTE_DO_TEXTO = 11.5;

const Bloco: React.FC<{ bloco: BlocoDoTexto }> = ({ bloco }) => {
  if (bloco.tipo === 'titulo') {
    return (
      <div
        style={
          bloco.nivel === 1
            ? { fontFamily: 'var(--font-serif)', fontSize: 19, lineHeight: 1.25, color: PRETO, padding: '12px 0 8px' }
            : { fontSize: bloco.nivel === 2 ? 12.5 : 11.5, fontWeight: 700, lineHeight: 1.35, color: PRETO, padding: '10px 0 4px' }
        }
      >
        <Trechos trechos={bloco.trechos} />
      </div>
    );
  }
  if (bloco.tipo === 'item') {
    return (
      <div style={{ display: 'flex', gap: 8, fontSize: FONTE_DO_TEXTO, lineHeight: 1.6, color: TEXTO_DETALHE, padding: `0 0 4px ${bloco.recuado ? 22 : 6}px` }}>
        <span style={{ color: BRONZE, flexShrink: 0 }}>•</span>
        <span style={{ minWidth: 0 }}>
          <Trechos trechos={bloco.trechos} />
        </span>
      </div>
    );
  }
  return (
    <div style={{ fontSize: FONTE_DO_TEXTO, lineHeight: 1.6, color: TEXTO_DETALHE, padding: '0 0 9px', overflowWrap: 'anywhere' }}>
      {bloco.linhas.map((linha, i) => (
        <div key={i}>
          <Trechos trechos={linha} />
        </div>
      ))}
    </div>
  );
};

const Cabecalho: React.FC<{ d: DocumentoParaImprimir }> = ({ d }) => {
  const { logoUrl } = useMarcaDosDocumentos();
  const nome = d.clinica?.name || '';
  const linha = [formatCnpj(d.clinica?.cnpj) && `CNPJ ${semQuebra(formatCnpj(d.clinica?.cnpj))}`, d.clinica?.cityState].filter(Boolean).join(' • ');
  return (
    <div style={{ flexShrink: 0, paddingBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
          {logoUrl ? (
            <LogoDaFolha url={logoUrl} nome={nome} altura={46} larguraMaxima={160} />
          ) : (
            <div
              style={{
                width: 46, height: 46, background: PRETO, color: BRONZE_SOBRE_PRETO, fontFamily: 'var(--font-serif)', fontSize: 17,
                letterSpacing: '.06em', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}
            >
              {clinicMonogram(nome)}
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: 'var(--font-serif)', fontSize: 19, color: PRETO, lineHeight: 1.15 }}>{nome}</div>
            {linha && <div style={{ fontSize: 9, color: CINZA, marginTop: 3 }}>{linha}</div>}
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0, fontSize: 9.5, color: CINZA, lineHeight: 1.6 }}>
          {d.versao > 1 && <div>Versão {d.versao}</div>}
          {d.enviadoEm && <div>{dataCurta(d.enviadoEm)}</div>}
        </div>
      </div>
      <div style={{ height: 1, background: HAIRLINE, marginTop: 14 }} />
      <div style={{ ...estiloDoRotulo, marginTop: 16 }}>Documento</div>
      <div style={{ fontFamily: 'var(--font-serif)', fontSize: 25, lineHeight: 1.2, color: PRETO, marginTop: 4 }}>{d.titulo}</div>
    </div>
  );
};

const CabecalhoCompacto: React.FC<{ d: DocumentoParaImprimir }> = ({ d }) => (
  <div style={{ flexShrink: 0, paddingBottom: 10 }}>
    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16 }}>
      <div style={{ fontFamily: 'var(--font-serif)', fontSize: 13.5, color: PRETO }}>{d.titulo}</div>
      <div style={{ fontSize: 9.5, color: CINZA, flexShrink: 0 }}>{d.cliente?.nome}</div>
    </div>
    <div style={{ height: 1, background: HAIRLINE, marginTop: 8 }} />
  </div>
);

/** As linhas para assinar à mão, no documento que vai para o papel. */
const Assinaturas: React.FC<{ d: DocumentoParaImprimir }> = ({ d }) => {
  const linha = (nome: string, sub: string) => (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ borderTop: `1px solid ${PRETO}`, paddingTop: 6, fontSize: 11, color: PRETO, textAlign: 'center' }}>{nome}</div>
      <div style={{ fontSize: 9.5, color: CINZA, textAlign: 'center', marginTop: 2 }}>{sub}</div>
    </div>
  );
  const cpf = cpfLegivel(d.cliente?.cpf);
  const cnpj = formatCnpj(d.clinica?.cnpj);
  return (
    <div style={{ paddingTop: 26 }}>
      <div style={{ fontSize: FONTE_DO_TEXTO, color: TEXTO_DETALHE }}>
        Local e data da assinatura: ______________________________, ____ / ____ / ________
      </div>
      <div style={{ display: 'flex', gap: 40, marginTop: 64 }}>
        {linha(d.cliente?.nome || '', cpf ? `CPF ${semQuebra(cpf)}` : 'Cliente ou responsável legal')}
        {linha(d.clinica?.name || '', cnpj ? `CNPJ ${semQuebra(cnpj)}` : 'Clínica')}
      </div>
    </div>
  );
};

type Prova = ProvaPublica | ProvaDoAceite;

const COMO_SE_IDENTIFICOU: Record<Prova['identidade'], string> = {
  'cpf-e-nascimento': 'Pelo link pessoal, com CPF e data de nascimento conferidos',
  link: 'Pelo link pessoal da ficha',
  presencial: 'Assinatura à mão, no documento impresso',
};

/** A última folha: quem aceitou, quando, de onde e o código que prova que o texto é este. */
const FolhaDaProva: React.FC<{ d: DocumentoParaImprimir; prova: Prova }> = ({ d, prova }) => {
  const papel = prova.nivel === 'papel';
  const arquivos = 'arquivos' in prova ? prova.arquivos : undefined;
  const quantos = arquivos?.length ?? ('arquivosAssinados' in prova ? prova.arquivosAssinados : 0) ?? 0;
  const caminho = 'ipsDoCaminho' in prova ? prova.ipsDoCaminho : undefined;
  const linhas: [string, React.ReactNode][] = [
    ['Documento', `${d.titulo}, versão ${prova.versao}`],
    [papel ? 'Assinado por' : 'Aceito por', [prova.nome, cpfLegivel(prova.cpf) && `CPF ${semQuebra(cpfLegivel(prova.cpf))}`].filter(Boolean).join(', ')],
    ['Identificação', COMO_SE_IDENTIFICOU[prova.identidade]],
    ...(papel
      ? ([
          ['Data da assinatura', dataCurta(prova.assinadoEm)],
          ['Registrado em', dataHoraDaProva(prova.em)],
          ['Registrado por', prova.registradoPorNome],
        ] as [string, React.ReactNode][])
      : ([
          ['Data e hora', dataHoraDaProva(prova.em)],
          ['Endereço de internet (IP)', [prova.ip, caminho && caminho !== prova.ip ? `caminho: ${caminho}` : ''].filter(Boolean).join(' · ')],
          ['Aparelho', [aparelhoLegivel(prova.aparelho), prova.aparelho].filter(Boolean).join(' · ')],
          ['Nome digitado', prova.nomeDigitado],
        ] as [string, React.ReactNode][])),
    ['Código do texto (SHA-256)', <span style={{ fontFamily: 'monospace', fontSize: 10 }}>{codigoLegivel(prova.codigo)}</span>],
    ['Número do documento', <span style={{ fontFamily: 'monospace', fontSize: 10 }}>{semQuebra(d.id)}</span>],
  ];
  return (
    <>
      <CabecalhoCompacto d={d} />
      <div style={{ paddingTop: 8 }}>
        <div style={estiloDoRotulo}>Registro do aceite</div>
        <div style={{ fontFamily: 'var(--font-serif)', fontSize: 25, lineHeight: 1.2, color: PRETO, marginTop: 4 }}>
          {papel ? 'Documento assinado no papel' : 'Documento aceito pela internet'}
        </div>
      </div>
      <div style={{ marginTop: 10, borderTop: `1px solid ${HAIRLINE}` }}>
        {linhas
          .filter(([, valor]) => !!valor)
          .map(([rotulo, valor]) => (
            <div key={rotulo} style={{ display: 'flex', gap: 16, padding: '9px 0', borderBottom: `1px solid ${HAIRLINE}` }}>
              <div style={{ width: 170, flexShrink: 0, fontSize: 10.5, color: CINZA }}>{rotulo}</div>
              <div style={{ flex: 1, minWidth: 0, fontSize: 11.5, lineHeight: 1.5, color: PRETO, overflowWrap: 'anywhere' }}>{valor}</div>
            </div>
          ))}
      </div>
      {prova.assinatura && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 10.5, color: CINZA, marginBottom: 6 }}>Assinatura feita na tela</div>
          <div style={{ background: '#FFFFFF', border: `1px solid ${HAIRLINE}`, borderRadius: 8, padding: 10, width: 340, boxSizing: 'border-box' }}>
            <img src={prova.assinatura} alt={`Assinatura de ${prova.nome}`} style={{ display: 'block', maxWidth: '100%', maxHeight: 130, margin: '0 auto' }} />
          </div>
        </div>
      )}
      {papel && quantos > 0 && (
        <div style={{ marginTop: 8, fontSize: 10.5, color: CINZA, lineHeight: 1.6 }}>
          {arquivos
            ? arquivos.map((a) => (
                <div key={a.caminho} style={{ marginBottom: 6, overflowWrap: 'anywhere' }}>
                  <span style={{ color: PRETO }}>{a.nome}</span>
                  <br />
                  <span style={{ fontFamily: 'monospace', fontSize: 9 }}>{codigoLegivel(a.codigo)}</span>
                </div>
              ))
            : `${quantos === 1 ? 'A clínica guarda a cópia assinada' : `A clínica guarda a cópia assinada, em ${quantos} arquivos`} deste documento.`}
        </div>
      )}
      <div style={{ marginTop: 10, fontSize: 9.5, lineHeight: 1.65, color: CINZA }}>
        Este registro foi feito pelo sistema no momento do {papel ? 'anexo do documento assinado' : 'aceite'} e não pode ser alterado depois. O
        código acima é calculado a partir do título, da versão e do texto do documento: se uma letra mudar, o código muda.
        {!papel && (
          <>
            {' '}
            Ao aceitar, as partes reconhecem este meio como forma de comprovar a autoria e a integridade do documento, nos termos do art. 10, § 2º, da
            Medida Provisória nº 2.200-2, de 2001.
          </>
        )}
      </div>
    </>
  );
};

const Rodape: React.FC<{ d: DocumentoParaImprimir; pagina: number; total: number }> = ({ d, pagina, total }) => (
  <>
    <div style={{ position: 'absolute', left: PAD_X, bottom: PAD_BOTTOM / 2, fontSize: 8, color: CINZA_CLARO, maxWidth: CONTENT_W - 60, whiteSpace: 'nowrap', overflow: 'hidden' }}>
      {d.codigo ? `Código ${d.codigo}` : [d.clinica?.address, formatarTelefone(d.clinica?.phone)].filter(Boolean).join(' • ')}
    </div>
    <div style={estiloDoNumeroDaPagina}>
      {pagina}/{total}
    </div>
  </>
);

/**
 * O documento em folhas A4 (`data-pdf-page`), com o registro do aceite na última.
 *
 * Os blocos são medidos num espelho invisível, na largura da folha, e distribuídos: um título nunca
 * fica sozinho no pé da página, e um bloco nunca é cortado ao meio.
 */
export const PaginasDoDocumento: React.FC<{
  documento: DocumentoParaImprimir;
  prova?: Prova | null;
  /** Com as linhas de assinatura no fim: o que vai para o papel. */
  paraAssinar?: boolean;
}> = ({ documento: d, prova, paraAssinar = false }) => {
  const estiloDaMarca = useEstiloDaMarca();
  const { logoUrl } = useMarcaDosDocumentos();
  const blocos = useMemo(() => blocosDoTexto(d.texto || ''), [d.texto]);
  const espelhoRef = useRef<HTMLDivElement>(null);
  /** Índices dos blocos de cada folha. O bloco `blocos.length` é o das assinaturas. */
  const [folhas, setFolhas] = useState<number[][]>([]);

  useEffect(() => {
    let vivo = true;
    const medir = () => {
      const espelho = espelhoRef.current;
      if (!vivo || !espelho) return;
      const alturas = Array.from(espelho.children, (f) => (f as HTMLElement).getBoundingClientRect().height);
      const [primeiro, compacto, ...dosBlocos] = alturas;
      const novas: number[][] = [[]];
      let livre = ALTURA_UTIL - primeiro - GAP;
      const caber = (h: number) => h <= livre;
      for (let i = 0; i < dosBlocos.length; i++) {
        // Um título (ou dois seguidos) anda junto com o que vem embaixo dele.
        let junto = dosBlocos[i];
        for (let j = i; blocos[j]?.tipo === 'titulo' && j + 1 < dosBlocos.length; j++) junto += dosBlocos[j + 1];
        const folha = novas[novas.length - 1];
        if (!caber(Math.min(junto, ALTURA_UTIL - compacto - GAP)) && folha.length > 0) {
          novas.push([]);
          livre = ALTURA_UTIL - compacto - GAP;
        }
        novas[novas.length - 1].push(i);
        livre -= dosBlocos[i];
      }
      setFolhas(novas);
    };
    medir();
    // As fontes da clínica e o logo chegam depois, e mudam as alturas.
    void esperarFontesDosDocumentos().then(medir);
    const logo = espelhoRef.current?.querySelector('img');
    logo?.addEventListener('load', medir);
    return () => {
      vivo = false;
      logo?.removeEventListener('load', medir);
    };
  }, [blocos, paraAssinar, d.titulo, d.versao, logoUrl]);

  const total = folhas.length + (prova ? 1 : 0);
  return (
    <>
      <div aria-hidden="true" style={{ height: 0, overflow: 'hidden', width: CONTENT_W, position: 'absolute', visibility: 'hidden' }}>
        <div ref={espelhoRef} style={{ width: CONTENT_W, fontFamily: 'var(--font-sans)', ...estiloDaMarca }}>
          <div style={{ display: 'flow-root' }}>
            <Cabecalho d={d} />
          </div>
          <div style={{ display: 'flow-root' }}>
            <CabecalhoCompacto d={d} />
          </div>
          {blocos.map((b, i) => (
            <div key={i} style={{ display: 'flow-root' }}>
              <Bloco bloco={b} />
            </div>
          ))}
          {paraAssinar && (
            <div style={{ display: 'flow-root' }}>
              <Assinaturas d={d} />
            </div>
          )}
        </div>
      </div>
      {folhas.map((indices, p) => (
        <div key={p} data-pdf-page style={{ ...estiloDaPagina, ...estiloDaMarca }}>
          {p === 0 ? <Cabecalho d={d} /> : <CabecalhoCompacto d={d} />}
          <div>
            {indices.map((i) => (i < blocos.length ? <Bloco key={i} bloco={blocos[i]} /> : <Assinaturas key={i} d={d} />))}
          </div>
          <Rodape d={d} pagina={p + 1} total={total} />
        </div>
      ))}
      {prova && folhas.length > 0 && (
        <div data-pdf-page style={{ ...estiloDaPagina, ...estiloDaMarca }}>
          <FolhaDaProva d={d} prova={prova} />
          <Rodape d={d} pagina={total} total={total} />
        </div>
      )}
    </>
  );
};
