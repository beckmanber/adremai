// Todo texto da tela do vídeo "o funil que se monta sozinho". Números da demonstração (Sondo, fictícia), sem receita.
import type { TitleCopy } from "../copy";
import type { FunilId } from "./timeline";

const side = (lines: string[], emphasis?: string): TitleCopy => ({ lines, emphasis, size: 78, maxW: 700 });

export const COPY: Record<FunilId, TitleCopy[]> = {
  abertura: [
    { lines: ["Todo mundo tem um funil."], size: 84, maxW: 1600 },
    { lines: ["Quase ninguém tem", "tempo de cuidar dele."], emphasis: "tempo de cuidar dele.", size: 84, maxW: 1600 },
  ],
  montagem: [side(["O Adremai", "monta o funil."], "monta o funil.")],
  topo: [side(["Topo:", "gente chegando."], "gente chegando.")],
  meio: [side(["Meio: visitante", "vira contato."], "vira contato.")],
  fundo: [side(["Fundo: conversa", "vira reunião."], "vira reunião.")],
  noite: [{ lines: ["Você dorme.", "O funil roda."], emphasis: "O funil roda.", size: 120, maxW: 1300 }],
  painel: [{ lines: ["Seu funil. No piloto automático."], emphasis: "No piloto automático.", size: 76, maxW: 1600 }],
  fecho: [{ lines: ["Seu cofundador de IA"], size: 64, maxW: 1200 }],
};

export const STAGES = [
  { key: "topo", label: "Topo", channels: ["Posts", "Anúncios"] },
  { key: "meio", label: "Meio", channels: ["Site", "Formulário"] },
  { key: "fundo", label: "Fundo", channels: ["E-mails", "Reuniões"] },
] as const;

export const METRICS = [
  ["Visitantes", 1240],
  ["Contatos", 186],
  ["Respostas", 23],
  ["Reuniões", 6],
] as const;

export const UI = {
  montagem: {
    terminal: "Atividade do cofundador",
    log: ["Criando a campanha de lançamento", "Agendando 12 posts", "Publicando a página com formulário", "Escrevendo a sequência de e-mails", "Funil no ar"],
  },
  topo: {
    x: "X",
    company: "Sondo",
    now: "· agora",
    post: "Seu time de produto ouve clientes ou adivinha? A gente faz as entrevistas por você.",
    posted: "Publicado",
    ads: "Meta Ads",
    campaign: "Campanha · Lançamento",
    active: "Ativa",
    clicks: "Cliques",
    visitors: "Visitantes",
  },
  meio: {
    url: "sondo.adremai.site",
    hero: "Entenda seus clientes sem marcar reunião.",
    field: "Seu e-mail de trabalho",
    cta: "Quero testar",
    emails: ["marina@fluxa.io", "rafael@contafy.com", "bianca@lumolabs.co", "diego@vetra.app", "helena@pilota.com", "caio@nuvio.dev"],
    newContact: "Novo contato",
    contacts: "Contatos",
  },
  fundo: {
    sequence: "Sequência de e-mails",
    steps: [
      ["Dia 1", "Obrigado pelo interesse"],
      ["Dia 3", "Como times ouvem clientes"],
      ["Dia 7", "Vamos conversar 15 minutos?"],
    ],
    sent: "Enviado",
    replies: ["Bianca: \"Faz sentido, quando podemos falar?\"", "Diego: \"Topo uma demo na quinta.\"", "Helena: \"Manda o link da agenda.\""],
    agenda: "Agenda",
    days: ["Seg", "Ter", "Qua", "Qui", "Sex"],
    meeting: "Reunião",
    meetings: "Reuniões",
  },
  noite: {
    morning: "Bom dia. 3 reuniões marcadas.",
  },
  painel: {
    conversion: "conversão",
    recKicker: "Próximo passo recomendado",
    rec: "Testar um novo título no anúncio",
    reason: "O topo traz gente; o clique pode subir.",
    choose: "Escolher",
    chosen: "Na fila",
  },
};

function flatten(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(flatten);
  if (v && typeof v === "object") return Object.values(v).flatMap(flatten);
  return [];
}

export const ALL_SCREEN_TEXT: string[] = [...flatten(UI), ...STAGES.flatMap((s) => [s.label, ...s.channels]), ...METRICS.map((m) => m[0])];
