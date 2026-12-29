export interface Professional {
  id: string;
  name: string; // e.g. "Dra. Marcella Ribeiro"
  registryNumber: string; // e.g. "CRBM 28.450" or "CRM 184.920"
  title: string; // e.g. "Biomédica Esteta" or "Dermatologista"
  specialty?: string;
  phone?: string;
  instagram?: string;
  photoUrl?: string;
  email?: string; // E-mail de login (Firebase Auth) — ausente = ainda sem conta de acesso
  uid?: string; // UID do Firebase Auth vinculado, presente somente após "Criar login"
  isAdmin?: boolean; // Concede acesso administrativo (gerenciar contas de outras profissionais)
}

/**
 * Quem trabalha na clínica sem atender: a recepção e o financeiro. Fica fora de `professionals`,
 * que é a lista de quem aparece na agenda, no catálogo, nos orçamentos e no espelho público.
 */
export interface PessoaDeApoio extends Professional {
  papel: 'recepcao' | 'financeiro';
}

// ==========================================
// MAPA DE ÁREAS DO PROCEDIMENTO — TIPOS
// ==========================================

/**
 * Uma vista do mapa — "Frente", "Costas", "Rosto". O nome é livre: a depilação a laser usa duas, o
 * botox usa uma só, e cada clínica decide as suas no cadastro do procedimento.
 *
 * Cada vista tem uma foto para mulher e outra para homem. As duas são independentes: as áreas
 * guardam coordenadas relativas à imagem, e cada foto tem o seu próprio desenho (ver
 * `AreaDoProcedimento.desenhos`). Trocar uma foto por outra de proporção diferente deslocaria o
 * desenho dela — por isso a troca é travada na proporção atual, no envio.
 */
export interface VistaDoMapa {
  id: string;
  nome: string;
  fotoFemininaUrl?: string;
  fotoMasculinaUrl?: string;
}

/**
 * O contorno de uma área numa foto.
 *
 * As coordenadas são **relativas à imagem** (0–1), não em pixels — é isso que deixa o mesmo desenho
 * servir ao manequim gigante do cadastro e ao pequeno do celular.
 */
export interface DesenhoDaArea {
  /**
   * Uma ou mais formas fechadas, cada uma como `[x1,y1,x2,y2,...]` em 0–1 com 3 casas decimais.
   * Mais de uma porque várias regiões são simétricas e descontínuas: "Axilas" são duas manchas,
   * "Maçã do Rosto" são duas. Um contorno em U ligando os dois lados seria mentira anatômica.
   */
  formas: number[][];
  /** Posição do botão arrastada à mão, em 0–1. Ausente = o anel calcula sozinho. */
  botao?: { x: number; y: number };
}

/**
 * Uma área de um procedimento que exige seleção de área — "Axilas" dentro de "Depilação a Laser",
 * "Glabela" dentro de "Botox". Tem nome e preço próprios: no orçamento, cada área escolhida vira
 * uma linha.
 *
 * Mora dentro do próprio `Procedure` (e não numa coleção à parte): um polígono simplificado ocupa
 * ~500 bytes, longe do teto de 1 MB do documento; apagar o procedimento apaga as áreas junto, sem
 * órfãos; e o catálogo já vive em memória, então o mapa monta sem leitura extra.
 *
 * Uma área fica numa vista só e é desenhada **separadamente** na foto de mulher e na de homem — as
 * silhuetas são diferentes, e o mesmo contorno cairia fora do lugar numa delas.
 */
export interface AreaDoProcedimento {
  id: string;
  nome: string;
  vistaId: string;
  price: number;
  promotionalPrice?: number;
  priceNote?: string;
  duration?: string;
  /** Sessões que o valor cobre, como em `Procedure.sessoesInclusas`. Ausente = 1. */
  sessoesInclusas?: number;
  desenhos: Partial<Record<PatientGender, DesenhoDaArea>>;
}

/**
 * Referência enxuta a uma área, para quem só precisa saber *qual* foi escolhida.
 *
 * Guarda o nome junto com o ID de propósito: a ficha de uma paciente atendida em março precisa
 * continuar dizendo "Virilha Completa" mesmo que a área seja renomeada ou saia do catálogo depois
 * — mesma razão pela qual `QuoteItem` espelha `profissionalNome`.
 *
 * Referências gravadas antes do mapa morar no procedimento só têm `procedureId`: cada área era um
 * procedimento. A conversão dá à área o mesmo ID do procedimento antigo, então `chaveDaRef()` acha
 * a área nos dois formatos.
 */
export interface LaserAreaRef {
  procedureId: string;
  areaId?: string;
  nomeCurto: string;
}

/**
 * **Legado.** Formato antigo das áreas, quando cada área de laser era um procedimento e o manequim
 * (sem sexo) ficava nas Configurações. Só é lido pela conversão em `AreaDoProcedimento`.
 */
export type LaserVista = 'frente' | 'costas';

/** **Legado.** Ver `LaserVista`. */
export interface LaserArea {
  id: string;
  vista: LaserVista;
  formas: number[][];
  botao?: { x: number; y: number };
}

/**
 * **Legado.** Textos que as áreas de laser herdavam das Configurações quando eram procedimentos
 * separados. Com as áreas dentro do procedimento, esses textos são do próprio procedimento; a
 * conversão os copia para lá. Continua sendo lido por `resolverCamposDoLaser()` para quem ainda
 * não converteu.
 */
export interface LaserCategoryDefaults {
  description?: string;
  recoveryTime?: string;
  contraindications?: string;
  idealCandidate?: string;
}

/**
 * O mapa de um procedimento, como a página sem login o enxerga.
 *
 * Leva só o necessário para desenhar e escolher: **nunca preço**, que é a mesma razão pela qual
 * `clinic_settings/public_profile` não leva os e-mails da equipe.
 */
export interface MapaDeAreasPublico {
  procedureId: string;
  titulo: string;
  categoria: string;
  vistas: VistaDoMapa[];
  areas: {
    id: string;
    nome: string;
    vistaId: string;
    desenhos: Partial<Record<PatientGender, DesenhoDaArea>>;
  }[];
}

/**
 * Espelho público dos mapas, em `clinic_settings/laser_body_map`.
 *
 * Existe porque `procedures` exige login para leitura (`firestore.rules`) e a paciente preenche a
 * anamnese sem conta — sem este documento, a página pública não enxerga área nenhuma. O nome do
 * documento ficou o de quando só a depilação a laser tinha mapa: é ele que as regras já liberam
 * para leitura pública.
 */
export interface EspelhoDosMapas {
  mapas: MapaDeAreasPublico[];
  updatedAt?: string;
}

/** Os lugares onde a capa do procedimento aparece — cada um tem o seu formato de frame. */
export type VisualizacaoDaFoto = 'menu' | 'catalogo' | 'cartao';

/**
 * Posição da foto dentro do frame de uma visualização, sem cortar o arquivo.
 *
 * `x` e `y` vão de 0 a 100 e valem como no `object-position`: 0 encosta a borda esquerda (ou de
 * cima) da foto na do frame, 100 a direita (ou de baixo). `zoom` 1 é a foto cobrindo o frame
 * inteiro; acima disso ela aproxima, abaixo ela encolhe para caber, e o que sobra do frame fica
 * preto. Em proporção e não em pixels porque o mesmo ajuste serve ao frame do editor, ao card da
 * tela e à página exportada, que têm tamanhos diferentes.
 */
export interface EnquadramentoDaFoto {
  x: number;
  y: number;
  zoom: number;
  /** Giro da foto neste lugar, em graus no sentido horário: 0, 90, 180 ou 270. Ausente = 0. */
  giro?: number;
  /**
   * Largura / altura da foto original. Só a foto girada ou encolhida precisa dela: sem cobrir o
   * frame, o tamanho dela lá dentro depende do formato da própria foto. Ausente, a foto é desenhada
   * sem giro e com zoom de no mínimo 1, como antes de existir o giro.
   */
  proporcao?: number;
}

/** Ajuste de uma foto em cada visualização. Visualização ausente = foto centralizada. */
export type EnquadramentosDaFoto = Partial<Record<VisualizacaoDaFoto, EnquadramentoDaFoto>>;

export interface Procedure {
  id: string;
  title: string;
  /**
   * "Foco / Aplicação": as variações de um mesmo procedimento — na Harmonização Glútea,
   * "Trocanter", "Volume", "Celulite"; na Avaliação, o procedimento que a cliente quer avaliar.
   *
   * É a clínica que cadastra a lista; o agendamento, o orçamento e o relatório escolhem um ou mais
   * (`Attendance.focos`, `QuoteItem.focos`, `EvaluationRecord.focos`), e a ficha-modelo do relatório
   * pode valer só para alguns (`EvaluationTemplate.focosPorProcedimento`). Ausente ou vazia = o
   * procedimento não tem variações, e nenhum desses lugares pergunta o foco.
   */
  focos?: string[];
  subtitle?: string;
  category: string;
  description: string;
  price: number;
  promotionalPrice?: number;
  priceNote?: string; // e.g. "por sessão", "a partir de", "pacote 3 sessões", "área"
  isStartingPrice?: boolean; // Quando true, exibe a opção "A partir de" antes do valor
  duration?: string; // e.g. "45 min", "1h 30min"
  sessionsRecommended?: string; // e.g. "1 a 3 sessões anuais", "4 a 6 sessões quinzenais"
  /**
   * Quantas sessões o valor do procedimento cobre — "10 sessões" de laser. Só existe quando são 2
   * ou mais; ausente = 1 sessão.
   *
   * É o número que o orçamento usa para nascer com "Mais de 1 sessão" marcada e a quantidade
   * preenchida (continua editável lá). Separado de `sessionsRecommended` porque aquele é texto
   * livre para o catálogo ("1 a 3 sessões anuais") e não dá para ler um número confiável dele.
   */
  sessoesInclusas?: number;
  recoveryTime?: string; // e.g. "Sem downtime", "24 a 48h com leve vermelhidão"
  images: string[];
  /**
   * Ajuste de cada foto no menu, no catálogo e no cartão — na mesma ordem de `images`, `null` (ou
   * posição faltando) para a foto que segue centralizada.
   *
   * Lista paralela, e não chave pela URL da foto: a foto recém-enviada é um dataURL que vira link do
   * Storage ao salvar, e remover a capa promove a segunda foto levando o ajuste dela junto.
   */
  enquadramentosDasFotos?: (EnquadramentosDaFoto | null)[];
  benefits: string[];
  areasTreated?: string[];
  contraindications?: string;
  idealCandidate?: string;
  isFeatured?: boolean;
  /**
   * Antigo "Detalhes para orçamento" (produto, unidades...). Saiu do cadastro e o orçamento não lê
   * mais; fica no tipo só porque procedimentos antigos ainda podem tê-lo gravado.
   */
  quoteDetails?: QuoteItemDetail[];
  /**
   * Quantos dias entre uma sessão e a seguinte, num plano de sessões.
   *
   * É o que a ficha da paciente usa para sugerir a data da próxima. Ausente = o padrão de
   * `INTERVALO_PADRAO_DIAS` (30 dias). Não bloqueia nada: é sugestão, e agendar fora do
   * intervalo continua sendo decisão da clínica.
   */
  intervaloEntreSessoesDias?: number;
  /**
   * O que a paciente precisa fazer (ou evitar) antes de vir — "não depilar com cera nos 30 dias
   * anteriores", "venha sem maquiagem". Aparece na página do link de confirmação que a cliente
   * recebe pelo WhatsApp (`textoDasOrientacoes`).
   *
   * Separado de `contraindications` de propósito: contraindicação é motivo para **não** fazer o
   * procedimento; isto é preparo para quem já vai fazer.
   */
  orientacoesPreProcedimento?: string;
  assignedDoctorIds?: string[]; // IDs of assigned doctors
  assignedDoctorNames?: string[]; // Names/credentials for display or custom entry
  /**
   * "Exige seleção de área": o procedimento é vendido por área — depilação a laser, botox por
   * região. Marcado, ele guarda as fotos (`vistasDoMapa`) e as áreas (`areasDoMapa`), e a ficha da
   * paciente e o orçamento abrem o mapa para escolher.
   */
  exigeSelecaoDeArea?: boolean;
  vistasDoMapa?: VistaDoMapa[];
  areasDoMapa?: AreaDoProcedimento[];
  /**
   * **Legado.** A região deste procedimento no manequim antigo, de quando cada área de laser era
   * um procedimento. Só a conversão em `areasDoMapa` lê.
   */
  laserAreas?: LaserArea[];
  /**
   * Some do catálogo e de toda lista, mas continua no banco. É o destino dos procedimentos de área
   * antigos depois da conversão: apagar de verdade tiraria do alcance de quem precisar conferir o
   * que havia neles.
   */
  arquivado?: boolean;
  /** O procedimento que recebeu este como área, na conversão. */
  arquivadoEmFavorDe?: string;
  order: number;
  createdAt: string;
  updatedAt?: string;
}

