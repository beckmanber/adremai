import { z } from "zod";
import { js } from "../json";
import { ALLOWED_CTAS, LEGACY_PILLARS, PILLARS } from "./brand";
import { PUBLIC_EVIDENCE as EVIDENCE } from "./evidence";

// Contrato do roteiro de um Reel (D42). O modelo preenche; o código valida (zod), aplica os critérios
// editoriais (checks.ts) e só então o Remotion recebe os dados. Os limites de tamanho existem para
// caber na tela 1080×1920 com a tipografia da marca; a API de saída estruturada não aceita limites,
// então cada um também aparece na descrição enviada ao modelo (mesmo número, testado).

export const LIMITS = {
  topic: 90,
  objective: 160,
  argument: 220,
  hookLine: 24,
  kicker: 26,
  line: 24,
  support: 100,
  listTitle: 40,
  itemLabel: 30,
  itemDetail: 64,
  contrastLabel: 16,
  contrastText: 72,
  message: 90,
  docLabel: 24,
  docTitle: 22,
  docKey: 14,
  docValue: 32,
  step: 24,
  quote: 120,
  attribution: 40,
  closing: 56,
  option: 28,
  hypothesis: 64,
  resultLabel: 18,
  resultText: 44,
  emphasis: 24,
  narration: 260,
  captionOpening: 140,
  captionBody: 900,
  coverKicker: 22,
  coverLine: 20,
  /** Afirmação de auditoria (não aparece na tela nem na legenda): cabe o dado com o recorte da pesquisa. */
  claim: 320,
  example: 80,
  keyword: 30,
} as const;

const t = (max: number) => z.string().trim().min(1).max(max);
const lines = (max: number, min: number, n: number) => z.array(t(max)).min(min).max(n);
const evidenceIds = z.array(z.enum(EVIDENCE.map((e) => e.id) as [string, ...string[]])).max(3).default([]);
const sourceIds = z.array(z.string().regex(/^F\d{1,2}$/)).max(3).default([]);
/** Fala do trecho (narração), quando houver voz. Sempre opcional: sem voz, o texto de tela conduz. */
const narration = z.string().trim().max(LIMITS.narration).default("");

/** Visual fixo da cena (índice em LOOKS do tipo), só em roteiro escrito à mão; sem ele, vale o rodízio diário. */
const fixedLook = z.number().int().min(0).max(2).optional();
const base = { narracao: narration, evidencias: evidenceIds, fontes: sourceIds, visual: fixedLook };

export const SceneSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("gancho"), linhas: lines(LIMITS.hookLine, 1, 3), rotulo: t(LIMITS.kicker).optional(), enfase: t(LIMITS.emphasis).optional(), ...base }),
  z.object({ tipo: z.literal("afirmacao"), rotulo: t(LIMITS.kicker), linhas: lines(LIMITS.line, 1, 4), apoio: t(LIMITS.support).optional(), enfase: t(LIMITS.emphasis).optional(), ...base }),
  z.object({
    tipo: z.literal("lista"), titulo: t(LIMITS.listTitle),
    itens: z.array(z.object({ rotulo: t(LIMITS.itemLabel), detalhe: t(LIMITS.itemDetail).optional() })).min(2).max(5), ...base,
  }),
  z.object({
    tipo: z.literal("contraste"), titulo: t(LIMITS.listTitle),
    antes: z.object({ rotulo: t(LIMITS.contrastLabel), texto: t(LIMITS.contrastText) }),
    depois: z.object({ rotulo: t(LIMITS.contrastLabel), texto: t(LIMITS.contrastText) }), ...base,
  }),
  z.object({
    tipo: z.literal("conversa"),
    mensagens: z.array(z.object({ de: z.enum(["fundador", "adremai"]), texto: t(LIMITS.message) })).min(2).max(4), ...base,
  }),
  z.object({
    tipo: z.literal("documento"), rotulo: t(LIMITS.docLabel), titulo: t(LIMITS.docTitle),
    linhas: z.array(z.object({ chave: t(LIMITS.docKey), valor: t(LIMITS.docValue) })).min(2).max(5), ...base,
  }),
  z.object({ tipo: z.literal("passos"), titulo: t(LIMITS.listTitle), passos: lines(LIMITS.step, 3, 5), ...base }),
  z.object({ tipo: z.literal("destaque"), citacao: t(LIMITS.quote), autoria: t(LIMITS.attribution).optional(), ...base }),
  z.object({ tipo: z.literal("fechamento"), linha: t(LIMITS.closing), enfase: t(LIMITS.emphasis).optional(), ...base }),
  // Várias opções disputam espaço, se organizam e UMA vence (as outras recuam).
  z.object({
    tipo: z.literal("escolha"), titulo: t(LIMITS.listTitle), opcoes: lines(LIMITS.option, 3, 6),
    escolhida: z.number().int().min(0).max(5), motivo: t(LIMITS.support).optional(), ...base,
  }).refine((x) => x.escolhida < x.opcoes.length, { message: "escolhida fora das opções", path: ["escolhida"] }),
  // Uma hipótese vira teste: etapas e resultado esperado.
  z.object({
    tipo: z.literal("experimento"), hipotese: t(LIMITS.hypothesis), passos: lines(LIMITS.step, 3, 4),
    resultado: z.object({ rotulo: t(LIMITS.resultLabel), texto: t(LIMITS.resultText) }), ...base,
  }),
]);
export type Scene = z.infer<typeof SceneSchema>;
const SCENE_KINDS = ["gancho", "afirmacao", "lista", "contraste", "conversa", "documento", "passos", "destaque", "fechamento", "escolha", "experimento"] as const;

