// Todo texto da tela do vídeo de anúncios. Sem "SaaS", "serviço", "agência" nem valores em reais; o gasto só com
// aprovação do founder (como no produto).
import type { TitleCopy } from "../copy";
import type { PedidoCopy } from "../teaser2/copy";
import type { AdsId } from "./timeline";

const side = (lines: string[], emphasis?: string): TitleCopy => ({ lines, emphasis, size: 78, maxW: 700 });

export const COPY: Record<AdsId, TitleCopy[]> = {
  abertura: [
    { lines: ["Anúncio não é um botão."], size: 84, maxW: 1600 },
    { lines: ["É trabalho de todo dia."], emphasis: "trabalho de todo dia.", size: 96, maxW: 1600 },
  ],
  pedido: [],
  criativos: [side(["Criativos", "na sua marca."], "na sua marca.")],
  testes: [side(["Testa. Pausa.", "Repete o que", "funciona."], "funciona.")],
  noite: [{ lines: ["Ajustes todo dia.", "Inclusive de madrugada."], emphasis: "Inclusive de madrugada.", size: 84, maxW: 1600 }],
  resumo: [],
  montagem: [{ lines: ["Você aprova. Ele cuida do resto."], emphasis: "Ele cuida do resto.", size: 84, maxW: 1600 }],
  fecho: [{ lines: ["Seu cofundador de IA"], size: 64, maxW: 1200 }],
};

export const PEDIDO: PedidoCopy = {
  n: "Anúncios",
  ask: "Quero anunciar o lançamento da Sondo.",
  work: ["Definindo o público", "Criando 6 criativos", "Escrevendo os textos"],
  reply: "Preparei a campanha. Posso ativar?",
  approve: { title: "Ativar campanha", detail: "Teto diário aprovado por você", button: "Aprovar", done: "Aprovado" },
};

export const RESUMO: PedidoCopy = {
  n: "Anúncios",
  ask: "Como estão os anúncios?",
  work: ["Juntando os resultados", "Comparando os criativos", "Escrevendo o resumo"],
  reply: "Aqui está a semana da campanha.",
};

export const UI = {
  ghosts: ["Públicos personalizados", "Estratégia de lance", "Configurar o pixel", "Orçamento por conjunto", "Posicionamentos", "Eventos de conversão"],
  campaign: { title: "Campanha · Lançamento", active: "Ativa", audience: "Público: líderes de produto", creatives: "6 criativos", cap: "Dentro do teto aprovado" },
  criativos: {
    headlines: ["Ouça seus clientes em escala.", "Uma pesquisa. Todas as vozes.", "Entrevistas sem agenda.", "Seu roadmap, com prova.", "50 clientes antes do café.", "Pare de adivinhar."],
    formats: ["Feed", "Stories", "Reels", "Feed", "Stories", "Feed"],
    copyTitle: "Texto do anúncio",
    copyText: "Seu time ouve clientes ou adivinha? A Sondo faz as entrevistas por você.",
  },
  testes: {
    variants: ["Versão A", "Versão B", "Versão C"],
    metric: "Cliques por mil",
    paused: "Pausado: rendimento baixo",
    winner: "Mais verba",
  },
  noite: {
    log: [
      ["01:12", "Público \"gestores\" pausado"],
      ["02:40", "Verba movida para a versão B"],
      ["04:05", "Novo criativo em teste"],
      ["05:30", "Horário de pico ajustado"],
    ],
    cap: "dentro do teto aprovado",
  },
  resumo: {
    title: "Semana da campanha",
    metrics: [["Cliques", "2.310"], ["Contatos", "214"], ["Custo por contato", "−32%"]],
    notes: ["A versão B rende o dobro das outras", "Stories trazem os contatos mais baratos", "Melhor horário: 19h às 22h"],
    next: "Próximo passo: duas variações da versão B",
  },
  montagem: ["Pedir", "Aprovar", "Rodar", "Ajustar", "Relatar"],
};

function flatten(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(flatten);
  if (v && typeof v === "object") return Object.values(v).flatMap(flatten);
  return [];
}

export const ALL_SCREEN_TEXT: string[] = [...flatten(UI), ...flatten(PEDIDO), ...flatten(RESUMO)];