/**
 * Um dia do expediente da clínica. `abre` ausente = fechado nesse dia.
 *
 * Lista de objetos e não matriz indexada por dia: o Firestore não aceita array dentro de array, e
 * um registro com `diaSemana` explícito sobrevive a backup reimportado fora de ordem.
 */
export interface AgendaExpedienteDia {
  diaSemana: number; // 0 = domingo … 6 = sábado
  abre?: string; // HH:MM
  fecha?: string; // HH:MM
  /**
   * Pausa do almoço. As duas juntas ou nenhuma — meia pausa não quer dizer nada.
   *
   * Como o expediente, ela **não bloqueia**: pinta de cinza e some da lista de horários livres,
   * mas encaixar às 12h30 continua gravável. Quem decide abrir exceção é a clínica.
   */
  almocoInicio?: string; // HH:MM
  almocoFim?: string; // HH:MM
}

/**
 * Uma sala ou equipamento da clínica — "Sala 1", "Sala laser", "Cabine de bronzeamento".
 *
 * Existe por causa do equipamento, não da parede: o laser é um aparelho só, e duas pacientes
 * marcadas para ele no mesmo horário é um problema que a agenda por profissional não pega (são
 * duas profissionais diferentes, cada uma com a sua coluna livre).
 */
export interface AgendaSala {
  id: string;
  nome: string;
}

/** Os pares de fontes que a clínica escolhe para os documentos — ver `PARES_DE_FONTES`. */
export type FontesDosDocumentos = 'classica' | 'editorial' | 'moderna' | 'delicada';

export interface ClinicProfile {
  name: string;
  tagline: string;
  professionalName?: string; // legacy fallback
  professionalTitle?: string;
  registryNumber?: string;
  professionals: Professional[]; // Clinical team & registered doctors
  equipeDeApoio?: PessoaDeApoio[]; // Recepção e financeiro — nunca vai para o espelho público
  /**
   * Os uids das profissionais com login — a lista que as regras do Firestore conferem para liberar
   * o painel. Gravada por `saveClinicProfileToDb` e conferida pelo servidor; nunca editar à mão.
   * Ver `utils/equipe.ts`.
   */
  equipeUids?: string[];
  phone: string; // WhatsApp
  email?: string;
  instagram: string;
  address: string;
  cityState: string;
  /**
   * O link do Google Maps da clínica, como foi colado nos Ajustes. Vai na confirmação do WhatsApp e no
   * mapa da página do agendamento. Ler sempre por `linkDoGoogleMaps` (`utils/mensagensDoWhatsApp.ts`).
   */
  googleMapsUrl?: string;
  /** CNPJ de quem emite — sai no rodapé da nota de recibo. Opcional; guardado só com os dígitos. */
  cnpj?: string;
  /**
   * Endereço público do app, usado como base dos links enviados à paciente (ficha de anamnese,
   * orçamento, agendamento e QR Code do catálogo). Vazio = usa `ENDERECO_DO_SITE`.
   * Ver `utils/publicLinks.ts`.
   */
  publicBaseUrl?: string;
  logoUrl?: string;
  /**
   * A cor de destaque dos documentos (orçamento, recibo, fichas, catálogo), em `#RRGGBB`. Vazio ou
   * ausente = o bronze de sempre. Gravada como string vazia, e não apagada, ao voltar ao padrão: o
   * perfil é salvo com `merge`, e uma chave removida manteria a cor antiga no banco.
   * Ver `utils/marcaDosDocumentos.ts`.
   */
  corDosDocumentos?: string;
  /** O par de fontes dos documentos. Ausente = `classica` (a de sempre). */
  fontesDosDocumentos?: FontesDosDocumentos;
  /** O logo no cabeçalho dos documentos, no lugar das iniciais. Ausente = sim, quando há logo. */
  logoNosDocumentos?: boolean;
  watermarkEnabled?: boolean;
  coverBannerUrl?: string;
  catalogWelcomeNote?: string;
  consultationNote?: string;
  // Módulo de orçamentos — ausentes = usar QUOTE_DEFAULTS de utils/quoteCalc.ts
  quoteValidityDays?: number; // Prazo padrão de validade, em dias (padrão 30)
  quoteCombinedDiscountPerItem?: number; // % sugerido por procedimento no desconto de plano combinado (padrão 2)
  quoteCombinedDiscountCap?: number; // Teto do desconto de plano combinado, em % (padrão 10)
  quoteLegalNotice?: string; // Aviso legal do rodapé do orçamento
  quoteOpeningTemplate?: string; // Mensagem de abertura sugerida; aceita {primeiroNome}
  // Módulo de agenda — ausentes = usar AGENDA_DEFAULTS de utils/agenda.ts
  /** Expediente por dia da semana. Só pinta a grade: encaixe fora do horário continua permitido. */
  agendaExpediente?: AgendaExpedienteDia[];
  agendaIntervaloMin?: number; // Granularidade da grade em minutos: 15, 30 ou 60 (padrão 30)
  /** Salas e equipamentos. Vazio = a clínica não usa o conceito, e o campo some do formulário. */
  agendaSalas?: AgendaSala[];
  /**
   * Os textos que acompanham a confirmação do agendamento, o link da ficha, o link do orçamento e o
   * recibo no WhatsApp, com campos entre chaves (`{nome}`, `{link}`…). Vazio ou ausente = o texto
   * padrão. Ver `utils/mensagensDoWhatsApp.ts`.
   */
  mensagemDeConfirmacao?: string;
  mensagemDaAnamnese?: string;
  mensagemDoOrcamento?: string;
  mensagemDoRecibo?: string;
  mensagemDoDocumento?: string;
  /**
   * **Legado.** O modelo da antiga mensagem de confirmação ("pode confirmar pra gente?") e o
   * interruptor de anexar o preparo a ela. A confirmação vai sempre pelo link do agendamento
   * (`components/agenda/linkDeConfirmacao.ts`), que já mostra o preparo; os campos ficam só para
   * ler documentos antigos. O texto editável de hoje é o `mensagemDeConfirmacao`: reaproveitar este
   * campo traria de volta o modelo antigo, sem link, de quem o tinha preenchido.
   */
  agendaConfirmacaoTemplate?: string;
  agendaConfirmacaoIncluirOrientacoes?: boolean;
  /**
   * **Legado.** Os dois manequins do mapa antigo da depilação a laser, de quando o mapa morava nas
   * Configurações. Hoje as fotos ficam no próprio procedimento (`Procedure.vistasDoMapa`); estes
   * campos só são lidos pela conversão.
   */
  laserManequimFrenteUrl?: string;
  laserManequimCostasUrl?: string;
  /** **Legado.** Ver `LaserCategoryDefaults`. */
  laserPadroes?: LaserCategoryDefaults;
}

/** Telas do painel autenticado — a navegação é por estado, o app não tem rotas. */
export type AppView =
  | 'hoje'
  | 'agenda'
  | 'procedures'
  | 'patients'
  | 'anamnesis'
  | 'acompanhamento'
  | 'estoque'
  | 'quotes'
  | 'documentos'
  | 'financeiro'
  | 'settings';

/**
 * Um pedido de navegação vindo de outra tela — da busca global, de um card da tela Hoje, de
 * um card de pendência.
 *
 * O `nonce` existe pelo mesmo motivo do `AnamnesisOpenRequest`: pedir duas vezes a mesma
 * coisa é um pedido novo, e sem ele a tela de destino não veria mudança alguma no objeto e
 * não reagiria na segunda vez.
 */
export interface PedidoDeNavegacao {
  view: AppView;
  /** Paciente a abrir, quando o destino é Pacientes. */
  pacienteId?: string;
  /** Abrir direto o formulário de criação do destino (novo agendamento, orçamento, paciente). */
  criarNovo?: boolean;
  /** Dia a focar, quando o destino é a Agenda. YYYY-MM-DD. */
  data?: string;
  /** Hora do agendamento novo, com `criarNovo` na Agenda — o horário livre tocado na Hoje. HH:MM. */
  hora?: string;
  /**
   * Recorte da lista de destino: `pendentes` em Pacientes (cadastros por completar); um status em
   * Orçamentos (`rascunho`, `pago`).
   */
  filtro?: string;
  /** Orçamento a abrir na prévia, quando o destino é Orçamentos. */
  quoteId?: string;
  /** Documento a abrir no detalhe, quando o destino é Documentos. */
  documentoId?: string;
  /** Procedimento a abrir nos detalhes, quando o destino é o catálogo. */
  procedureId?: string;
  /** Atendimento a abrir no detalhe, quando o destino é a Agenda — o "Abrir na agenda" do painel. */
  atendimentoId?: string;
  /**
   * Com `criarNovo` na Agenda: a semente do formulário (paciente, procedimento, profissional),
   * no mesmo formato da remarcação. Vem do "Agendar" e do "Registrar o atendimento" do painel.
   */
  sementeDoAtendimento?: Attendance;
  /** A visita é para o acompanhamento da avaliação: só aceita o que já aconteceu e, salva, o abre. */
  paraAcompanhar?: boolean;
  nonce: number;
}

export interface FilterState {
  search: string;
  category: string;
  sortBy: 'featured' | 'price-asc' | 'price-desc' | 'title-asc' | 'recent';
  onlyFeatured: boolean;
  minPrice?: number;
  maxPrice?: number;
}

// ==========================================
// MÓDULO DE FICHAS DE ANAMNESE — TIPOS
// ==========================================

export type QuestionFieldType =
  | 'texto_curto'
  | 'texto_longo'
  | 'numero'
  | 'data'
  | 'unica_escolha'
  | 'multipla_escolha'
  | 'escala'
  | 'sim_nao';

export type QuestionAudience = 'paciente' | 'medico';

export interface AnamnesisQuestion {
  id: string;
  texto: string;
  tipo_campo: QuestionFieldType;
  opcoes?: string[]; // Opções para unica_escolha ou multipla_escolha
  escalaMax?: number; // 5 ou 10 para escala
  obrigatoria: boolean;
  ordem: number;
  ajuda?: string;
  publicoAlvo?: QuestionAudience; // Quem responde esta pergunta. Ausente = 'paciente' (padrão retrocompatível)
}

export type PatientGender = 'feminino' | 'masculino';

/**
 * Imagem orientativa do procedimento — um mapa anatômico, esquema ou infográfico produzido pela
 * clínica para explicar ao paciente a região tratada. Diferente de `fotoModelo*`, que é a tela de
 * anotação do profissional: esta é material didático, exibido ao paciente enquanto ele preenche a
 * ficha e reproduzido no PDF exatamente na mesma proporção do arquivo original.
 */
export interface OrientationImage {
  url: string;
  titulo?: string;
  descricao?: string;
}

/**
 * Um bloco do Termo de Consentimento e Responsabilidade — título ("Contra indicação") seguido do
 * texto corrido que a clínica escreve. Título e texto são livres, e a lista é aberta: a equipe
 * renomeia, exclui e acrescenta blocos conforme o protocolo do ativo usado.
 */
export interface ConsentTermSection {
  id: string;
  titulo: string;
  /** Texto livre; quebras de linha são preservadas na exibição e na impressão. */
  texto: string;
}

