// Todo texto da tela do teaser 2. Sem "SaaS", "serviço" nem "agência": o vídeo mostra, não explica.
import type { TitleCopy } from "../copy";
import type { T2Id } from "./timeline";

export const COPY: Record<T2Id, TitleCopy[]> = {
  abertura: [
    { lines: ["Você não precisa de mais um software."], size: 76, maxW: 1600 },
    { lines: ["Precisa do trabalho feito."], emphasis: "trabalho feito.", size: 96, maxW: 1600 },
  ],
  site: [],
  clientes: [],
  post: [],
  semana: [],
  noite: [{ lines: ["Você pede à noite.", "Está pronto de manhã."], emphasis: "Está pronto de manhã.", size: 84, maxW: 1600 }],
  montagem: [{ lines: ["Você pede. Ele entrega."], emphasis: "Ele entrega.", size: 96, maxW: 1600 }],
  fecho: [{ lines: ["Seu cofundador de IA"], size: 64, maxW: 1200 }],
};

/** `approve`: etapa opcional em que o founder aprova antes do efeito externo (ex.: gasto com anúncios). */
export type PedidoCopy = { n: string; ask: string; work: string[]; reply: string; approve?: { title: string; detail: string; button: string; done: string } };

export const PEDIDOS: Record<"site" | "clientes" | "post" | "semana", PedidoCopy> = {
  site: { n: "Pedido 01", ask: "Preciso de um site para a Sondo.", work: ["Pesquisando o mercado", "Desenhando a página", "Publicando"], reply: "Pronto. Está no ar." },
  clientes: { n: "Pedido 02", ask: "Quero mais clientes.", work: ["Encontrando contatos", "Escrevendo os e-mails", "Marcando conversas"], reply: "Marquei 3 conversas para esta semana." },
  post: { n: "Pedido 03", ask: "Lança a novidade amanhã no X.", work: ["Escrevendo o post", "Conferindo a voz da marca", "Agendando"], reply: "Agendado para amanhã, 9h." },
  semana: { n: "Pedido 04", ask: "Como foi a semana?", work: ["Juntando os números", "Comparando com a semana passada", "Escrevendo o resumo"], reply: "Aqui está o resumo." },
};

export const UI = {
  ghosts: ["Crie sua conta", "Tutorial 1 de 12", "Configurações", "Crie seu primeiro projeto", "Conecte sua integração", "Escolha um modelo"],
  composer: "Peça qualquer coisa",
  delivered: "Entregue",
  you: "Você",
  site: { url: "sondo.adremai.site", hero: "Entenda seus clientes sem marcar reunião.", cta: "Começar grátis", live: "No ar" },
  clientes: { agenda: "Esta semana", days: ["Seg", "Ter", "Qua", "Qui", "Sex"], meetings: [["Ter", "10:00", "Bianca · Lumo Labs"], ["Qua", "15:30", "Diego · Vetra"], ["Sex", "09:00", "Helena · Pilota"]], replies: "respostas" },
  post: { company: "Sondo", text: "Novidade: agora a Sondo entrevista o time inteiro de uma vez. Uma pesquisa, todas as vozes.", scheduled: "Agendado · amanhã, 9h", published: "Publicado", stats: [["respostas", 12], ["compartilhamentos", 31], ["curtidas", 148]] as [string, number][] },
  semana: {
    title: "Resumo da semana",
    metrics: [["Visitas", "1.240"], ["Contatos", "186"], ["Conversas", "6"]],
    notes: ["O post de terça trouxe metade das visitas", "Times de produto respondem mais rápido", "Duas conversas viraram proposta"],
    next: "Próximo passo: repetir o formato do post de terça",
  },
  noite: { askTime: "23:41", ask: "Dá para melhorar o título do site?", doneTime: "07:00", done: "Feito. Nova versão no ar." },
  montagem: ["Responder a Bianca", "Página de preços", "Thread do lançamento", "Proposta para a Kora", "Relatório do mês", "Novo e-mail de boas-vindas"],
};

function flatten(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(flatten);
  if (v && typeof v === "object") return Object.values(v).flatMap(flatten);
  return [];
}

export const ALL_SCREEN_TEXT: string[] = [...flatten(UI), ...flatten(PEDIDOS)];
