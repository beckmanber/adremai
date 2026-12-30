// Todo texto que aparece na tela do teaser. Títulos por cena (COPY) e textos de interface (UI), numa fonte só,
// para o teste barrar o que não pode aparecer (forma feminina, "em breve", nomes internos, atalhos).
import type { SceneId } from "./timeline";

export type TitleCopy = { lines: string[]; emphasis?: string; size: number; maxW: number };

const side = (lines: string[], emphasis?: string): TitleCopy => ({ lines, emphasis, size: 78, maxW: 700 });

export const COPY: Record<SceneId, TitleCopy[]> = {
  abertura: [
    { lines: ["Toda empresa começa com alguém", "fazendo tudo sozinho."], size: 76, maxW: 1500 },
    { lines: ["Agora não precisa."], emphasis: "não precisa.", size: 150, maxW: 1600 },
  ],
  ideia: [side(["Traga uma ideia.", "Ou nenhuma."], "Ou nenhuma.")],
  autonomo: [side(["Pesquisa, nome", "e marca.", "Sozinho."], "Sozinho.")],
  site: [side(["Site no ar", "na hora."], "na hora."), side(["Editor incluso.", "Sem programador."], "Sem programador.")],
  documentos: [side(["Tudo documentado.", "Tudo seu."], "Tudo seu.")],
  tarefas: [side(["Ele escolhe o", "próximo passo."], "próximo passo.")],
  noite: [{ lines: ["Você dorme.", "Ele trabalha."], emphasis: "Ele trabalha.", size: 120, maxW: 1300 }],
  crescimento: [{ lines: ["Posts, e-mails, clientes e anúncios."], emphasis: "clientes e anúncios.", size: 76, maxW: 1600 }],
  portfolio: [{ lines: ["Uma empresa. Ou várias."], emphasis: "Ou várias.", size: 90, maxW: 1600 }],
  fecho: [{ lines: ["Seu cofundador de IA"], size: 64, maxW: 1200 }],
};

export const UI = {
  ideia: {
    question: "O que devemos construir?",
    options: ["Descrever minha ideia", "Não tenho ideia", "Já tenho uma empresa"],
    rolling: "Pensando numa ideia…",
    kicker: "Ideia automática",
    idea: "Sondo",
    ideaLine: "Pesquisa com clientes feita por IA, para times de SaaS.",
  },
  autonomo: {
    terminal: "Atividade do cofundador",
    aside: "Enquanto você faz outra coisa.",
    log: [
      "Pesquisando o mercado de pesquisa com clientes",
      "14 fontes lidas e registradas",
      "Concorrentes mapeados: 6",
      "3 nomes avaliados · domínio conferido",
      "Nome escolhido: Sondo",
      "Desenhando a identidade visual",
      "Escrevendo os textos do site",
    ],
    palette: "Paleta",
    symbol: "Símbolo",
    type: "Tipografia",
    typeName: "Sora · Inter",
    colorNames: ["Petróleo", "Menta", "Areia", "Tinta"],
  },
  site: {
    url: "sondo.adremai.site",
    domain: "sondo.com.br",
    nav: ["Produto", "Preços", "Entrar"],
    hero: "Entenda seus clientes sem marcar reunião.",
    heroEdited: "Ouça seus clientes em escala.",
    sub: "Entrevistas por voz conduzidas por IA. Respostas organizadas no mesmo dia.",
    cta: "Começar grátis",
    benefits: [
      ["Entrevistas por voz", "A IA conversa com cada cliente."],
      ["Temas em minutos", "Padrões agrupados sozinhos."],
      ["Direto no roadmap", "Cada achado vira decisão."],
    ],
    footer: "Privacidade · Termos · Cookies",
    copyright: "© Sondo",
    live: "No ar",
    editor: "Editor do site",
    editorTools: ["Texto", "Link", "Duplicar", "Ordem", "Seção nova"],
    publish: "Publicar",
    newVersion: "Nova versão no ar",
    included: "Editor incluso",
    ownDomain: "Domínio próprio",
    duplicated: "Bloco duplicado",
  },
  documentos: {
    list: ["Identidade de marca", "Manual da marca", "Perfil da empresa", "Missão", "Roadmap"],
    identity: "Identidade de marca",
    identityLead: "Uma marca calma e precisa, para quem decide produto ouvindo gente de verdade.",
    copied: "Cor copiada",
    roadmap: "Roadmap",
    roadmapHeading: "Os próximos 90 dias",
    panel: "Documentos",
    milestones: ["Site no ar", "Primeiros 10 entrevistados", "Integração com o roadmap"],
    progress: "Progresso",
  },
  tarefas: {
    panel: "Próximas tarefas",
    fresh: "Nova",
    columns: ["Novas tarefas", "Em andamento", "Feitas"],
    tasks: ["Escrever o post de lançamento", "Analisar 5 concorrentes", "Documento: proposta de valor"],
    next: "Mapear canais de aquisição",
    choose: "Escolher",
    done: "Feita",
    attachment: "Análise · 5 concorrentes",
  },
  noite: {
    routines: ["Turno da noite", "Rotina de conteúdo", "Revisão do site"],
    routineDone: ["Fila revisada", "2 posts agendados", "Site testado"],
    morning: "Bom dia. 3 entregas prontas.",
    running: "Rodando…",
  },
  crescimento: {
    x: "X",
    now: "· agora",
    stats: ["respostas", "compartilhamentos", "curtidas"],
    send: "Enviar",
    fromLabel: "De",
    toLabel: "Para",
    replies: "Respostas",
    post: "Lançamos a Sondo: entrevistas com clientes por voz, conduzidas por IA. Você ouve 50 clientes enquanto toma café.",
    posted: "Publicado",
    email: "E-mail",
    from: "sondo-k7q2m@adremai.com",
    subject: "Uma pergunta rápida sobre seus clientes",
    body: "Oi, Marina. Vi que a Fluxa lançou o plano para times. Como vocês ouvem os clientes hoje?",
    sent: "Enviado",
    outreach: "Prospecção",
    leads: [
      ["Marina Teles", "Fluxa"],
      ["Rafael Okubo", "Contafy"],
      ["Bianca Rocha", "Lumo Labs"],
      ["Diego Paes", "Vetra"],
      ["Helena Duarte", "Pilota"],
      ["Caio Mendes", "Nuvio"],
    ],
    statuses: ["Enviado", "Respondeu", "Aberto"],
    ads: "Meta Ads",
    campaign: "Campanha · Lançamento",
    active: "Ativa",
    clicks: "Cliques",
    media: "Mídia",
  },
  portfolio: {
    heading: "Suas empresas",
    companies: [
      ["Sondo", "Pesquisa com clientes por IA"],
      ["Trilho", "Logística de última milha"],
      ["Kora", "Cobrança automática para SaaS"],
    ],
    metrics: ["Visitas", "Usuários"],
  },
};

function flatten(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(flatten);
  if (v && typeof v === "object") return Object.values(v).flatMap(flatten);
  return [];
}

export const ALL_SCREEN_TEXT: string[] = flatten(UI);