export interface AnamnesisTemplate {
  id: string; // Ex: 'tpl-botox'
  procedimentoId?: string; // ID do procedimento do catálogo (se vinculado)
  procedimentoNome: string; // Ex: 'Botox', 'HIFU - Ultrassom Microfocado'
  categoria?: string;
  tem_foto: boolean; // Se true, exibe campo de upload de foto para posterior anotação manual
  fotoModeloUrl?: string; // Legado/fallback — usado quando não há foto específica por gênero
  fotoModeloFemininoUrl?: string; // Foto/mapa anatômico de referência — versão feminina
  fotoModeloMasculinoUrl?: string; // Foto/mapa anatômico de referência — versão masculina
  /**
   * Imagem orientativa mostrada ao paciente. Fica só aqui (não é copiada para cada
   * `AnamnesisRecord`): a ficha impressa a resolve pelo `templateId` no momento de renderizar, o
   * que evita somar mais um base64 ao documento do registro — que já carrega foto de referência,
   * foto do paciente e as versões anotadas, e tem o teto de 1MB do Firestore para respeitar.
   */
  imagemOrientativaUrl?: string;
  imagemOrientativaTitulo?: string;
  imagemOrientativaDescricao?: string;
  /** Liga o Termo de Consentimento e Responsabilidade nesta ficha. */
  termoConsentimentoAtivo?: boolean;
  /** Blocos do termo, na ordem em que saem na ficha. Vive só na ficha-modelo, como a imagem orientativa. */
  termoConsentimentoSecoes?: ConsentTermSection[];
  perguntasEspecificas: AnamnesisQuestion[];
  descricao?: string;
  /**
   * Migrações de conteúdo já aplicadas a esta ficha (ex.: 'gluteo-perguntas-profissional-v1').
   *
   * Mora no documento, e não no localStorage, porque a pergunta que ela responde é sobre a
   * clínica, não sobre o navegador: uma marca local faria a migração rodar de novo em cada
   * aparelho novo e ressuscitar perguntas que a equipe tivesse apagado de propósito.
   */
  migracoesAplicadas?: string[];
  /**
   * Some das listas e do compartilhamento de link, mas continua existindo.
   *
   * Nasceu para aposentar as 13 fichas de laser (uma por área, todas repetindo as mesmas 19
   * perguntas de segurança) sem quebrar as fichas já preenchidas que apontam para elas por
   * `templateId` — apagar de verdade faria uma anamnese assinada deixar de renderizar.
   */
  oculta?: boolean;
  updatedAt?: string;
}

/**
 * A marca de um documento que foi para o arquivo junto com a paciente — ver `Patient.arquivadoEm`.
 *
 * O documento continua na coleção dele, com o mesmo id: o link de anamnese ou de orçamento que a
 * paciente recebeu continua abrindo. O que muda é que as listas da plataforma (Anamneses,
 * Orçamentos, Agenda, Fichas, Financeiro, Hoje, busca) deixam de enxergá-lo, e ele passa a ser
 * visto só pela página da paciente, dentro do arquivo.
 */
export interface MarcaDeArquivo {
  arquivadoEm?: string; // ISO
  /** O id do cadastro arquivado de quem ele é — é por ele que a página do arquivo o encontra. */
  arquivoDe?: string;
}

/** Quantos documentos foram para o arquivo com ela — a legenda da linha, sem ler documento nenhum. */
export interface TotaisDoArquivo {
  anamneses: number;
  orcamentos: number;
  /** Visitas feitas. */
  atendimentos: number;
  /** Agendamentos, faltas e remarcações — registro na agenda que não foi visita feita. */
  agendamentos: number;
  avaliacoes: number;
  relatorios: number;
  recibos: number;
  /** Contratos, termos e outros documentos enviados. Ausente em quem foi arquivada antes deles. */
  documentos?: number;
}

export interface Patient {
  id: string;
  nome: string;
  contato?: string; // Telefone / WhatsApp
  dataNascimento?: string; // YYYY-MM-DD
  genero?: PatientGender;
  cpf?: string;
  email?: string;
  /** Rua, número, bairro, cidade — numa linha só, como sai no contrato. */
  endereco?: string;
  observacoes?: string;
  /**
   * O antes e depois dela, um par de fotos por ângulo (frente, perfil...). A equipe escolhe cada
   * foto — o sistema não monta par nenhum sozinho. Ler sempre por `angulosDaPaciente()`.
   */
  angulosAntesDepois?: AnguloAntesDepois[];
  /**
   * Este cadastro foi juntado a outro (era a mesma pessoa com dois cadastros) e só existe como
   * aviso de redirecionamento: o id do cadastro que ficou. O documento perde os dados pessoais e
   * some das listas, mas não é apagado — um link de anamnese já enviado com `?paciente=` este id
   * continua abrindo a pessoa certa, em vez de criar um terceiro cadastro. Ver `resolverPaciente` (server/fichaPublica.ts).
   */
  juntadoA?: string;
  juntadoEm?: string; // ISO
  /**
   * Excluída com documentos: o cadastro e tudo o que é dela foram para o arquivo. Some da lista de
   * Pacientes (aparece só no filtro Arquivo) e os documentos somem das seções — ver
   * `MarcaDeArquivo`. Excluir de dentro do arquivo é que apaga de vez.
   */
  arquivadoEm?: string; // ISO
  arquivoTotais?: TotaisDoArquivo;
  /**
   * Ela só existia como nome em documentos, e o cadastro nasceu para guardá-la no arquivo. Tirar
   * do arquivo apaga este cadastro, e ela volta a ser o que era — um nome "sem cadastro".
   */
  cadastroCriadoNoArquivo?: boolean;
  createdAt: string;
  updatedAt?: string;
}

/**
 * Um ângulo do antes e depois. Uma comparação só não basta: o mesmo tratamento costuma ser
 * fotografado de frente e de perfil, e cada ângulo só se compara com ele mesmo.
 *
 * Mora no documento da paciente, e não numa coleção própria: são poucos ângulos, cada um com duas
 * URLs, e `savePatient` grava com `merge` — o quadro de dados pessoais não apaga o que está aqui.
 */
export interface AnguloAntesDepois {
  id: string;
  /** "Frente", "Perfil direito"... livre. */
  nome: string;
  antes?: FotoAntesDepois;
  depois?: FotoAntesDepois;
}

/** Uma foto posta num lado do ângulo. A URL é sempre do Storage — nunca base64. */
export interface FotoAntesDepois {
  url: string;
  /** YYYY-MM-DD — o dia da ficha de onde a foto veio, ou o dia em que foi enviada. */
  data?: string;
  /** A legenda de onde ela veio: "Acompanhamento · Limpeza de pele", "Enviada". */
  origem?: string;
  /**
   * Enviada do aparelho direto para o ângulo. Só esta pode ser apagada do Storage ao sair do
   * ângulo — a que veio de uma ficha continua sendo da ficha.
   */
  enviada?: boolean;
}

export interface AnamnesisRecord extends MarcaDeArquivo {
  id: string;
  /**
   * O aceite do termo no último envio pelo link, gravado pelo servidor. A prova completa (texto,
   * IP, aparelho) está em `document_acceptances/{id}`. Ausente nas fichas de antes do registro.
   */
  aceite?: AceiteDaFicha;
  pacienteId: string;
  pacienteNome: string;
  pacienteContato?: string;
  pacienteDataNascimento?: string;
  pacienteGenero?: PatientGender;
  procedimentoId?: string;
  templateId?: string; // ID da ficha-modelo (AnamnesisTemplate.id) usada para gerar este registro
  procedimentoNome: string;
  dataAtendimento: string; // YYYY-MM-DD ou ISO
  professionalId?: string; // ID em ClinicProfile.professionals — fonte de verdade do profissional responsável
  profissionalNome?: string; // Nome do profissional no momento do registro (espelha professionalId; mantido para fichas antigas sem ID)
  respostasGerais: Record<string, any>; // questionId -> valor (perguntas gerais, ambos os públicos)
  respostasEspecificas: Record<string, any>; // questionId -> valor (perguntas específicas, ambos os públicos)
  /**
   * Respostas exclusivas do profissional. **Legado**: as perguntas `publicoAlvo: 'medico'`
   * mudaram para `EvaluationRecord`, uma por atendimento. Ficha nova nunca escreve aqui; ficha
   * antiga exibe o que gravou, em modo somente-leitura — e só o que foi de fato respondido,
   * porque pergunta em branco que ninguém mais pode responder é só um convite a abrir chamado.
   */
  respostasProfissional?: Record<string, any>;
  /**
   * ISO da 1ª vez que o profissional salvou sua parte. **Legado**, pela mesma razão acima, mas
   * continua sendo honrado como trava: nenhuma ficha travada hoje pode destravar por causa da
   * mudança. Em ficha nova, quem fecha é `anamneseFechada()` — ver `utils/evaluations.ts`.
   */
  profissionalPreenchidoEm?: string;
  /**
   * Encerramento manual da ficha pela equipe.
   *
   * A trava automática depende de existir atendimento realizado lançado no sistema. A clínica que
   * não usa o módulo de atendimentos com disciplina deixaria o link da paciente aberto
   * indefinidamente — este botão é a saída, e não depende de inferência nenhuma.
   */
  encerradaEm?: string; // ISO
  /**
   * A equipe marcou que este tratamento **não terá avaliação** ("Sem avaliação", no painel da
   * linha do tempo). A jornada pula da anamnese direto para o relatório do atendimento. Ausente =
   * a avaliação continua sendo o próximo passo; uma avaliação feita depois vale do mesmo jeito.
   */
  avaliacaoDispensadaEm?: string; // ISO
  fotoModeloUrl?: string; // Foto do doutor / mapa anatômico de referência, já resolvida pelo gênero do paciente no momento da criação
  fotoModeloAnotadaUrl?: string; // Versão da foto de referência com anotações do profissional (imagem "achatada", usada no PDF)
  fotoModeloAnotacoesJson?: string; // Estado do canvas de anotação (JSON do Fabric.js) para permitir reabrir e continuar editando
  fotoPacienteUrl?: string; // Foto real enviada pelo paciente online ou tirada na clínica
  fotoPacienteAnotadaUrl?: string; // Versão da foto do paciente com anotações do profissional (imagem "achatada", usada no PDF)
  fotoPacienteAnotacoesJson?: string; // Estado do canvas de anotação (JSON do Fabric.js) da foto do paciente, para permitir reabrir e continuar editando
  fotoUrl?: string; // Retrocompatibilidade (espelha fotoPacienteUrl)
  perguntasSnapshot: {
    gerais: AnamnesisQuestion[];
    especificas: AnamnesisQuestion[];
  };
  /**
   * Áreas do mapa corporal que a **paciente** marcou como pretendidas. Só IDs e nomes curtos —
   * os polígonos ficam no catálogo e no espelho público, nunca copiados para cá (o registro já
   * carrega fotos e tem o teto de 1 MB do Firestore para respeitar).
   */
  areasSolicitadas?: LaserAreaRef[];
  /**
   * Áreas que a **profissional** confirmou para tratamento. Nasce como cópia de
   * `areasSolicitadas` e é editável a partir dali.
   *
   * São dois campos e não um porque o que a paciente pediu é um dado clínico por si: com um só,
   * a profissional tirar a virilha apagaria o registro de que ela foi pedida. Mesmo espírito do
   * `publicoAlvo: 'paciente' | 'medico'` das perguntas.
   */
  areasConfirmadas?: LaserAreaRef[];
  observacoesFinais?: string;
  origemPreenchimento?: 'online_paciente' | 'presencial_clinica';
  createdAt: string;
  updatedAt?: string;
}

// ==========================================
// MÓDULO DE ORÇAMENTOS — TIPOS
// ==========================================

/** Par título/resposta exibido na grade de detalhes do procedimento. */
export interface QuoteItemDetail {
  id: string;
  titulo: string; // "Áreas tratadas", "Volume por sessão"
  valor: string; // "Testa, glabela e periorbital", "3 ml"
}