const HASHTAG = /^#[\p{L}\p{N}_]{2,30}$/u;

export const ReelScriptSchema = z.object({
  // Roteiros anteriores a 09/11/2026 (4 pilares) continuam válidos: o id antigo vira o pilar novo equivalente.
  pilar: z.preprocess((v) => (typeof v === "string" ? LEGACY_PILLARS[v] ?? v : v), z.enum(PILLARS.map((p) => p.id) as [string, ...string[]])),
  pauta: t(LIMITS.topic),
  objetivo: t(LIMITS.objective),
  argumento: t(LIMITS.argument),
  cenas: z.array(SceneSchema).min(4).max(9),
  legenda: z.object({
    abertura: t(LIMITS.captionOpening),
    corpo: z.string().trim().min(1).max(LIMITS.captionBody),
    // Plano de 05 a 18/12/2026 (docs/growth/instagram/plano-2026-12-05-a-18.md): além da lista, roteiro feito à mão
    // pode fechar com uma pergunta específica (com ou sem "@adremai" no fim) ou sem chamada. O plano B segue na lista.
    chamada: z.union([z.enum(ALLOWED_CTAS), z.literal(""), z.string().trim().min(10).max(LIMITS.captionOpening).regex(/\?(\s+@adremai)?$/)]),
    hashtags: z.array(z.string().regex(HASHTAG)).max(5),
  }),
  capa: z.object({ rotulo: t(LIMITS.coverKicker), linhas: lines(LIMITS.coverLine, 1, 3) }),
  /** Afirmações factuais do roteiro e da legenda, cada uma com evidência interna ou fonte da pesquisa. */
  afirmacoes: z.array(z.object({ texto: t(LIMITS.claim), evidencia: z.string().optional(), fonte: z.string().regex(/^F\d{1,2}$/).optional() })).max(8),
  /** Impressão digital para não repetir assunto, exemplos e argumentos nos próximos roteiros. */
  marcas: z.object({ exemplos: z.array(t(LIMITS.example)).max(3), palavras_chave: z.array(t(LIMITS.keyword)).min(2).max(6) }),
  variacao: z.object({ layout: z.enum(["esquerda", "centro"]), ritmo: z.enum(["calmo", "dinamico"]) }),
  /** Paleta especial escolhida à mão (fora do gerador): "vice" = pôr do sol roxo/rosa (Reel de GTA VI, 20/11/2026). */
  paleta: z.enum(["vice"]).optional(),
});
export type ReelScript = z.infer<typeof ReelScriptSchema>;

/** Gancho = linhas da primeira cena (sempre "gancho"). */
export const hookOf = (s: ReelScript) => {
  const first = s.cenas[0];
  return first.tipo === "gancho" ? first.linhas.join(" ") : "";
};

// --- JSON Schema enviado ao modelo (limites na descrição; a validação real é o zod acima) -------
const L = (n: number, what = "caracteres") => `Máximo ${n} ${what}.`;
const strLines = (max: number, what: string) => js.arr(js.str(L(max)), `${what} Cada linha com até ${max} caracteres (quebra visual da tela).`);
const pair = (a: string, b: string, da: string, db: string) => js.obj({ [a]: js.str(da), [b]: js.str(db) });

