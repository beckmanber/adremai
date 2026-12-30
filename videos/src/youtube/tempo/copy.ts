// Todo texto da tela do vídeo "antes e depois de um dia". Pessoas e empresas fictícias; sem números de horas.
import type { TitleCopy } from "../copy";
import type { TempoId } from "./timeline";

export const COPY: Record<TempoId, TitleCopy[]> = {
  abertura: [
    { lines: ["Todo founder tem 24 horas."], size: 84, maxW: 1600 },
    { lines: ["A diferença é onde elas vão."], emphasis: "onde elas vão.", size: 84, maxW: 1600 },
  ],
  divisao: [{ lines: ["O mesmo dia. Dois jeitos."], emphasis: "Dois jeitos.", size: 64, maxW: 1600 }],
  manha: [],
  tarde: [],
  noite: [],
  soma: [{ lines: ["As mesmas 24 horas. Outro dia."], emphasis: "Outro dia.", size: 72, maxW: 1600 }],
  importa: [{ lines: ["Tempo para o que importa."], emphasis: "importa.", size: 96, maxW: 1600 }],
  fecho: [{ lines: ["Seu cofundador de IA"], size: 64, maxW: 1200 }],
};

export const UI = {
  sides: ["Sozinho", "Com o Adremai"],
  you: "Você",
  manha: {
    inbox: "Caixa de entrada",
    unread: "não lidos",
    draft: "Rascunho do post",
    draftText: "Hoje quero falar sobre como a gente",
    renewed: "Sua assinatura foi renovada",
    canceled: "Conversa com cliente: cancelada",
    canceledWhy: "Sem tempo hoje",
    morning: "Bom dia. 3 entregas prontas.",
    deliveries: ["Post publicado", "E-mails respondidos", "Relatório da semana"],
    call: "Conversa com cliente",
    callWho: "Marina · Fluxa",
    notes: "O que a Marina disse",
    insights: ["Quer ouvir o time de vendas também", "Hoje faz entrevistas na mão", "Pagaria por um plano para times"],
    idea: "Ideia nova para o produto",
  },
  tarde: {
    todo: "A fazer",
    today: "hoje",
    tasks: ["Corrigir a página de preços", "Agendar posts da semana", "Responder 3 leads", "Montar o relatório", "Revisar a campanha"],
    error: "Algo deu errado. Tente de novo.",
    product: "Pensando o produto",
    columns: ["Ideias", "Agora"],
    stickies: ["Plano para times", "Entrevista por voz em grupo", "Resumo automático"],
    terminal: "Atividade do cofundador",
    log: ["Site · página de preços corrigida", "Conteúdo · 2 posts agendados", "Prospecção · 5 e-mails enviados", "Análises · relatório pronto"],
    extra: "Vendas · 2 respostas novas",
    ready: "Pronto para amanhã",
  },
  noite: {
    still: "Ainda respondendo e-mails",
    left: "restantes",
    dinner: "Jantar em casa",
    night: "Turno da noite",
    routines: ["Fila revisada", "Posts de amanhã agendados", "Site testado"],
    goodnight: "Boa noite.",
  },
  soma: {
    operation: "Operação",
    matters: "O que importa",
  },
  importa: {
    things: ["Falar com clientes", "Pensar o produto", "Jantar em casa", "Dormir bem"],
    running: "Enquanto isso, o Adremai cuida da operação",
  },
};

function flatten(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(flatten);
  if (v && typeof v === "object") return Object.values(v).flatMap(flatten);
  return [];
}

export const ALL_SCREEN_TEXT: string[] = flatten(UI);