export interface QuoteItem {
  id: string;
  procedureId?: string; // Origem no catálogo; ausente quando o item foi digitado à mão
  /**
   * A área do procedimento que este item vende — "Axilas" de "Depilação a Laser". Cada área
   * escolhida no mapa vira um item, com o preço dela.
   */
  areaId?: string;
  categoria: string;
  titulo: string;
  /**
   * Os focos / aplicações do procedimento neste item — "Fase 1, Fase 2". Um item só, com um valor:
   * o catálogo não tem preço por foco. Ver `Procedure.focos`.
   */
  focos?: string[];
  /** **Legado**: o foco único, de antes de dar para marcar mais de um. Ler por `focosDe()`. */
  foco?: string;
  professionalId?: string; // Quem realiza ESTE procedimento — cada item pode ter a sua
  profissionalNome?: string; // Espelha o nome no momento da emissão, para o documento
  valorTabela: number; // Nasce de Procedure.promotionalPrice ?? price, editável
  temDesconto: boolean;
  valorComDesconto?: number; // Novo valor digitado; o percentual exibido é derivado, nunca digitado
  maisDeUmaSessao: boolean;
  sessoes: number; // 1 quando maisDeUmaSessao = false. Informativo: NÃO multiplica o valor
  detalhes: QuoteItemDetail[];
  /**
   * "Calcular por consumo de produto": o `valorTabela` deixa de vir do catálogo e passa a ser a
   * soma do valor repassado à cliente de cada produto × quantidade — o orçamento personalizado,
   * montado a partir do que o procedimento vai gastar naquela paciente.
   *
   * As linhas (produto, quantidade, custo, repasse) moram em `quote_costs`, como o custo estimado
   * de sempre. Aqui fica só o interruptor.
   */
  calculadoPorConsumo?: boolean;
  /**
   * Os nomes dos produtos do consumo, para o documento da cliente — **só os nomes**. Quantidade e
   * valores ficam de fora de propósito: este documento é lido sem login pelo link, e a cliente
   * pode mostrá-lo à concorrência.
   */
  produtosDoConsumo?: string[];
  /**
   * Item de **produto** do estoque, e não de procedimento: o que a clínica vende à cliente — o
   * protetor solar, o frasco do home care. Nasce com `categoria: 'Produto'`, a quantidade 1 e o
   * valor repassado à cliente do estoque.
   *
   * `valorTabela` continua sendo o total da linha (quantidade × valor unitário), para o cálculo,
   * o desconto e os indicadores não precisarem saber que o item é produto. O custo do produto
   * **nunca** entra aqui — este documento é lido sem login pelo link; ele vai para `quote_costs`.
   */
  produtoId?: string;
  /** Unidade de uso do produto ("un", "ml", "frasco"), espelhada do estoque. Só no item de produto. */
  unidade?: string;
  /** Quantas unidades. Só no item de produto; ausente = 1. Diferente de `sessoes`, multiplica o valor. */
  quantidade?: number;
  /**
   * O preço de uma unidade para a cliente, nasce do valor repassado do estoque. Gravado, e não
   * derivado do total, porque o estoque tem preço de quatro casas (R$ 0,0035 o ml): arredondado
   * para centavos e dividido de volta, ele viraria zero ao mudar a quantidade.
   */
  valorUnitario?: number;
}

export type PaymentMethod = 'pix' | 'cartao' | 'dinheiro';

/**
 * Uma forma de pagamento aceita para este orçamento. Pode haver mais de uma — por
 * exemplo Pix à vista OU cartão parcelado — cada uma listada como uma linha
 * independente, com seu próprio valor e desconto.
 */
export interface QuotePaymentOption {
  id: string;
  forma: PaymentMethod;
  parcelas?: number; // 1 a 12, somente quando forma === 'cartao'
  parcelasSemJuros?: number; // Até qual parcela a operadora não cobra juros; acima disso o PDF avisa
  temDesconto: boolean;
  descontoPercentual?: number; // Abate do valor desta opção
  /**
   * Só no cartão: a **entrada** combinada, em reais, paga antes por Pix ou dinheiro — o cartão fica
   * com o restante ("Entrada de R$ 1.000,00 + 5× de R$ 450,00 no cartão"). Informativo: sai no PDF
   * e no link, e não muda status nem recebimentos (isso é do parcelado sem cartão).
   */
  entrada?: number;
  /** Como a entrada é paga. Ausente = Pix. */
  formaDaEntrada?: 'pix' | 'dinheiro';
}

/**
 * Pagamento parcelado **sem cartão** — a negociação direta com a clínica: uma entrada (opcional) e
 * o restante em N parcelas iguais, pagas por Pix ou dinheiro conforme combinado.
 *
 * O valor negociado é o total do orçamento (`Quote.total`). A parcela não é gravada: é sempre
 * (total − entrada) ÷ parcelas, calculada em `calcularParcelamento`.
 *
 * Cada pagamento que chega vira uma nota de recibo do orçamento; o orçamento acompanha o quanto
 * já entrou (`Quote.recebimentos`) e passa a pago sozinho quando a soma alcança o total.
 */
export interface QuoteParcelamento {
  entrada?: number; // Em reais; ausente ou 0 = sem entrada
  parcelas: number; // Quantas vezes depois da entrada (1 a 24)
}

/** Seção de pagamento: uma ou mais formas aceitas, mais a negociação em texto livre. */
export interface QuotePayment {
  opcoes: QuotePaymentOption[]; // Sempre ao menos uma
  negociacao?: string; // Texto livre — sai como nota abaixo das formas de pagamento
  /** Presente quando a cliente paga parcelado sem cartão. Ver `QuoteParcelamento`. */
  parcelamento?: QuoteParcelamento;
}

/**
 * Um pagamento recebido de um orçamento parcelado — o espelho de uma nota de recibo dele.
 *
 * Fica no próprio orçamento (e não só em `receipts`) porque o faturamento e a página pública leem
 * só `quotes`: o faturamento soma cada pagamento no mês em que entrou, e o link da cliente mostra
 * quanto já foi pago. Sem CPF nem comprovante — só data e valor, que a cliente já sabe.
 *
 * Quem grava é `sincronizarRecebimentosDoOrcamento`, sempre a partir das notas de recibo: elas
 * são a verdade, e isto é refeito a cada recibo emitido, corrigido ou excluído.
 */
export interface QuoteRecebimento {
  reciboId: string;
  numero: string; // Nº do recibo
  data: string; // YYYY-MM-DD — o dia em que o dinheiro entrou
  valor: number;
}

/**
 * Status gravado no documento. `expirado` nunca é gravado: deriva da validade.
 * `cancelado` é o "excluir" de um orçamento já enviado — o registro sobrevive para
 * que o link que a paciente recebeu consiga avisar que ele não vale mais.
 *
 * `pago` e `recusado` são o desfecho, e quem decide é a profissional: saindo de rascunho ou de
 * enviado, ela marca se a cliente pagou ou recusou. `pago` substituiu o antigo `aceito` — aceite
 * sem pagamento não entrava em caixa nenhum, e o financeiro somava como se tivesse entrado.
 * Documentos gravados como `aceito` são lidos como `pago` (ver `normalizarQuote`).
 */
export type QuoteStoredStatus = 'rascunho' | 'enviado' | 'pago' | 'recusado' | 'cancelado';

/** Status exibido na interface, já considerando a data de validade. */
export type QuoteStatus = QuoteStoredStatus | 'expirado';

/**
 * Retrato dos dados da clínica no momento da emissão. Existe por dois motivos:
 * a página pública do link não tem login e as regras não deixam ela ler
 * `clinic_settings` (que guarda e-mails e UIDs de acesso das profissionais); e um
 * orçamento já enviado deve preservar o contato que a paciente recebeu.
 */
export interface QuoteClinicSnapshot {
  name: string;
  tagline?: string;
  cityState?: string;
  phone?: string;
  email?: string;
  instagram?: string;
  legalNotice: string;
}

/**
 * Comprovante de pagamento anexado pela clínica — foto ou PDF, guardado no Firebase Storage.
 *
 * Fica visível para a cliente na página do link: é a confirmação, do lado dela, de que o
 * pagamento foi recebido.
 */
export interface QuoteComprovante {
  url: string; // URL de download do Storage (o token aleatório nela é o segredo)
  nome: string; // Nome original do arquivo, para exibir
  tipo: string; // MIME: image/jpeg, application/pdf…
  enviadoEm: string; // ISO
}

/** Referência a outro orçamento na cadeia de substituição. */
export interface QuoteReference {
  id: string;
  numero: string;
}

export interface Quote extends MarcaDeArquivo {
  id: string; // crypto.randomUUID() — o link público é secreto por ser imprevisível
  numero: string; // "2026-0148", gerado no 1º salvamento e imutável a partir dali
  ano: number;
  sequencia: number;
  status: QuoteStoredStatus;
  dataEmissao: string; // ISO
  dataValidade: string; // ISO — emissão + ClinicProfile.quoteValidityDays, editável
  pacienteId?: string; // Ausente quando é paciente avulso, digitado na hora
  pacienteNome: string;
  pacienteContato?: string;
  jaTeveAvaliacao: boolean;
  dataAvaliacao?: string; // Só aparece no PDF quando jaTeveAvaliacao
  // Sem "responsável pelo orçamento": cada procedimento tem sua própria profissional
  // (QuoteItem.professionalId), porque nem sempre é a mesma pessoa que faz tudo.
  textoApresentacao: string;
  itens: QuoteItem[];
  temDescontoCombinado: boolean;
  descontoCombinadoPercentual?: number; // Digitado; sugestão = 2% × nº de itens, limitada ao teto
  pagamento: QuotePayment;
  observacoes?: string;
  /**
   * Liga a página do manequim com as áreas contratadas no PDF.
   *
   * Só o interruptor mora aqui — um booleano. O mapa em si vem de fora na hora de imprimir, para
   * não copiar ~10 KB de polígonos para dentro de cada orçamento emitido. Ausente = ligado.
   */
  mostrarMapaCorporal?: boolean;
  /** Qual foto do mapa sai no PDF — a de mulher ou a de homem. Ausente = mulher. */
  sexoDoMapa?: PatientGender;
  clinica?: QuoteClinicSnapshot; // Ausente só em orçamentos criados antes deste campo existir
  total: number; // Snapshot denormalizado apenas para a listagem — a verdade é calcularOrcamento()
  enviadoEm?: string; // ISO do 1º compartilhamento do link; presença trava a edição
  /**
   * Data do pagamento — a que o faturamento usa. A profissional informa ao marcar como pago
   * (padrão: hoje), porque o registro no sistema costuma vir depois do Pix.
   *
   * Gravado explicitamente em vez de lido de `updatedAt` porque `updatedAt` é a marca de
   * *qualquer* escrita: um cancelamento, uma substituição, uma correção de status feita por
   * engano e desfeita depois moveriam o pagamento de mês sem ninguém perceber.
   */
  pagoEm?: string; // ISO
  comprovante?: QuoteComprovante; // Só em orçamento pago; opcional, pode ser anexado depois
  /**
   * Só no parcelado sem cartão (`pagamento.parcelamento`): os pagamentos já recebidos, do mais
   * antigo para o mais novo. Ver `QuoteRecebimento`.
   */
  recebimentos?: QuoteRecebimento[];
  recusadoEm?: string; // ISO
  /**
   * Legado: a data de aceite, de quando o status se chamava `aceito`. Só é lido — vira `pagoEm`
   * em `normalizarQuote` — e é apagado na próxima troca de status.
   */
  aceitoEm?: string; // ISO
  substituidoPor?: QuoteReference; // Preenchido no antigo quando um novo o substitui
  substituiu?: QuoteReference; // Preenchido no novo, apontando para o que ele substituiu
  createdAt: string;
  updatedAt?: string;
}

/**
 * Campos que o formulário edita. Fora daqui ficam id, numero, ano, sequencia e as
 * datas de controle: quem gera esses é o serviço, na transação do primeiro salvamento.
 */
export type QuoteDraft = Omit<
  Quote,
  | 'id'
  | 'numero'
  | 'ano'
  | 'sequencia'
  | 'status'
  | 'enviadoEm'
  | 'pagoEm'
  | 'comprovante'
  | 'recebimentos'
  | 'recusadoEm'
  | 'aceitoEm'
  | 'substituidoPor'
  | 'substituiu'
  | 'createdAt'
  | 'updatedAt'
>;

// ==========================================
// NOTAS DE RECIBO DE PAGAMENTO — TIPOS
// ==========================================

/**
 * Como a cliente pagou. Diferente de `PaymentMethod`, que é o que o orçamento *aceita*: aqui é o
 * que de fato aconteceu, e o recibo separa débito de crédito porque só crédito parcela.
 */
export type FormaDoRecibo = 'pix' | 'debito' | 'credito' | 'dinheiro';

/**
 * Retrato da clínica gravado no recibo — o mesmo motivo de `QuoteClinicSnapshot`: o documento que
 * a cliente recebeu continua dizendo quem o emitiu, mesmo que o telefone mude depois.
 */
export interface ReciboClinica {
  name: string;
  tagline?: string;
  cityState?: string;
  address?: string;
  phone?: string;
  email?: string;
  instagram?: string;
  cnpj?: string;
}

/**
 * Uma linha da tabela do recibo: o procedimento (ou o produto), quantas sessões (ou unidades) e,
 * se quiser, o valor dele.
 */