/**
 * Cena PLANA: um único objeto com todos os campos de todos os tipos (os que não valem para o tipo vêm "",
 * [] ou 0). Uma união (anyOf) de 11 tipos estoura o limite de gramática da saída estruturada da Anthropic
 * ("compiled grammar is too large", 04/11/2026). `sceneFromFlat` escolhe os campos do tipo antes do zod.
 */
const SCENE_JSON = js.obj({
  tipo: js.enum([...SCENE_KINDS], "Tipo da cena; define quais campos abaixo valem. Campos de outros tipos: \"\", [] ou 0."),
  rotulo: js.str(`gancho (opcional), afirmacao e documento: rótulo pequeno. ${L(LIMITS.kicker)}`),
  linhas: js.arr(js.str(L(LIMITS.line)), `gancho: 1 a 3 linhas (até ${LIMITS.hookLine} caracteres cada), serif grande. afirmacao: 1 a 4 linhas (até ${LIMITS.line}).`),
  enfase: js.str(`gancho e afirmacao: trecho de uma das linhas que ganha destaque; fechamento: frase da linha que ganha destaque ("" se nenhum). ${L(LIMITS.emphasis)}`),
  apoio: js.str(`afirmacao: frase de apoio em sans ("" se não houver). ${L(LIMITS.support)}`),
  titulo: js.str(`lista, contraste, passos, escolha: ${L(LIMITS.listTitle)} documento: ${L(LIMITS.docTitle)}`),
  // Contraste e experimento também usam `itens` (cada campo novo de objeto estoura a gramática da Anthropic).
  itens: js.arr(pair("rotulo", "detalhe", "Rótulo curto.", "Texto do item."),
    `lista: 2 a 5 itens (rótulo até ${LIMITS.itemLabel}; detalhe até ${LIMITS.itemDetail}, "" se não houver). `
    + `contraste: exatamente 2 itens, [antes, depois] (rótulo até ${LIMITS.contrastLabel}; detalhe até ${LIMITS.contrastText}). `
    + `experimento: exatamente 1 item, o resultado (rótulo como "Resultado" ou "Sinal", até ${LIMITS.resultLabel}; detalhe: o que o teste mostra ou decide, sem número inventado, até ${LIMITS.resultText}).`),
  mensagens: js.arr(js.obj({ de: js.enum(["fundador", "adremai"]), texto: js.str(L(LIMITS.message)) }), "conversa: 2 a 4 mensagens, alternando."),
  pares: js.arr(pair("chave", "valor", L(LIMITS.docKey), L(LIMITS.docValue)), "documento: 2 a 5 linhas chave/valor."),
  passos: strLines(LIMITS.step, "passos: 3 a 5 passos em ordem. experimento: 3 a 4 etapas do teste."),
  citacao: js.str(`destaque: ${L(LIMITS.quote)}`),
  autoria: js.str(`destaque: "" se não houver. ${L(LIMITS.attribution)}`),
  linha: js.str(`fechamento: frase final antes da assinatura "adremai.". ${L(LIMITS.closing)}`),
  opcoes: strLines(LIMITS.option, "escolha: 3 a 6 opções que disputam espaço na tela (ideias, prioridades, caminhos)."),
  escolhida: { type: "integer", description: "escolha: índice (a partir de 0) da opção que vence; as outras recuam. Outros tipos: 0." },
  motivo: js.str(`escolha: por que essa venceu ("" se não houver). ${L(LIMITS.support)}`),
  hipotese: js.str(`experimento: a hipótese ou decisão que vira teste. ${L(LIMITS.hypothesis)}`),
  narracao: js.str(`Fala deste trecho, se houver voz; senão "". ${L(LIMITS.narration)}`),
  evidencias: js.arr(js.enum(EVIDENCE.map((e) => e.id)), "Ids do registro de evidências do Adremai que sustentam o que a cena afirma sobre o Adremai (até 3)."),
  fontes: js.arr(js.str("Id do registro de fontes da pesquisa, ex.: F2."), "Fontes externas que sustentam a cena (até 3)."),
});

/** Campos de cada tipo na cena plana (documento: `pares` vira `linhas`). */
const SCENE_FIELDS: Record<string, string[]> = {
  gancho: ["linhas", "rotulo", "enfase"],
  afirmacao: ["rotulo", "linhas", "apoio", "enfase"],
  lista: ["titulo", "itens"],
  contraste: ["titulo", "itens"],
  conversa: ["mensagens"],
  documento: ["rotulo", "titulo", "pares"],
  passos: ["titulo", "passos"],
  destaque: ["citacao", "autoria"],
  fechamento: ["linha", "enfase"],
  escolha: ["titulo", "opcoes", "escolhida", "motivo"],
  experimento: ["hipotese", "passos", "itens"],
};

