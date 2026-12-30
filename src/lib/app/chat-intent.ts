import type { DecisionTopic } from "../pipeline/plan";

// Pedido de mudança pela conversa (D38): "não concordo, muda o nome para X" vira decisão do
// fundador, e o fluxo refaz só as entregas afetadas. Reconhecimento por padrões explícitos, sem
// modelo e sem custo: sem tópico E valor claros, nada muda (o cofundador diz o que entendeu).

export type ChangeIntent = { topic: DecisionTopic; value: string };

const TOPICS: [DecisionTopic, string][] = [
  ["direcao_visual", "(?:dire[çc][ãa]o visual|identidade visual|visual|cores?|paleta)"],
  ["publico", "(?:p[úu]blico(?:[- ]alvo)?|cliente ideal|clientes?)"],
  ["oferta", "(?:oferta|pre[çc]o)"],
  ["ideia", "(?:ideia|neg[óo]cio)"],
  ["voz", "(?:voz|tom(?: de voz)?|jeito de falar)"],
  ["nome", "(?:nome(?: da empresa| do neg[óo]cio| da marca)?)"],
];

const VERB = "(?:mud[ae]r?|troc[ae]r?|alter[ae]r?|coloc[ae]r?|p[õo]e|bota|defin[ae]r?)";
const LINK = "(?:para|pra|por|como|em)";

// Jeitos comuns de renomear sem dizer "nome": "renomeia para X", "a empresa vai se chamar X".
const SUBJECT = "(?:a empresa|o neg[óo]cio|a marca|a startup|o produto)";
const NAME_PATTERNS = [
  new RegExp(`renome(?:ia|ie|ar)(?:\\s+${SUBJECT})?\\s+(?:para|pra|como)\\s+(.+)$`, "i"),
  new RegExp(`${SUBJECT}\\s+(?:vai|deve|deveria|precisa|tem que|pode)\\s+se\\s+chamar\\s+(.+)$`, "i"),
  new RegExp(`(?:quero|prefiro|gostaria)\\s+que\\s+${SUBJECT}\\s+se\\s+(?:chame|chamasse)\\s+(.+)$`, "i"),
  new RegExp(`(?:quero|prefiro|gostaria de)?\\s*chamar\\s+${SUBJECT}\\s+de\\s+(.+)$`, "i"),
];

const clean = (v: string) => v.trim().replace(/^["“”'‘’«»]+|["“”'‘’«»]+$/g, "").replace(/[.!?;]+$/, "").trim().replace(/^["“”'‘’«»]+|["“”'‘’«»]+$/g, "").trim();

/**
 * Reconhece "muda o nome para X", "o público deve ser X", "quero que a voz seja X", "nome: X" e, para o
 * nome, "renomeia para X" e "a empresa vai se chamar X".
 */
export function parseChangeIntent(text: string): ChangeIntent | null {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length < 4 || t.length > 2000) return null;
  for (const [topic, noun] of TOPICS) {
    const patterns = [
      // "muda/troca o nome (da empresa) para X"
      new RegExp(`${VERB}\\s+(?:o|a|os|as)?\\s*${noun}\\s+${LINK}\\s+(.+)$`, "i"),
      // "o nome deve/deveria/precisa ser X" (queixa como "o preço é alto" não muda nada)
      new RegExp(`${noun}\\s+(?:deve|deveria|vai|precisa|tem que|pode)\\s+ser\\s+(.+)$`, "i"),
      // "quero/prefiro que o público seja X"
      new RegExp(`(?:quero|prefiro|gostaria)\\s+que\\s+(?:o|a)\\s+${noun}\\s+(?:seja|fosse)\\s+(.+)$`, "i"),
      // "nome: X"
      new RegExp(`^${noun}\\s*[:=]\\s*(.+)$`, "i"),
      ...(topic === "nome" ? NAME_PATTERNS : []),
    ];
    for (const re of patterns) {
      const m = t.match(re);
      const value = m?.[1] ? clean(m[1]) : "";
      if (value.length >= 2 && value.length <= (topic === "nome" ? 120 : 2000) && !/^(?:outr[oa](?: coisa)?|diferente|melhor|isso)$/i.test(value)) return { topic, value };
    }
  }
  return null;
}