export interface ReciboItem {
  id: string;
  titulo: string;
  sessoes?: number; // Ausente = 1. Só no procedimento
  valor?: number; // Total da linha. Opcional: sem ele, a coluna mostra "—" e vale só o total recebido
  procedureId?: string; // Origem no catálogo, quando veio de lá
  /** Produto do estoque: a coluna Qtd. mostra a quantidade com a unidade ("2 frascos"). */
  produtoId?: string;
  unidade?: string;
  quantidade?: number; // Ausente = 1. Só no produto
}

/**
 * Uma parte de como a cliente pagou, quando ela pagou em mais de uma forma no mesmo recibo — a
 * entrada no Pix e o restante no crédito em 5×, ou metade no débito e metade em dinheiro.
 */
export interface PagamentoDoRecibo {
  id: string;
  forma: FormaDoRecibo;
  valor: number; // Em reais
  /** Só no crédito: 1 (ou ausente) é à vista; acima de 1, parcelado em tantas vezes. */
  parcelas?: number;
  /** Esta parte é a entrada — a primeira do "entrada + restante". */
  entrada?: boolean;
}

/**
 * Em que ponto do parcelamento sem cartão este recibo entrou — "Entrada (1 de 6)", "Parcela 3 de 5"
 * — e quanto ficou faltando depois dele. Retrato do momento da emissão: é o que a cliente recebeu.
 */
export interface ReciboParcela {
  ordem: number; // 1 = o primeiro pagamento do orçamento
  de: number; // Quantos pagamentos o plano tem (entrada + parcelas)
  entrada: boolean; // Este pagamento é a entrada
  saldo: number; // O que faltava pagar do orçamento depois deste recibo
}

/**
 * Nota de recibo de pagamento: o documento que diz à cliente "recebemos de você tanto, em tal
 * data, por tal forma, referente a isto". Sai em PDF para enviar a ela.
 *
 * Pode nascer de um orçamento pago (fica vinculada a ele por `quoteId`, e o PDF do orçamento
 * passa a trazê-la junto) ou sozinha, para o pagamento que chegou sem orçamento nenhum. Um
 * orçamento pode ter mais de um recibo — a entrada num dia e o restante noutro.
 *
 * Mora em `receipts`, coleção só da equipe: diferente de `quotes`, ninguém a abre sem login —
 * ela leva o CPF da cliente.
 */
export interface Recibo extends MarcaDeArquivo {
  id: string; // crypto.randomUUID()
  numero: string; // "2026-0007", gerado no primeiro salvamento e imutável
  ano: number;
  sequencia: number;
  dataPagamento: string; // YYYY-MM-DD — o dia em que o dinheiro entrou
  valor: number; // Em reais — o total recebido; com várias formas, a soma delas
  /** A forma — com várias, a da primeira parte (as listas mostram `rotuloCurtoDoPagamento`). */
  forma: FormaDoRecibo;
  /** Só no crédito: 1 (ou ausente) é à vista; acima de 1, parcelado em tantas vezes. */
  parcelas?: number;
  /**
   * Presente quando a cliente pagou em **mais de uma forma** — entrada + restante, ou várias. A
   * soma é o `valor`. Com uma forma só, ausente: `forma`, `parcelas` e `valor` dizem tudo. Ler por
   * `partesDoPagamento()`.
   */
  pagamentos?: PagamentoDoRecibo[];
  pacienteId?: string; // Ausente quando a cliente não tem cadastro
  pacienteNome: string;
  pacienteCpf?: string; // Só os dígitos
  /** Para o envio pelo WhatsApp — não sai no PDF. */
  pacienteContato?: string;
  /**
   * O que foi pago, uma linha por procedimento — a tabela do recibo. No recibo de orçamento nasce
   * com os procedimentos dele; o nome de cada linha é livre ("Harmonização Glútea — Fases 1 e 2"),
   * porque o mesmo procedimento tem protocolos diferentes de uma cliente para outra.
   */
  itens?: ReciboItem[];
  /**
   * Desconto em reais, abatido da soma dos itens — digitado à mão, ou vindo do orçamento (plano
   * combinado + desconto da forma de pagamento). Informativo: o que vale é `valor`, o recebido.
   */
  desconto?: number;
  /** Legado: o "Referente a" de texto livre, de antes da lista. Lido como um item só. */
  referente?: string;
  /** Legado: só os recibos emitidos antes da lista têm; continua saindo no PDF deles. */
  observacoes?: string;
  quoteId?: string;
  quoteNumero?: string;
  /** Recibo de um orçamento parcelado sem cartão: qual pagamento é este e o saldo depois dele. */
  parcelaDoOrcamento?: ReciboParcela;
  /**
   * Fotos ou PDFs dos comprovantes (o Pix da entrada, o papel da maquininha) — uma lista livre,
   * sem ligar cada arquivo a uma forma. Cada um entra como folha anexa no fim do PDF. Ler por
   * `comprovantesDoRecibo()`.
   */
  comprovantes?: QuoteComprovante[];
  /** Legado: o comprovante único, de antes da lista. Só é lido; o recibo salvo de novo usa a lista. */
  comprovante?: QuoteComprovante;
  clinica: ReciboClinica;
  createdAt: string;
  updatedAt?: string;
}

/** O que o formulário preenche. Número e datas de controle são do serviço. */
export type ReciboDraft = Omit<Recibo, 'id' | 'numero' | 'ano' | 'sequencia' | 'createdAt' | 'updatedAt'>;


// ==========================================
// MÓDULO DE ATENDIMENTOS — TIPOS
// ==========================================

/**
 * Situação de um agendamento. Só existe em registro que **nasceu com data futura**: o que foi
 * lançado para hoje ou para trás é fato consumado e não tem o que resolver.
 *
 * `remarcado` é estado final — o registro morre assim e um agendamento novo nasce ao lado, o que
 * preserva o rastro de que houve remarcação. Mudar a data no mesmo documento apagaria isso.
 */
export type AttendanceStatus = 'agendado' | 'compareceu' | 'faltou' | 'remarcado';

/**
 * Plano de sessões — "10 sessões de laser axilas". Agrupa os atendimentos numa linha só na lista
 * e é quem sabe o total contratado.
 *
 * Documento próprio, e não um campo repetido em cada atendimento, porque o total precisa de um
 * lugar único: com 10 cópias do número, basta alguém digitar 8 numa delas para o "3/10" passar a
 * mentir. O número da sessão, ao contrário, **não** é gravado em lugar nenhum — é contado na
 * leitura, o que faz excluir a 3ª sessão renumerar as outras sozinha.
 */
export interface SessionPlan extends MarcaDeArquivo {
  id: string;
  pacienteId: string;
  /** Origem no catálogo. Ausente quando o procedimento foi digitado à mão. */
  procedureId?: string;
  procedimentoNome: string;
  totalSessoes: number;
  /**
   * Encerramento é manual, nunca automático ao bater o total: a 11ª sessão de um plano de 10
   * (cortesia, retoque) acontece, e fechar sozinho no 10 impediria de registrá-la.
   */
  encerradoEm?: string; // ISO — presença = encerrado
  createdAt: string;
  updatedAt?: string;
}

/**
 * Um procedimento de uma visita, com o plano que ele consome. Cada um tem o seu porque a mesma
 * visita pode ser a 4ª sessão do laser e um botox avulso — ou a 2ª de dois planos diferentes.
 */
export interface ProcedimentoDaVisita {
  /** Origem no catálogo. Ausente quando o procedimento foi digitado à mão. */
  procedureId?: string;
  procedimentoNome: string;
  /** Os focos / aplicações deste procedimento na visita — ver `Procedure.focos`. */
  focos?: string[];
  /** **Legado**: o foco único. Ler por `focosDe()`. */
  foco?: string;
  /** Vínculo com o plano deste procedimento. Ausente = avulso. */
  planoId?: string;
}

/**
 * Uma visita: o que aconteceu, ou o que está marcado para acontecer.
 *
 * Diferente da ficha de anamnese, que é documento clínico assinado, isto é o diário da clínica —
 * data, hora, procedimento, quem atendeu e o que foi observado. Ninguém de fora enxerga (as
 * regras exigem login, ao contrário de `patients` e `anamnesis_records`, abertos porque a
 * paciente preenche a própria ficha sem conta).
 */
export interface Attendance extends MarcaDeArquivo {
  id: string;
  pacienteId: string;
  /** Espelha o nome no momento do registro, como fazem a ficha e o orçamento. */
  pacienteNome: string;
  data: string; // YYYY-MM-DD
  hora?: string; // HH:MM — opcional no realizado, obrigatória no agendamento
  /**
   * Quanto tempo a visita ocupa na agenda, em minutos.
   *
   * Nasce do `duration` do catálogo (texto livre, lido por `duracaoDoProcedimento`) e é editável:
   * o mesmo procedimento leva 30 min numa paciente e 50 noutra. Ausente = `AGENDA_DEFAULTS.duracaoMin`.
   *
   * Opcional de propósito — todo atendimento lançado antes da agenda existir não tem como saber
   * quanto durou, e chutar um número seria pior do que assumir o padrão às claras.
   */
  duracaoMin?: number;
  procedureId?: string;
  procedimentoNome: string;
  /**
   * Os focos / aplicações do procedimento — "Fase 1, Fase 2" da Harmonização Glútea, ou, na
   * Avaliação, os procedimentos que a cliente veio avaliar. Ver `Procedure.focos`. São eles que
   * escolhem as fichas-modelo do relatório: com mais de um, o relatório junta as fichas de cada
   * foco num formulário só, em blocos.
   */
  focos?: string[];
  /** **Legado**: o foco único, de antes de dar para marcar mais de um. Ler por `focosDe()`. */
  foco?: string;
  /**
   * A visita de que este atendimento faz parte. Agendar mais de um procedimento no mesmo horário
   * ("Harmonização Glútea + Botox") cria um atendimento por procedimento, um depois do outro, cada
   * um com o seu relatório e os seus materiais — e todos com o mesmo `grupoId`.
   *
   * O que o grupo divide: o link e a mensagem da cliente (o mesmo `linkToken`), a resposta dela, e
   * na agenda o Compareceu, o Faltou, o Remarcar e o Editar. Excluir tira só um. Ausente = visita
   * de um procedimento só (ou de antes do grupo, que guardava os demais em
   * `procedimentosAdicionais`). Ver `utils/visitas.ts`.
   */
  grupoId?: string;
  /** Vínculo com o plano. Ausente = sessão avulsa. */
  planoId?: string;
  /**
   * Os outros procedimentos da mesma visita — "Botox + Preenchimento labial" num horário só.
   *
   * O primeiro continua em `procedureId`/`procedimentoNome`/`planoId`, e é por isso que esta lista
   * guarda só **os demais**: todo registro gravado antes dela continua inteiro, e quem só precisa
   * de um procedimento (a ficha, o acompanhamento, o palpite do formulário) segue lendo o
   * principal. Quem mostra a visita usa `procedimentosDoAtendimento` e `nomeDosProcedimentos`
   * (`utils/attendances.ts`). Ausente ou vazia = um procedimento só.
   */
  procedimentosAdicionais?: ProcedimentoDaVisita[];
  professionalId?: string;
  profissionalNome?: string; // Congelado no registro, para o caso de a equipe mudar depois
  /**
   * Sala ou equipamento reservado. Ausente = não reserva nada.
   *
   * Diferente do `professionalId`, dois registros na mesma sala e no mesmo horário são
   * **impedidos** e não apenas avisados: a profissional pode decidir se dobra o próprio horário,
   * mas nenhuma decisão faz o laser atender duas pacientes ao mesmo tempo.
   */
  salaId?: string;
  observacoes?: string;
  /**
   * Presente somente em quem nasceu agendamento. Ausência é o que distingue, para sempre, o
   * registro lançado como fato consumado daquele que um dia esteve marcado.
   */
  status?: AttendanceStatus;
  /** Data e hora originais do agendamento, guardadas quando a confirmação mudou a data. */
  agendadoPara?: string; // ISO
  /**
   * Instante em que a paciente confirmou que vem — normalmente respondendo o WhatsApp.
   *
   * Campo próprio, e não mais um valor em `AttendanceStatus`, porque as duas coisas são
   * ortogonais: "confirmado" é uma promessa feita **antes** da visita e `status` é o desfecho
   * **depois** dela. Um agendamento confirmado que virou falta precisa continuar sendo os dois,
   * e um `status: 'confirmado'` apagaria o rastro de que a paciente havia prometido vir.
   *
   * Ausente = ninguém confirmou ainda. Só existe em quem nasceu agendamento.
   */
  confirmadoEm?: string; // ISO
  /**
   * O segredo do link que a clínica compartilhou com a paciente (`appointment_links/{token}`).
   * Ausente = o link nunca foi gerado.
   *
   * Mora aqui, e não como id previsível do link, porque `atd-<timestamp>` é adivinhável — quem
   * abre o link sem login só chega ao documento sabendo o token, que é um `crypto.randomUUID()`.
   * É também o que faz cada gravação do atendimento saber que precisa manter o link em dia.
   */
  linkToken?: string;
  /**
   * Instante em que a paciente avisou, pelo link, que **não vai poder ir**. Só sinaliza: o
   * agendamento continua `agendado` e quem decide (remarcar ou excluir) é a equipe. Some quando a
   * data ou a hora mudam, ou quando a paciente confirma depois.
   */
  avisoAusenciaEm?: string; // ISO
  /**
   * O horário que a paciente pediu, pelo link, no lugar do marcado — à espera de a equipe
   * aprovar (vira `remarcarAtendimento`) ou recusar. Ausente = nenhum pedido em aberto.
   */
  pedidoRemarcacao?: PedidoDeRemarcacao;
  /**
   * **Legado.** Marcava que a visita tinha `EvaluationRecord`, do tempo em que a avaliação era uma
   * por atendimento. A avaliação virou ficha pré-procedimento, emitida pela própria seção e sem
   * vínculo com a visita — este campo não é mais escrito nem lido. Fica no tipo porque os
   * documentos antigos ainda o carregam.
   */
  avaliacaoPreenchidaEm?: string; // ISO
  /**
   * Marca de que existe acompanhamento (o registro pós-atendimento) para esta visita — só o
   * instante, nunca o conteúdo.
   *
   * Mesma técnica que a avaliação usava: está aqui para a linha do atendimento pintar o ícone de
   * verde sem uma leitura por linha. O peso do acompanhamento (respostas, snapshot, URLs de foto)
   * fica de fora de propósito: `subscribeToAttendances` baixa esta coleção inteira em toda sessão.
   */
  acompanhamentoPreenchidoEm?: string; // ISO
  /**
   * Marca de que os materiais usados nesta visita foram registrados, e quanto custaram — o total
   * gravado em `MateriaisDoAtendimento`, nunca as linhas.
   *
   * O custo mora aqui, e não só no documento dos materiais, porque o Financeiro soma o custo do
   * mês e a linha do atendimento mostra o valor: com o número aqui, as duas contas saem da
   * coleção que já está em memória, sem uma leitura por atendimento.
   */
  materiaisRegistradosEm?: string; // ISO
  custoMateriais?: number;
  /**
   * Quantas linhas dos materiais estão sem valor — o material digitado à mão no acompanhamento,
   * que não mostra preço. É o "falta valor" da lista do Financeiro, pelo mesmo motivo do custo
   * morar aqui: sem uma leitura por atendimento. Ausente = nenhuma.
   */
  materiaisSemValor?: number;
  /**
   * Onde este agendamento já está no Google Agenda da profissional, e com que conteúdo. Ausente =
   * nunca foi enviado. Escrito só pela sincronização (`useSincronizacaoGoogleAgenda`), depois de o
   * Google aceitar o evento. Ver `utils/googleAgenda.ts`.
   */
  googleAgenda?: MarcaGoogleAgenda;
  createdAt: string;
  updatedAt?: string;
}