/** Cena plana do modelo → cena do tipo (só os campos dele). Cena já no formato final passa igual. */
function sceneFromFlat(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const r = raw as Record<string, unknown>;
  const fields = SCENE_FIELDS[String(r.tipo)];
  if (!fields || !("pares" in r || "opcoes" in r || "citacao" in r)) return raw;
  const out: Record<string, unknown> = { tipo: r.tipo };
  for (const f of fields) if (f in r) out[f === "pares" ? "linhas" : f] = r[f];
  // `itens` como par rótulo/texto: contraste = [antes, depois]; experimento = [resultado].
  const items = Array.isArray(r.itens) ? (r.itens as { rotulo?: unknown; detalhe?: unknown }[]) : [];
  const duo = (i?: { rotulo?: unknown; detalhe?: unknown }) => ({ rotulo: i?.rotulo ?? "", texto: i?.detalhe ?? "" });
  if (r.tipo === "contraste") { delete out.itens; out.antes = duo(items[0]); out.depois = duo(items[1]); }
  if (r.tipo === "experimento") { delete out.itens; out.resultado = duo(items[0]); }
  for (const f of ["narracao", "evidencias", "fontes"]) if (f in r) out[f] = r[f];
  return out;
}

export const REEL_SCRIPT_JSON = js.obj({
  pilar: js.enum(PILLARS.map((p) => p.id), "Pilar editorial pedido no briefing."),
  pauta: js.str(`Assunto do reel em uma frase. ${L(LIMITS.topic)}`),
  objetivo: js.str(`O que o espectador leva. ${L(LIMITS.objective)}`),
  argumento: js.str(`Argumento central (a tese). ${L(LIMITS.argument)}`),
  cenas: js.arr(SCENE_JSON, "4 a 9 cenas. A primeira é sempre gancho; a última é sempre fechamento. Varie os tipos; escolha + experimento em sequência mostram uma decisão virando ação."),
  legenda: js.obj({
    abertura: js.str(`Primeira linha da legenda (aparece antes do "mais"). ${L(LIMITS.captionOpening)}`),
    corpo: js.str(`Desenvolvimento em parágrafos curtos, sem link. ${L(LIMITS.captionBody)}`),
    chamada: js.enum([...ALLOWED_CTAS], "Uma chamada da lista, coerente com o reel."),
    hashtags: js.arr(js.str("Formato #palavra, sem espaços."), "De 0 a 5 hashtags específicas."),
  }),
  capa: js.obj({ rotulo: js.str(L(LIMITS.coverKicker)), linhas: strLines(LIMITS.coverLine, "Título da capa, 1 a 3 linhas.") }),
  afirmacoes: js.arr(js.obj({
    texto: js.str(`Afirmação factual feita no roteiro ou na legenda. ${L(LIMITS.claim)}`),
    evidencia: js.str("Id do registro de evidências (fato sobre o Adremai) ou \"\"."),
    fonte: js.str("Id da fonte da pesquisa (ex.: F1) ou \"\"."),
  }), "Toda afirmação de fato, número, resultado ou função (até 8). Opinião e conselho não entram."),
  marcas: js.obj({
    exemplos: js.arr(js.str(L(LIMITS.example)), "Exemplos concretos usados (até 3)."),
    palavras_chave: js.arr(js.str(L(LIMITS.keyword)), "2 a 6 palavras-chave do argumento."),
  }),
  variacao: js.obj({ layout: js.enum(["esquerda", "centro"]), ritmo: js.enum(["calmo", "dinamico"]) }),
});

/**
 * O modelo preenche campos opcionais com "" (o JSON Schema exige todas as chaves). Antes do zod,
 * strings vazias de campos opcionais viram ausentes.
 */
export function normalizeModelOutput(raw: unknown): unknown {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        if (x === "" && k !== "narracao" && k !== "corpo") continue;
        out[k] = strip(x);
      }
      return out;
    }
    return v;
  };
  const flat = raw && typeof raw === "object" && Array.isArray((raw as { cenas?: unknown }).cenas)
    ? { ...(raw as object), cenas: (raw as { cenas: unknown[] }).cenas.map(sceneFromFlat) } : raw;
  return strip(flat);
}
