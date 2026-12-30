// Todo texto da tela do vídeo concept "dores do founder". Ferramentas aparecem só por função (sem marcas reais).
import type { TitleCopy } from "../copy";
import type { DorId } from "./timeline";

const side = (lines: string[], emphasis?: string): TitleCopy => ({ lines, emphasis, size: 78, maxW: 700 });

export const COPY: Record<DorId, TitleCopy[]> = {
  caos: [side(["Você abriu", "uma empresa."]), side(["Ganhou", "12 ferramentas."], "12 ferramentas.")],
  umLugar: [{ lines: ["Agora tudo mora num lugar só."], emphasis: "num lugar só.", size: 76, maxW: 1600 }],
  assinaturas: [side(["11 assinaturas.", "Uma."], "Uma.")],
  plataformas: [side(["9 plataformas.", "Um lugar."], "Um lugar."), side(["Mudou o nome?", "Muda em tudo."], "Muda em tudo.")],
  escala: [side(["Mais escala.", "Mesmo time."], "Mesmo time.")],
  estrategista: [side(["Um estrategista", "que nunca dorme."], "que nunca dorme.")],
  resumo: [{ lines: ["Menos ferramentas. Mais empresa."], emphasis: "Mais empresa.", size: 84, maxW: 1600 }],
  fecho: [{ lines: ["Seu cofundador de IA"], size: 64, maxW: 1200 }],
};

/** As quatro dores, na ordem em que o vídeo responde. */
export const DORES = ["Menos assinaturas", "Menos plataformas", "Mais escala", "Um estrategista"] as const;

/** Ferramentas genéricas (função + glifo do ícone). */
export const TOOLS = [
  ["Construtor de sites", "globe"],
  ["CRM", "people"],
  ["E-mail marketing", "mail"],
  ["Agenda de posts", "calendar"],
  ["Analytics", "chart"],
  ["Planilha de metas", "grid"],
  ["Pesquisa de mercado", "search"],
  ["Editor de imagens", "image"],
  ["Gerenciador de anúncios", "megaphone"],
  ["Quadro de tarefas", "kanban"],
  ["Documentos", "doc"],
  ["Formulários", "form"],
  ["Domínio e DNS", "link"],
  ["Banco de imagens", "camera"],
] as const;

export type Glyph = (typeof TOOLS)[number][1];

export const UI = {
  resumo: { proofs: ["11 → 1", "9 → 1", "6 trilhas", "24 h"] },
  caos: {
    notifications: [
      "Sua assinatura foi renovada",
      "Sua avaliação gratuita termina hoje",
      "Faça login novamente",
      "Integração desconectada",
      "Sua assinatura foi renovada",
      "Fatura disponível",
      "Limite do plano atingido",
      "Sua assinatura foi renovada",
      "Confirme seu e-mail",
      "Novo preço a partir do próximo mês",
      "Sua assinatura foi renovada",
    ],
    counter: "Assinaturas ativas",
    tabsLabel: "abas abertas",
    now: "agora",
    modalTitle: "Sessão expirada",
    modalCta: "Entrar de novo",
  },
  umLugar: {
    company: "Sondo",
    live: "No ar",
    sections: ["Agora", "Site", "Próximas tarefas", "O negócio", "Documentos", "Rotinas"],
    now: ["Site no ar", "3 entregas novas", "Rotina da noite concluída"],
    siteHero: "Entenda seus clientes sem marcar reunião.",
    siteCta: "Começar grátis",
    tasks: ["Escrever o post de lançamento", "Analisar 5 concorrentes", "Documento: proposta de valor"],
    choose: "Escolher",
    business: [["Público", "Times de produto"], ["Proposta", "Ouvir em escala"], ["Concorrentes", "6 mapeados"]],
    docs: ["Identidade de marca", "Manual da marca", "Perfil da empresa", "Roadmap"],
    routines: ["Turno da noite", "Rotina de conteúdo", "Revisão do site"],
    active: "Ativa",
  },
  assinaturas: {
    kicker: "01 · Menos assinaturas",
    renewed: "Renovada",
    one: "Uma assinatura",
    chips: ["Site", "Marca", "Documentos", "Tarefas", "Rotinas", "Posts", "E-mail", "Anúncios"],
    chipTool: [0, 7, 10, 9, 5, 3, 2, 8],
    allIn: "Tudo junto",
  },
  plataformas: {
    kicker: "02 · Menos plataformas",
    map: [
      ["Construtor de sites", "Site"],
      ["Documentos", "Documentos"],
      ["Quadro de tarefas", "Próximas tarefas"],
      ["Agenda de posts", "X"],
      ["E-mail marketing", "E-mail"],
      ["Gerenciador de anúncios", "Meta Ads"],
      ["CRM", "Prospecção"],
      ["Pesquisa de mercado", "O negócio"],
      ["Analytics", "Agora"],
    ],
    rename: { label: "Nome da empresa", from: "Sondo", to: "Ressoa" },
    targets: ["Site", "Manual da marca", "Post no X", "Assinatura do e-mail"],
    updated: "Atualizado",
    post: "Entrevistas com clientes por voz, conduzidas por IA.",
    published: "Publicado",
  },
  escala: {
    kicker: "03 · Mais escala",
    you: "Você",
    lanes: ["Site", "Conteúdo", "Prospecção", "Análises", "Anúncios", "Documentos"],
    stats: ["Entregas hoje", "Rotinas rodando", "Empresas"],
    agent: "Adremai",
  },
  estrategista: {
    kicker: "04 · Um estrategista",
    terminal: "Atividade do cofundador",
    log: [
      "Lendo 6 concorrentes",
      "Comparando preços e planos",
      "Ouvindo 38 respostas de clientes",
      "Agrupando temas: colaboração, preço, onboarding",
      "Cruzando com o roadmap",
      "Fontes registradas: 9",
      "Escrevendo a recomendação",
    ],
    recKicker: "Próximo passo recomendado",
    rec: "Lançar o plano para times",
    evidence: ["4 de 6 concorrentes cobram por equipe", "62% das respostas citam colaboração", "Encaixa no marco 3 do roadmap"],
    sources: "9 fontes registradas",
    choose: "Escolher",
    queued: "Próximas tarefas",
    fresh: "Nova",
    sourceTags: ["6 fontes", "38 respostas", "Roadmap"],
  },
};

function flatten(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(flatten);
  if (v && typeof v === "object") return Object.values(v).flatMap(flatten);
  return [];
}

export const ALL_SCREEN_TEXT: string[] = [...flatten(UI), ...DORES, ...TOOLS.map((t) => t[0])];