// ==========================================
// GOOGLE AGENDA — TIPOS
// ==========================================

/**
 * A ligação de uma profissional com o Google Agenda dela. Mora em
 * `clinic_settings/google_agenda`, no mapa `contas`, por id da profissional.
 */
export interface ContaGoogleAgenda {
  /** A conta Google que autorizou. */
  email: string;
  /** O calendário do sistema ("Venus JK"; os de antes de 17/12/2026, "La Vie Clinique") que ele criou na conta dela. */
  calendarioId: string;
  /**
   * A autorização permanente do Google, cifrada pelo servidor do site. Só o servidor consegue
   * abri-la: no banco ela não serve para nada.
   */
  tokenCifrado: string;
  conectadoEm: string; // ISO
  /** Preenchido quando o Google recusou a autorização — a profissional precisa reconectar. */
  erro?: string;
}

export interface GoogleAgendaConfig {
  contas?: Record<string, ContaGoogleAgenda>;
}

/** O que o Google Agenda já tem de um agendamento — ver `Attendance.googleAgenda`. */
export interface MarcaGoogleAgenda {
  profissionalId: string;
  calendarioId: string;
  /** Resumo do evento enviado. Diferente do evento de agora = precisa reenviar. */
  assinatura: string;
}

// ==========================================
// LINK DO AGENDAMENTO — TIPOS
// ==========================================

/** O pedido de outro horário que a paciente fez pelo link. */
export interface PedidoDeRemarcacao {
  data: string; // YYYY-MM-DD
  hora: string; // HH:MM
  mensagem?: string;
  em: string; // ISO
}

/**
 * Onde o link está na vida do agendamento. Derivado do `status` do atendimento a cada gravação:
 * `ativo` deixa a paciente responder; os outros dois mostram a página só para leitura.
 */
export type AppointmentLinkSituacao = 'ativo' | 'remarcado' | 'encerrado';

export type AppointmentLinkRespostaTipo = 'confirmar' | 'nao_vai' | 'remarcar';

/** A resposta da paciente — a única coisa que a página pública grava. */
export interface AppointmentLinkResposta {
  tipo: AppointmentLinkRespostaTipo;
  /** Só em `remarcar`. */
  novaData?: string; // YYYY-MM-DD
  novaHora?: string; // HH:MM
  mensagem?: string;
}

/** O que a página pública mostra da clínica — sem e-mail nem qualquer dado de login da equipe. */
export interface AppointmentLinkClinica {
  name: string;
  tagline?: string;
  phone?: string;
  address?: string;
  cityState?: string;
  /** O link do Google Maps dos Ajustes. Ausente = a página procura pelo endereço. */
  mapsUrl?: string;
  logoUrl?: string;
}

/**
 * O espelho público de um agendamento, em `appointment_links/{token}`.
 *
 * A página da paciente não tem login e, pelas regras, não pode ler `attendances`, `procedures`
 * nem `patients`. Então a equipe grava aqui uma **cópia enxuta** do que a paciente precisa ver, e
 * mantém a cópia em dia a cada mudança do atendimento. Fica de fora tudo o que é interno:
 * observações, preços, id e contato da paciente, plano de sessões.
 */
export interface AppointmentLink {
  /** O token, igual ao id do documento. */
  id: string;
  /** O primeiro atendimento da visita. */
  attendanceId: string;
  /**
   * Todos os atendimentos da visita, quando ela tem mais de um procedimento (`Attendance.grupoId`):
   * a resposta da cliente vale para todos. Ausente = só `attendanceId`.
   */
  attendanceIds?: string[];
  /** Só o primeiro nome — a saudação da página. */
  clientePrimeiroNome: string;
  procedimento: {
    titulo: string;
    subtitulo?: string;
    descricao?: string;
    /** Só endereço http(s). Foto em base64 estouraria o limite do documento. */
    foto?: string;
    duracaoTexto?: string;
    /** O preparo de antes da visita (`Procedure.orientacoesPreProcedimento`). */
    orientacoes?: string;
  };
  data: string; // YYYY-MM-DD
  hora?: string; // HH:MM
  duracaoMin?: number;
  profissionalNome?: string;
  clinica: AppointmentLinkClinica;
  situacao: AppointmentLinkSituacao;
  resposta?: AppointmentLinkResposta;
  respondidoEm?: string; // ISO
  /**
   * A equipe ainda não aplicou a resposta ao atendimento. É o campo que a assinatura do painel
   * filtra — assim ela lê só o que é novo, e não a coleção inteira.
   */
  respostaPendente: boolean;
  /** Quando o painel da equipe copiou a resposta para o atendimento. */
  respostaAplicadaEm?: string; // ISO
  /** O desfecho do último pedido de outro horário, para a paciente ver na própria página. */
  decisaoRemarcacao?: 'aprovada' | 'recusada';
  decisaoEm?: string; // ISO
  createdAt: string;
  updatedAt?: string;
}

// ==========================================
// ESTOQUE — TIPOS
// ==========================================

/**
 * Um material do estoque: o que a clínica compra e usa nos procedimentos.
 *
 * Os dois valores são **por unidade de uso**, e não por embalagem: a toxina vem em frasco de
 * 100 U, mas o atendimento usa 20 U — é o custo da unidade que permite calcular o de cada
 * atendimento. O cadastro ajuda a chegar nele a partir do preço da embalagem.
 *
 * Sem saldo, por enquanto: esta é a lista de materiais e dos seus custos. O uso registrado em
 * cada atendimento já fica gravado, então ligar o saldo depois não exige refazer nada.
 */
export interface ProdutoDeEstoque {
  id: string;
  nome: string;
  /** Unidade de uso: "U", "ml", "un", "seringa", "ampola"… */
  unidade: string;
  /** Valor comprado — quanto a unidade custa para a clínica. */
  custoUnitario: number;
  /**
   * Valor repassado à cliente, por unidade. Só entra em total no item de orçamento marcado
   * "calcular por consumo de produto" (`QuoteItem.calculadoPorConsumo`); fora dele é informativo.
   */
  valorCliente: number;
  /**
   * Comprado em caixa: os valores digitados são os da caixa, e os por unidade acima saem da
   * divisão — gravados já divididos, para o resto do sistema continuar lendo só a unidade.
   * Ausente = valores digitados direto por unidade.
   */
  caixa?: CaixaDoProduto;
  marca?: string;
  /**
   * O que o produto é, independente de nome e marca — "Ácido hialurônico" agrupa o Voluma e o
   * Restylane. O estoque mostra a quantidade por tipo. Texto livre; o agrupamento compara sem
   * acento e sem maiúscula (`chaveDeNome`). Ausente = "Sem tipo".
   */
  tipo?: string;
  observacoes?: string;
  /**
   * Sai das listas de escolha, mas continua existindo. É o "excluir" de um produto que já foi
   * usado: o histórico guarda o nome e o preço do dia, e o consumo padrão que ainda apontar
   * para ele segue calculando.
   */
  arquivado?: boolean;
  createdAt: string;
  updatedAt?: string;
}

/** A caixa de 5 frascos por R$ 500: a sessão gasta frasco, então o custo é R$ 100 por frasco. */
export interface CaixaDoProduto {
  /** Quantas unidades de uso vêm numa caixa. */
  unidades: number;
  /** Valor comprado da caixa inteira. */
  custo: number;
  /** Valor repassado à cliente pela caixa inteira. */
  valorCliente: number;
}

/** Uma linha do consumo padrão: qual produto e quanto dele, por sessão. */
export interface ItemDeConsumoPadrao {
  produtoId: string;
  quantidade: number;
}

/**
 * O que um procedimento costuma consumir, por sessão — o que abre preenchido no registro de
 * materiais do atendimento e no custo estimado do orçamento.
 *
 * Um documento por procedimento, com o id dele: "um consumo padrão por procedimento" passa a
 * ser impossível de violar. Guarda só produto e quantidade; os preços são lidos do produto na
 * hora de usar, porque isto é configuração viva e não registro.
 */
export interface ConsumoPadrao {
  /** Igual ao `procedureId`. */
  id: string;
  procedureId: string;
  itens: ItemDeConsumoPadrao[];
  updatedAt?: string;
}

/**
 * Um material usado, com o preço **congelado** no momento do registro.
 *
 * O produto pode subir de preço, mudar de nome ou ser arquivado depois; o custo do atendimento
 * de março continua sendo o de março. Mesma razão pela qual o orçamento espelha o nome da
 * profissional.
 */
export interface MaterialUsado {
  /** Ausente = material digitado à mão, fora do estoque. */
  produtoId?: string;
  nome: string;
  unidade: string;
  quantidade: number;
  custoUnitario: number;
  valorCliente: number;
  /**
   * De que lote(s) a quantidade saiu — só nos materiais do atendimento com baixa no estoque. Uma
   * linha pode atravessar dois lotes quando o primeiro acaba. É o que rastreia em quem cada lote
   * foi usado.
   */
  lotes?: SaidaDeLote[];
}

