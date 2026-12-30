// Todo texto da tela do vídeo "o gargalo é você". Números são da demonstração (empresas fictícias), sem promessa.
import type { TitleCopy } from "../copy";
import type { EscalaId } from "./timeline";

const side = (lines: string[], emphasis?: string): TitleCopy => ({ lines, emphasis, size: 78, maxW: 700 });

export const COPY: Record<EscalaId, TitleCopy[]> = {
  gargalo: [
    { lines: ["Toda empresa trava no mesmo lugar."], size: 72, maxW: 1600 },
    { lines: ["Em você."], emphasis: "Em você.", size: 150, maxW: 1600 },
  ],
  abre: [side(["Uma fila.", "Seis trilhas."], "Seis trilhas.")],
  conteudo: [side(["Conteúdo:", "de 1 para 30."], "de 1 para 30.")],
  vendas: [side(["Mais conversas.", "Mesmo você."], "Mesmo você.")],
  site: [side(["Site e produto", "crescem sozinhos."], "crescem sozinhos.")],
  noite: [{ lines: ["Você dorme.", "A fila anda."], emphasis: "A fila anda.", size: 120, maxW: 1300 }],
  portfolio: [{ lines: ["De uma empresa para três."], emphasis: "para três.", size: 84, maxW: 1600 }],
  fecho: [{ lines: ["Seu cofundador de IA"], size: 64, maxW: 1200 }],
};

export const LANES = ["Conteúdo", "Vendas", "Site", "Produto", "Análises", "Operação"] as const;

export const UI = {
  gargalo: {
    requests: [
      "Site novo",
      "Post de lançamento",
      "Responder cliente",
      "Análise de concorrentes",
      "E-mail para leads",
      "Campanha de anúncios",
      "Proposta comercial",
      "Corrigir a página de preços",
      "Relatório da semana",
      "Thread no X",
      "Onboarding de cliente",
      "Ajustar o roadmap",
    ],
    queue: "Na fila",
    late: "Atrasado",
    you: "Você",
  },
  abre: {
    terminal: "Atividade do cofundador",
    log: [
      "Conteúdo · 3 posts agendados",
      "Vendas · 12 e-mails enviados",
      "Site · página de preços publicada",
      "Produto · teste de cadastro aprovado",
      "Análises · relatório da semana pronto",
      "Operação · proposta enviada",
      "Conteúdo · thread publicada",
      "Vendas · 2 respostas novas",
    ],
    done: "Feito",
    zero: "Fila zerada",
  },
  conteudo: {
    month: "Dezembro",
    weekdays: ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"],
    types: ["Post", "Thread", "Carrossel", "Reel"],
    counter: "posts no mês",
    sample: "Pesquisa com cliente não precisa de reunião. Precisa de boas perguntas.",
    toolbar: "Agenda de conteúdo",
    auto: "No piloto",
    company: "Sondo",
    posted: "Publicado",
  },
  vendas: {
    columns: ["Leads", "Contatados", "Responderam", "Reuniões"],
    terminal: "Prospecção",
    log: [
      "E-mail enviado · Marina, Fluxa",
      "E-mail enviado · Rafael, Contafy",
      "Resposta recebida · Bianca, Lumo Labs",
      "E-mail enviado · Diego, Vetra",
      "Reunião marcada · Helena, Pilota",
      "E-mail enviado · Caio, Nuvio",
      "Resposta recebida · Rafael, Contafy",
    ],
  },
  site: {
    url: "sondo.adremai.site",
    hero: "Entenda seus clientes sem marcar reunião.",
    versions: ["v1 · Lançamento", "v2 · Página de preços", "v3 · Blog", "v4 · Integrações", "v5 · Depoimentos", "v6 · Plano para times"],
    live: "Nova versão no ar",
    pages: ["Início", "Preços", "Blog", "Integrações", "Clientes", "Times"],
    history: "Versões",
    map: "Mapa do site",
    tests: "Testes",
    testList: ["Links", "Formulários", "Velocidade", "Acessibilidade", "Privacidade"],
    passed: "Aprovado",
  },
  noite: {
    morning: "Bom dia. 14 entregas prontas.",
    running: "Rodando",
  },
  portfolio: {
    you: "Você",
    companies: [
      ["Sondo", "Pesquisa com clientes por IA"],
      ["Trilho", "Logística de última milha"],
      ["Kora", "Cobrança automática para SaaS"],
    ],
    deliveries: "entregas hoje",
    live: "No ar",
  },
};

function flatten(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(flatten);
  if (v && typeof v === "object") return Object.values(v).flatMap(flatten);
  return [];
}

export const ALL_SCREEN_TEXT: string[] = [...flatten(UI), ...LANES];