/** Uma parte de um material usado, tirada de um lote do estoque. */
export interface SaidaDeLote {
  loteId: string;
  /** O código do lote e a validade, espelhados para o atendimento ler sem buscar o lote. */
  lote?: string;
  validade?: string; // YYYY-MM-DD
  quantidade: number;
}

/** Uma correção manual do saldo de um lote — perda, vencido, contagem. */
export interface AjusteDeLote {
  em: string; // ISO
  de: number;
  para: number;
  motivo: string;
  porNome?: string;
}

/**
 * Um lote no estoque: o que entrou numa compra (ou no estoque inicial), com o saldo que ainda
 * resta. As quantidades são sempre na **unidade de uso** do produto (U, ml, seringa) — a compra em
 * caixa já entra multiplicada.
 *
 * O saldo desce com os materiais lançados no relatório do atendimento, do lote que vence primeiro
 * (ver `planejarBaixa` em `utils/lotes.ts`), e com os ajustes manuais.
 */
export interface LoteDeEstoque {
  id: string;
  produtoId: string;
  /** Espelhos do produto no dia da compra, para a lista não depender dele. */
  produtoNome: string;
  marca?: string;
  /** Quanto entrou. */
  quantidade: number;
  /** Quanto ainda resta. */
  saldo: number;
  /** Custo de uma unidade de uso nesta compra. */
  custoUnitario: number;
  lote?: string;
  validade?: string; // YYYY-MM-DD
  dataCompra: string; // YYYY-MM-DD
  pedidoId?: string;
  fornecedor?: string;
  ajustes?: AjusteDeLote[];
  createdAt: string;
  updatedAt?: string;
}

/**
 * O que se guarda de um tipo de produto além do nome nos produtos: a quantidade mínima. Um
 * documento por tipo, com a chave do nome como id; só existe quando alguém define o mínimo.
 */
export interface TipoDeProduto {
  id: string;
  nome: string;
  /** Abaixo disto, o tipo aparece em destaque no Estoque. Na `unidade`. */
  minimo?: number;
  unidade?: string;
  updatedAt?: string;
}

/** Uma linha do pedido de compra, como foi comprada. Vira um lote. */
export interface ItemDoPedido {
  produtoId: string;
  nome: string;
  marca?: string;
  /** Na unidade da compra: unidades de uso, ou embalagens quando `porEmbalagem`. */
  quantidade: number;
  porEmbalagem: boolean;
  /** Quantas unidades de uso vêm numa embalagem — só com `porEmbalagem`. */
  unidadesPorEmbalagem?: number;
  /** Preço de uma unidade da compra (uma unidade de uso, ou uma embalagem). */
  valorUnitario: number;
  lote?: string;
  validade?: string; // YYYY-MM-DD
  /** O lote que esta linha criou. */
  loteId: string;
}

/** A foto ou o PDF do pedido, no Storage. */
export interface AnexoDoPedido {
  url: string;
  nome: string;
  tipo: string; // MIME
  caminho: string; // no Storage, para apagar junto com o pedido
  enviadoEm: string;
}

/**
 * Um pedido de compra registrado no Estoque — ou o "estoque inicial", o que já estava na prateleira
 * quando o controle começou. Cada linha vira um lote; o custo de cada produto passa a ser o desta
 * compra.
 */
export interface PedidoDeCompra {
  id: string;
  dataCompra: string; // YYYY-MM-DD
  fornecedor?: string;
  /** Número da nota ou do pedido. */
  numero?: string;
  observacoes?: string;
  anexo?: AnexoDoPedido;
  itens: ItemDoPedido[];
  total: number;
  estoqueInicial?: boolean;
  criadoPorUid?: string;
  criadoPorNome?: string;
  createdAt: string;
}

/**
 * O custo estimado de material de um orçamento — interno, só da equipe.
 *
 * Mora em coleção própria (`quote_costs`), **nunca** dentro do `Quote`: o orçamento é lido sem
 * login pelo link da cliente, e custo e margem gravados nele ficariam à vista dela no navegador.
 * O id é o do orçamento; cada item aponta para o `QuoteItem` pelo id.
 *
 * Nasce do consumo padrão de cada procedimento × o número de sessões do item, e é editável. Os
 * preços ficam congelados como estavam na emissão, como o próprio orçamento.
 */
export interface CustoDoOrcamento {
  /** Igual ao `Quote.id`. */
  id: string;
  quoteId: string;
  itens: { quoteItemId: string; materiais: MaterialUsado[] }[];
  custoTotal: number;
  valorClienteTotal: number;
  updatedAt?: string;
}

/**
 * Um procedimento dentro da simulação de custo: o nome, quantas sessões e os materiais que ele
 * gasta, com o preço congelado no momento em que a linha entrou.
 */
export interface ProcedimentoDaSimulacao {
  id: string;
  /** Origem no catálogo; ausente quando o procedimento foi digitado à mão. */
  procedureId?: string;
  titulo: string;
  /** 1 ou mais. Multiplica o consumo padrão ao recalcular — os materiais já são do total. */
  sessoes: number;
  materiais: MaterialUsado[];
}

/**
 * A simulação de custo de material de um ou mais procedimentos — para saber quanto do valor
 * cobrado vai embora em produto. Fica no Financeiro, e é toda interna: ao contrário do orçamento,
 * não tem link nem vai para a cliente, e o PDF dela mostra o custo de cada material.
 *
 * Cada profissional vê só as que ela criou; a administradora vê todas. Sem número: é conta da
 * equipe, identificada pela data, pela cliente e pelos procedimentos.
 */
export interface SimulacaoDeCusto {
  id: string;
  /** Opcional — a simulação pode ser de um procedimento, sem cliente nenhuma. */
  pacienteId?: string;
  pacienteNome?: string;
  procedimentos: ProcedimentoDaSimulacao[];
  /** Soma do custo de todos os materiais — gravado para a lista não precisar recalcular. */
  custoTotal: number;
  valorClienteTotal: number;
  /** De quem é: o login que criou. É por ele que a lista e as regras decidem quem vê. */
  criadoPorUid: string;
  /** O nome de quem criou, espelhado para a lista e o PDF. */
  criadoPorNome: string;
  createdAt: string;
  updatedAt?: string;
}

/**
 * Os materiais usados num atendimento.
 *
 * Coleção própria, e não dentro do `Attendance`, pelo mesmo motivo do acompanhamento: a coleção
 * de atendimentos é baixada inteira em toda sessão. No atendimento fica só a marca e o total
 * (`materiaisRegistradosEm`, `custoMateriais`).
 */
export interface MateriaisDoAtendimento extends MarcaDeArquivo {
  /** Igual ao `Attendance.id`. */
  id: string;
  atendimentoId: string;
  pacienteId: string;
  pacienteNome: string;
  procedureId?: string;
  procedimentoNome: string;
  data: string; // YYYY-MM-DD, a do atendimento
  itens: MaterialUsado[];
  custoTotal: number;
  valorClienteTotal: number;
  /**
   * Este registro deu baixa no estoque. Só os registros feitos depois de o controle de lotes
   * existir; os antigos, sem a marca, não mexem no estoque nem quando são corrigidos — senão
   * completar o valor de um atendimento de março tiraria do estoque de hoje.
   */
  baixaNoEstoque?: boolean;
  createdAt: string;
  updatedAt?: string;
}

// ==========================================
// MÓDULO DE FICHAS DE AVALIAÇÃO — TIPOS
// ==========================================

/**
 * As duas fichas clínicas que a profissional preenche, e que dividem os mesmos formatos:
 *
 * - **Ficha de avaliação** — a avaliação **antes** do procedimento. É emitida pela própria seção,
 *   para uma paciente e um procedimento, e preenchida no sistema ou impressa em branco. Não tem
 *   vínculo com atendimento nenhum.
 * - **Acompanhamento** — o registro **depois** de cada atendimento: foto, respostas e o que mais
 *   importar daquela sessão. Um por atendimento, com o id dele.
 *
 * A ordem da jornada é Orçamento → Anamnese → Avaliação → Atendimento → Acompanhamento.
 *
 * Os dois tipos usam `EvaluationTemplate` e `EvaluationRecord`, cada um em coleções próprias (ver
 * `COLECOES_DA_FICHA` em `databaseService.ts`) e com o vocabulário em `utils/fichasClinicas.ts`.
 * Uma ficha só com um campo `tipo` misturaria os dois no mesmo gerenciador — e o acompanhamento
 * de uma visita que já teve a avaliação antiga (id = atendimento) colidiria com ela.
 */

/**
 * O modelo: quais perguntas a clínica faz ao avaliar (ou acompanhar) determinado procedimento.
 *
 * O vínculo é **plural** de propósito. A depilação a laser tem treze áreas no catálogo e uma
 * única avaliação (fototipo, cor e espessura do pelo não mudam de buço para axila): ligar por
 * `categorias` resolve as treze de uma vez, como `mapearTemplatesPorProcedimento` já faz na
 * anamnese. `procedureIds` cobre o caso oposto, do procedimento avulso.
 *
 * Quando os dois alcançam o mesmo procedimento, **o específico vence** — o contrário da ordem em
 * `mapearTemplatesPorProcedimento`, onde a categoria vem primeiro porque as fichas por área
 * estavam sendo aposentadas de propósito. Aqui não: quem criou ficha para uma área só quis
 * sobrepor a da categoria. Ver `fichaDeAvaliacaoPara()`.
 */
export interface EvaluationTemplate {
  id: string;
  /** Nome exibido. Livre, porque uma ficha pode cobrir vários procedimentos e não herda nome de nenhum. */
  nome: string;
  /** Procedimentos ligados um a um. */
  procedureIds?: string[];
  /** Categorias inteiras do catálogo — todo procedimento delas herda esta ficha. */
  categorias?: string[];
  /**
   * Restringe o vínculo por procedimento a alguns focos dele (`Procedure.focos`): procedureId →
   * focos em que a ficha vale. Procedimento ausente daqui, ou com lista vazia, = vale para todos
   * os focos dele. É o que separa o relatório da "Harmonização Glútea · Trocanter" do da
   * "· Celulite", e a avaliação de glúteo da avaliação de laser — ver `fichaDeAvaliacaoPara()`.
   */
  focosPorProcedimento?: Record<string, string[]>;
  perguntas: AnamnesisQuestion[];
  /** Liga o upload da foto daquela sessão (o registro de evolução), anotável como o mapa. */
  temFotoSessao: boolean;
  /**
   * Mapa anatômico que a profissional rabisca. Mesmo trio da anamnese, resolvido pelo mesmo
   * `resolveTemplatePhoto()` — o mapa do glúteo feminino não serve ao masculino, e uma imagem só
   * faria a migração descartar metade do que a clínica já tinha cadastrado.
   */
  fotoModeloUrl?: string;
  fotoModeloFemininoUrl?: string;
  fotoModeloMasculinoUrl?: string;
  descricao?: string;
  /** Mesma trava de `AnamnesisTemplate.migracoesAplicadas`: mora no documento, não no navegador. */
  migracoesAplicadas?: string[];
  updatedAt?: string;
}

/** Um bloco do relatório com mais de um foco — ver `EvaluationRecord.blocosDeFoco`. */
export interface BlocoDeFoco {
  foco: string;
  /** A ficha-modelo do foco. Ausente = foco sem ficha própria: o bloco nasce vazio. */
  templateId?: string;
  /** Os ids das perguntas do bloco, na ordem — as da ficha e as criadas na hora nele. */
  perguntaIds: string[];
}

/** Uma foto da sessão, com a versão anotada e o estado do editor de anotação. */
export interface FotoDaSessao {
  url: string;
  /** Versão "achatada" com as anotações, usada na tela e no PDF. */
  anotadaUrl?: string;
  /** Estado do canvas (JSON do Fabric.js), para reabrir e continuar anotando. */
  anotacoesJson?: string;
  /**
   * Legenda curta que identifica a foto — "frente", "perfil direito", "detalhe da cicatriz".
   * Sem ela, seis fotos parecidas de uma sessão só se distinguem pela ordem em que subiram.
   */
  legenda?: string;
}

/**
 * Perguntas que entraram **neste** registro sem virem da ficha-modelo do procedimento.
 *
 * Nasce do que a ficha-modelo não pergunta: no relatório, a profissional puxa as perguntas de
 * outra ficha-modelo (um grupo por ficha); em toda ficha, cria perguntas na hora — com o tipo de
 * resposta que escolher. Na avaliação personalizada, são as únicas perguntas. Mora no registro, e não
 * vira ficha-modelo, porque é a solução daquele atendimento — cadastrar a ficha do procedimento
 * continua sendo o caminho para os próximos.
 *
 * O grupo inteiro fica gravado, inclusive as perguntas ainda sem resposta: o `perguntasSnapshot`
 * só guarda as respondidas, e reabrir a ficha para completar faria sumir justamente o que faltava.
 */
export interface GrupoDePerguntasExtra {
  id: string;
  /** Nome da ficha-modelo de onde veio, ou "Perguntas adicionais" no grupo dos campos livres. */
  titulo: string;
  /** Ficha-modelo de origem. Ausente no grupo dos campos livres. */
  origemFichaId?: string;
  origemTipo?: 'avaliacao' | 'acompanhamento';
  /** `true` = o grupo das perguntas criadas na hora: texto, tipo e opções editáveis. */
  livre?: boolean;
  /**
   * No relatório com mais de um foco: o bloco do foco a que este grupo de perguntas criadas na
   * hora pertence. Ausente = o grupo de sempre, no fim da ficha.
   */
  foco?: string;
  /**
   * Cópia das perguntas, com ids próprios do grupo — duas fichas-modelo podem ter nascido uma da
   * outra e repetir ids, e a resposta de uma não pode aparecer na outra.
   */
  perguntas: AnamnesisQuestion[];
}

/**
 * Uma ficha preenchida — avaliação ou acompanhamento.
 *
 * - **Avaliação**: `id` próprio (`aval-<uuid>`), sem atendimento. As avaliações do tempo em que
 *   eram uma por visita continuam com `id` = `atendimentoId`, e seguem abrindo normalmente: para a
 *   lista e a linha do tempo, elas são avaliações como qualquer outra.
 * - **Acompanhamento**: `id` = `atendimentoId`. A busca vira um `getDoc` direto, e "um
 *   acompanhamento por atendimento" passa a ser impossível de violar.
 *
 * Mora em coleção própria, e não dentro do `Attendance`, porque `subscribeToAttendances` assina a
 * coleção **inteira**: respostas e URLs de foto dentro do atendimento seriam baixadas por toda a
 * clínica em toda sessão, e cada correção de observação reescreveria o documento inteiro — a cota
 * do Firestore aqui é por KB gravado.
 */
export interface EvaluationRecord extends MarcaDeArquivo {
  id: string;
  /** Obrigatório no acompanhamento. Na avaliação, só nas antigas (uma por visita). */
  atendimentoId?: string;
  pacienteId: string;
  /** Espelham o momento do registro, como fazem a ficha e o orçamento. */
  pacienteNome: string;
  pacienteGenero?: PatientGender;
  procedureId?: string;
  procedimentoNome: string;
  /** Os focos / aplicações do atendimento, espelhados dele no momento do registro. */
  focos?: string[];
  /** **Legado**: o foco único. Ler por `focosDe()`. */
  foco?: string;
  /**
   * Os blocos do relatório com mais de um foco: um por foco, com a ficha-modelo dele (quando tem)
   * e as perguntas que entraram no bloco. Gravado para o relatório reaberto, e o PDF, mostrarem os
   * mesmos blocos mesmo que as fichas-modelo mudem depois. Ausente = relatório de uma ficha só.
   */
  blocosDeFoco?: BlocoDeFoco[];
  /** YYYY-MM-DD. No acompanhamento, a data da visita; na avaliação, a data em que foi feita. */
  dataAtendimento: string;
  professionalId?: string;
  profissionalNome?: string;
  templateId?: string;
  respostas: Record<string, any>; // questionId -> valor
  /**
   * Só as perguntas **efetivamente respondidas**, e não a ficha-modelo inteira.
   *
   * Congelar é o que impede uma pergunta reescrita hoje de mudar o sentido de uma avaliação de
   * meses atrás — mesma razão do `perguntasSnapshot` da anamnese. Guardar só as respondidas é o
   * que evita pagar KB por pergunta em branco em todo registro.
   */
  perguntasSnapshot: AnamnesisQuestion[];
  /** Perguntas puxadas de outra ficha-modelo e campos livres — ver `GrupoDePerguntasExtra`. */
  gruposExtras?: GrupoDePerguntasExtra[];
  fotoModeloUrl?: string;
  fotoModeloAnotadaUrl?: string;
  fotoModeloAnotacoesJson?: string;
  /**
   * As fotos daquela sessão — o registro de evolução, tirado na clínica. Uma sessão costuma pedir
   * mais de um ângulo (frente, perfil, detalhe), e cada foto se anota à parte.
   *
   * Presente = é a fonte de verdade, mesmo vazia (foi assim que a última foto foi removida).
   * Ausente = ficha de antes da lista, que só tinha `fotoSessaoUrl`. Ler sempre por
   * `fotosDaSessao()`, que resolve os dois casos.
   */
  fotosSessao?: FotoDaSessao[];
  /**
   * **Legado** — a foto única de antes da lista. Continua sendo gravada como espelho da primeira
   * foto, para uma aba antiga do app ainda aberta em outro aparelho não mostrar a ficha sem foto.
   */
  fotoSessaoUrl?: string;
  fotoSessaoAnotadaUrl?: string;
  fotoSessaoAnotacoesJson?: string;
  /**
   * Só na avaliação: os produtos do estoque que o procedimento deve consumir, com a quantidade
   * estimada e o preço do dia congelado — as linhas de consumo do item do procedimento avaliado,
   * no orçamento montado dentro da avaliação (ver `orcamentoId`).
   *
   * Pode morar aqui porque `evaluation_records` exige login. Nunca vai para a anamnese nem para o
   * orçamento: os dois são lidos sem login pelo link da paciente.
   */
  consumoEstimado?: MaterialUsado[];
  /**
   * Só na avaliação: o orçamento montado dentro dela, a partir do consumo estimado. Reabrir a
   * avaliação traz e edita este mesmo orçamento — sem ele, salvar de novo criaria outro número.
   *
   * O elo mora só aqui: o orçamento é lido sem login pelo link da paciente, e não leva nada da
   * avaliação.
   */
  orcamentoId?: string;
  /**
   * Só na avaliação: personalizada — sem ficha-modelo nem perguntas gerais; as perguntas foram
   * criadas na hora e moram em `gruposExtras`. `procedimentoNome` é "Avaliação personalizada".
   */
  personalizada?: boolean;
  /**
   * Nota clínica da avaliação. **Não** é o `Attendance.observacoes`, que é a nota da recepção
   * escrita ao lançar a visita ("chegou atrasada, trocou de procedimento") — e que é baixada com
   * a coleção inteira de atendimentos.
   */
  observacoes?: string;
  preenchidoEm: string; // ISO do 1º salvamento
  createdAt: string;
  updatedAt?: string;
}

// ==========================================
// DOCUMENTOS DA CLÍNICA (contrato, garantia, termo, orientações) — ver utils/documentosDaClinica.ts
// ==========================================

export type TipoDeDocumento = 'contrato' | 'garantia' | 'termo' | 'orientacoes' | 'outro';

/**
 * Como a cliente aceita: `simples` (marcar "li e aceito"), `reforcado` (o nome digitado e a
 * assinatura com o dedo) ou `papel` (impresso, assinado à mão e anexado pela equipe).
 */
export type NivelDoAceite = 'simples' | 'reforcado' | 'papel';

/** `document_templates/{id}`: o texto que a clínica reaproveita, com campos entre chaves. */
export interface ModeloDeDocumento {
  id: string;
  nome: string;
  tipo: TipoDeDocumento;
  nivel: NivelDoAceite;
  texto: string;
  /** Ainda em rascunho: não aparece na hora de enviar um documento. */
  rascunho: boolean;
  createdAt: string;
  updatedAt?: string;
}

/**
 * `correcao`: a cliente pediu para corrigir. `substituido`: uma versão nova foi enviada no lugar.
 * Só o servidor tira um documento de `rascunho`.
 */
export type SituacaoDoDocumento = 'rascunho' | 'enviado' | 'correcao' | 'aceito' | 'cancelado' | 'substituido';

/** Os dados da cliente como estavam quando o documento foi enviado — é com eles que ela se identifica. */
export interface ClienteDoDocumento {
  nome: string;
  cpf?: string; // Só dígitos
  dataNascimento?: string; // YYYY-MM-DD
  endereco?: string;
  contato?: string;
  email?: string;
}

/**
 * `documents/{id}`: um documento de uma cliente. O id é um `crypto.randomUUID()` — é ele que vai no
 * link —, e enquanto for rascunho a equipe edita `textoBase` e `valores`. Ao enviar, o servidor
 * preenche, congela o `texto` e calcula o `codigo`; daí em diante ninguém mais o altera.
 */
export interface DocumentoDaClinica extends MarcaDeArquivo {
  id: string;
  titulo: string;
  tipo: TipoDeDocumento;
  nivel: NivelDoAceite;
  situacao: SituacaoDoDocumento;
  /** 1, 2, 3… Cada correção gera uma versão, com outro id e outro link. */
  versao: number;
  versaoAnteriorId?: string;
  modeloId?: string;
  pacienteId: string;
  pacienteNome: string;
  orcamentoId?: string;
  orcamentoNumero?: string;
  /** O texto com os campos entre chaves (`{nome}`), como a equipe edita. */
  textoBase: string;
  /** O que a equipe preencheu à mão ou veio do orçamento: procedimentos, valor, pagamento. */
  valores: Record<string, string>;
  // ----- Daqui para baixo, só o servidor grava -----
  /** O texto final, congelado no envio. */
  texto?: string;
  /** SHA-256 do título, da versão e do texto (ver `textoDoCodigo`). */
  codigo?: string;
  cliente?: ClienteDoDocumento;
  clinica?: ReciboClinica;
  enviadoEm?: string; // ISO
  enviadoPorNome?: string;
  pedidoDeCorrecao?: { texto: string; em: string };
  aceitoEm?: string; // ISO
  /** Como foi aceito de fato: um documento enviado pelo link pode acabar assinado no papel. */
  aceitoComo?: NivelDoAceite;
  canceladoEm?: string; // ISO
  substituidoPor?: string;
  createdAt: string;
  updatedAt?: string;
  criadoPorUid?: string;
}

/** Um arquivo do documento assinado no papel. */
export interface ArquivoAssinado {
  caminho: string; // No Storage, dentro da clínica
  nome: string;
  tipo: string; // MIME
  tamanho: number;
  /** SHA-256 do arquivo: prova que ele não foi trocado depois. */
  codigo: string;
  /** O servidor abriu o arquivo e conferiu o código, e não só recebeu o do navegador. */
  conferido: boolean;
}

/**
 * `document_acceptances/{id}`: a prova do aceite. Só o servidor grava, e ninguém altera nem apaga.
 * Num documento, o id é o do documento; numa anamnese, um id próprio a cada envio.
 */
export interface ProvaDoAceite {
  id: string;
  tipo: 'documento' | 'ficha';
  /** O documento ou a ficha aceita. */
  documentoId: string;
  pacienteId?: string;
  titulo: string;
  versao: number;
  nivel: NivelDoAceite;
  /** O texto exato que foi aceito, e o código dele. */
  texto: string;
  codigo: string;
  nome: string;
  cpf?: string;
  em: string; // ISO, com a hora do servidor
  /** Como se soube que era ela. */
  identidade: 'cpf-e-nascimento' | 'link' | 'presencial';
  ip?: string;
  /** Todos os endereços por onde o pedido passou, como chegaram ao servidor. */
  ipsDoCaminho?: string;
  aparelho?: string;
  // Reforçado
  nomeDigitado?: string;
  assinatura?: string; // PNG embutido (data URL)
  // Papel
  assinadoEm?: string; // YYYY-MM-DD
  arquivos?: ArquivoAssinado[];
  registradoPorNome?: string;
  // Ficha
  /** SHA-256 das respostas enviadas junto com o aceite. */
  codigoDasRespostas?: string;
}

/** O resumo do aceite que fica na própria ficha de anamnese. */
export interface AceiteDaFicha {
  provaId: string;
  em: string;
  codigo: string;
}
