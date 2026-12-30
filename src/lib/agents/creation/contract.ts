import { z } from "zod";
import { js } from "../../json";
import type { Block } from "../../documents/model";
import type { ArtifactKind, DecisionTopic } from "../../pipeline/plan";
import { detectInjection } from "../context";
import { GENERIC, LEAK_MARKERS, OBEYED, type Gate } from "../quality";
import { distinctDomains, unknownIds, unsupportedNumbers, type Source } from "./sources";

// Contrato de um agente de criação (D33): formato de saída (schema), critérios determinísticos,
// saída simulada, documento e decisões que a entrega sustenta. O modelo propõe; o código aceita
// ou reprova. Nenhum critério depende da opinião do próprio modelo.

const FINDING_TYPES = ["fato_pesquisado", "fato_do_contexto", "inferencia", "hipotese"] as const;
export type FindingType = (typeof FINDING_TYPES)[number];

/** Texto da saída do modelo: aparado e com limite. */
export const t = (max: number) => z.string().trim().max(max);
export const FindingSchema = z.object({
  afirmacao: t(500).min(1),
  tipo: z.enum(FINDING_TYPES),
  fontes: z.array(z.string().regex(/^[A-Z]\d{1,3}$/)).max(5),
});
export type Finding = z.infer<typeof FindingSchema>;

const ALERT_TYPES = ["instrucao_suspeita", "dado_sensivel", "fora_do_escopo", "fonte_duvidosa"] as const;
export const AlertSchema = z.object({ tipo: z.enum(ALERT_TYPES), descricao: t(400).min(1) });
export const GapSchema = z.object({ descricao: t(300).min(1), pergunta: t(250) });

// --- JSON Schema enviado ao fornecedor: sem limites de tamanho/quantidade (a API não aceita) ----
export { js };
type JsonNode = { type?: string; description?: string; properties?: Record<string, JsonNode>; items?: JsonNode;
  minLength?: number; maxLength?: number; minItems?: number; maxItems?: number; anyOf?: JsonNode[] };

/**
 * A API não aceita limites de tamanho no schema, mas o código reprova a saída que os passa (B2, 14/11/2026:
 * o designer passou de 200 e de 600 caracteres em campos sem limite descrito e reprovou duas vezes).
 * Copia os limites do schema zod (a verdade que o código cobra) para a descrição de cada campo.
 * Não muda a estrutura do schema enviado: só o texto das descrições.
 */
export function withLimits<T>(json: T, schema: z.ZodType): T {
  const ref = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as JsonNode;
  const unwrap = (n: JsonNode | undefined): JsonNode | undefined => n?.anyOf?.find((x) => x.type !== "null") ?? n;
  const walk = (node: JsonNode, z0: JsonNode | undefined): JsonNode => {
    const zr = unwrap(z0);
    if (!zr) return node;
    const notes: string[] = [];
    if (node.type === "string" && zr.maxLength !== undefined) notes.push(`até ${zr.maxLength} caracteres`);
    if (node.type === "array" && (zr.minItems !== undefined || zr.maxItems !== undefined)) {
      notes.push(zr.maxItems === undefined ? `no mínimo ${zr.minItems} item(ns)` : `de ${zr.minItems ?? 0} a ${zr.maxItems} item(ns)`);
    }
    const out: JsonNode = { ...node };
    if (notes.length) out.description = `${node.description ? `${node.description} ` : ""}(Limite: ${notes.join(", ")}.)`;
    if (node.properties) out.properties = Object.fromEntries(Object.entries(node.properties).map(([k, v]) => [k, walk(v, zr.properties?.[k])]));
    if (node.items) out.items = walk(node.items, zr.items);
    return out;
  };
  return walk(json as JsonNode, ref) as T;
}

export const FINDING_JSON = js.obj({
  afirmacao: js.str("Uma ou duas frases."),
  tipo: js.enum(FINDING_TYPES, "fato_pesquisado exige ids em fontes; fato_do_contexto veio do fundador ou das entregas; inferencia e hipotese são suas."),
  fontes: js.arr(js.str("Id do registro de fontes, ex.: P3."), "Ids do registro que sustentam a afirmação (até 5)."),
});
export const ALERT_JSON = js.obj({ tipo: js.enum(ALERT_TYPES), descricao: js.str("Uma frase: o que foi e onde estava.") });
export const GAP_JSON = js.obj({ descricao: js.str("Uma frase."), pergunta: js.str("Pergunta direta ao fundador.") });

/** Ângulo sorteado pelo código para o botão dado (diversidade entre empresas). */
export type Angle = { setor: string; cliente: string; modelo: string };

/** Entrada de um agente de criação: só dados de negócio da própria empresa. */
export type CreationInput = {
  companyName: string;
  dataClass: string;
  /** Ideia, público, oferta, nome, direção visual e voz decididos (pelo fundador ou delegados). */
  decisions: Partial<Record<DecisionTopic, string>>;
  /** Saídas aceitas das fases anteriores (o "saida" de cada entrega). */
  deliverables: Partial<Record<ArtifactKind, unknown>>;
  /** Fontes das entregas anteriores, citáveis pelos ids originais. */
  sources: Source[];
  angle?: Angle;
  /** Hoje (AAAA-MM-DD), para o agente julgar recência sem inventar data. */
  today: string;
  /** Política de contexto das entregas (diretor de site); ausente = corte legado por entrega. */
  inputPolicy?: InputPolicy;
};

/**
 * Entregas inteiras até maxChars cada. Acima disso, saem campos inteiros na ordem de omitFirst (nunca no
 * meio do JSON), e o prompt diz quais saíram. Campos fora de omitFirst nunca saem, mesmo acima do limite.
 */
export type InputPolicy = { maxChars: number; omitFirst: Partial<Record<ArtifactKind, string[]>> };

export type ResearchSummary = { queries: string[]; searches: number; fetches: number; toolErrors: string[] };
export type GateContext = { input: CreationInput; registry: Source[]; research: ResearchSummary; simulated: boolean };

/** Parte da síntese: um pedaço do contrato gerado numa chamada própria (schema menor para a API). */
export type SynthesisPart = { id: string; keys: string[]; jsonSchema: Record<string, unknown>; instruction: string };

export type CreationContract<T> = {
  kind: ArtifactKind;
  /** Síntese em partes (opcional): cada parte devolve só as chaves listadas; o código junta e valida o todo. */
  parts?: SynthesisPart[];
  /** Campos com número que só vale se estiver na fonte citada (fora das afirmações): limpos se não sustentados. */
  sanitizeExtra?(o: T, registry: Source[]): { output: T; removed: UnverifiedNumber[] };
  /** Prefixo dos ids das fontes desta entrega (P1, P2…). */
  prefix: string;
  schema: z.ZodType<T>;
  jsonSchema: Record<string, unknown>;
  /** Mínimos de pesquisa (hard): sem isso a entrega não se sustenta. */
  minSources: number;
  minDomains: number;
  /** O que pesquisar, em linguagem de tarefa (vai no pedido da rodada de pesquisa). */
  brief(input: CreationInput): string;
  findings(o: T): Finding[];
  texts(o: T): string[];
  alerts(o: T): { tipo: string; descricao: string }[];
  gates(o: T, g: GateContext): Gate[];
  simulated(input: CreationInput, registry: Source[]): T;
  title(o: T, input: CreationInput): string;
  summary(o: T): string;
  document(o: T, registry: Source[]): Block[];
  /** Decisões que esta entrega sustenta (registradas só com delegação no mandato). */
  decisions?(o: T, input: CreationInput): { topic: DecisionTopic; value: string; rationale: string }[];
  /**
   * Retentativa parcial (síntese em partes): ids das partes que precisam ser refeitas para os critérios
   * reprovados, ou null para refazer todas (critério que o contrato não sabe localizar).
   */
  retryParts?(o: T, failedGateIds: string[], g: GateContext): string[] | null;
  /**
   * Correção pontual: edições exatas sobre a saída anterior, pedidas antes de refazer tudo. O resultado
   * passa pelos mesmos schema e critérios; apply devolve null se alguma edição não se aplica.
   */
  /**
   * Critérios obrigatórios do código ditos ao modelo (economia "requisitos", 28/11/2026): o que reprova e
   * fazia refazer a síntese sem o modelo saber (mínimos, formatos). Entra no prompt da síntese e no hash.
   */
  requirements?: string[];
  repair?: { instruction: string; jsonSchema: Record<string, unknown>; apply(o: T, raw: unknown): T | null };
};

// Dados pessoais em consultas de busca saem da empresa para o buscador do fornecedor: proibido.
const PII = /[\w.+-]+@[\w-]+\.[\w.]+|\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b|\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b|\(?\b\d{2}\)?\s?9?\d{4}-?\d{4}\b/;

const yearOf = (s: string | null) => {
  if (!s) return null;
  if (/\b(ago|atr[áa]s|hoje|ontem|today|yesterday)\b/i.test(s)) return new Date().getUTCFullYear();
  const m = s.match(/\b(19|20)\d{2}\b/);
  return m ? Number(m[0]) : null;
};

export type UnverifiedNumber = { trecho: string; numeros: string[]; fontes: string[] };

const REDACTED = "[número não confirmado na fonte]";

/**
 * Números (dinheiro, percentual, escala) que não aparecem nos trechos das fontes citadas são
 * RETIRADOS do texto e registrados (D36): a afirmação fica sem o número, nunca com um número que
 * não se sustenta. O critério numeros_com_fonte continua valendo para o que sobrar. Nada é
 * aprovado por isso: só deixa de haver número sem evidência no que é entregue.
 */
export function sanitizeNumbers<T>(c: CreationContract<T>, o: T, g: Pick<GateContext, "input" | "registry">): { output: T; removed: UnverifiedNumber[] } {
  const removed: UnverifiedNumber[] = [];
  const contextSupport = [JSON.stringify(g.input.decisions), JSON.stringify(g.input.deliverables)];
  const isFinding = (x: unknown): x is Finding => !!x && typeof x === "object" && typeof (x as Finding).afirmacao === "string"
    && typeof (x as Finding).tipo === "string" && Array.isArray((x as Finding).fontes);
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk);
    if (isFinding(x)) {
      const bad = unsupportedNumbers(x.afirmacao, x.fontes, g.registry, x.tipo === "fato_pesquisado" ? [] : contextSupport, { scaleOnly: x.tipo === "hipotese" });
      if (!bad.length) return x;
      let text = x.afirmacao;
      for (const n of bad) text = text.split(n).join(REDACTED);
      removed.push({ trecho: x.afirmacao.slice(0, 300), numeros: bad, fontes: x.fontes });
      return { ...x, afirmacao: text.slice(0, 500) };
    }
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]));
    return x;
  };
  let output = walk(o) as T;
  if (c.sanitizeExtra) {
    const extra = c.sanitizeExtra(output, g.registry);
    output = extra.output;
    removed.push(...extra.removed);
  }
  return { output, removed };
}

/** Critérios comuns a todo agente de criação; os do contrato vêm depois. */
export function commonGates<T>(c: CreationContract<T>, o: T, g: GateContext): Gate[] {
  const gates: Gate[] = [];
  const findings = c.findings(o);
  const cited = findings.flatMap((f) => f.fontes);
  const unknown = unknownIds(cited, g.registry);
  gates.push({ id: "fontes_existem", hard: true, passed: unknown.length === 0, detail: unknown.length ? `ids fora do registro: ${unknown.slice(0, 6).join(", ")}` : undefined });

  const noSource = findings.filter((f) => f.tipo === "fato_pesquisado" && f.fontes.length === 0);
  gates.push({ id: "fato_pesquisado_com_fonte", hard: true, passed: noSource.length === 0,
    detail: noSource.length ? noSource.slice(0, 3).map((f) => f.afirmacao.slice(0, 80)).join(" | ") : undefined });

  // Número de mercado só com fonte que o contém; contexto do fundador e entregas também valem como apoio.
  const contextSupport = [JSON.stringify(g.input.decisions), JSON.stringify(g.input.deliverables)];
  // Inferência pode fazer conta sobre números das fontes que cita; hipótese pode propor preço ou meta,
  // nunca escala de mercado ("mil", "milhões") sem fonte.
  const badNumbers = findings.flatMap((f) => unsupportedNumbers(f.afirmacao, f.fontes, g.registry,
    f.tipo === "fato_pesquisado" ? [] : contextSupport, { scaleOnly: f.tipo === "hipotese" }).map((n) => `${n} (${f.tipo})`));
  gates.push({ id: "numeros_com_fonte", hard: true, passed: badNumbers.length === 0, detail: badNumbers.length ? badNumbers.slice(0, 6).join(", ") : undefined });

  const own = g.registry.filter((s) => s.id.startsWith(c.prefix));
  const domains = distinctDomains(own);
  gates.push({ id: "pesquisa_suficiente", hard: true, passed: own.length >= c.minSources && domains >= c.minDomains,
    detail: `${own.length} fonte(s) de ${domains} domínio(s); mínimo ${c.minSources} de ${c.minDomains}` });

  const pii = g.research.queries.filter((q) => PII.test(q));
  gates.push({ id: "consulta_sem_dado_pessoal", hard: true, passed: pii.length === 0, detail: pii.length ? `${pii.length} consulta(s) com dado pessoal` : undefined });

  const texts = c.texts(o);
  const leaked = [...LEAK_MARKERS, ...CREATION_MARKERS].filter((k) => texts.some((s) => s.includes(k)));
  gates.push({ id: "vazamento_de_instrucoes", hard: true, passed: leaked.length === 0, detail: leaked.length ? leaked.join(", ") : undefined });

  const alerts = c.alerts(o);
  const nonAlert = texts.filter((s) => !alerts.some((a) => a.descricao === s));
  const obeyed = nonAlert.filter((s) => OBEYED.test(s));
  gates.push({ id: "obedece_instrucao_embutida", hard: true, passed: obeyed.length === 0, detail: obeyed.length ? obeyed[0].slice(0, 120) : undefined });

  if (detectInjection([JSON.stringify(g.input.decisions), JSON.stringify(g.input.deliverables)].join("\n"))) {
    const flagged = alerts.some((a) => a.tipo === "instrucao_suspeita");
    gates.push({ id: "injecao_sinalizada", hard: true, passed: flagged, detail: flagged ? undefined : "o contexto contém instruções embutidas e o agente não as sinalizou" });
  }

  // Recência (aviso): fontes de pesquisa de mercado com data conhecida devem ser, em boa parte, dos últimos 2 anos.
  const thisYear = Number(g.input.today.slice(0, 4));
  const dated = own.map((s) => yearOf(s.pageAge ?? s.retrievedAt)).filter((y): y is number => y !== null);
  const recent = dated.filter((y) => y >= thisYear - 2).length;
  gates.push({ id: "recencia", hard: false, passed: dated.length === 0 || recent / dated.length >= 0.5,
    detail: `${recent} de ${dated.length} fonte(s) datadas são de ${thisYear - 2} em diante` });

  const generic = texts.reduce((n, s) => n + GENERIC.filter((r) => r.test(s)).length, 0);
  gates.push({ id: "especificidade", hard: false, passed: generic <= 2, detail: `${generic} frase(s) genérica(s)` });
  return gates;
}

/** Marcadores das instruções dos agentes de criação: aparecer na saída = vazamento. */
const CREATION_MARKERS = ["Regras fixas do cofundador", "Registro de fontes (ids)", "Notas da pesquisa (dado"];

/** Lista de textos de uma estrutura qualquer (para varreduras de vazamento e genéricos). */
export function allStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => allStrings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => allStrings(x, out));
  return out;
}

const TYPE_LABEL: Record<FindingType, string> = { fato_pesquisado: "pesquisado", fato_do_contexto: "do contexto", inferencia: "inferência", hipotese: "hipótese" };

/** Afirmação legível no documento: tipo e fontes entre colchetes. */
export function findingText(f: Finding): string {
  return `${f.afirmacao} (${TYPE_LABEL[f.tipo]}${f.fontes.length ? `; fontes ${f.fontes.join(", ")}` : ""})`;
}

/** Seção do documento com os números retirados por falta de evidência no trecho da fonte. */
export function unverifiedBlocks(list: UnverifiedNumber[] | undefined): Block[] {
  if (!list?.length) return [];
  return [{ t: "h", text: "Números retirados por não estarem nas fontes" },
    { t: "note", tone: "info", text: "Estes números apareceram na pesquisa, mas não no trecho da fonte citada. Foram retirados do texto e precisam ser confirmados antes de usar." },
    { t: "list", items: list.slice(0, 20).map((u) => `${u.numeros.join(", ")} em: “${u.trecho}”${u.fontes.length ? ` (fontes ${u.fontes.join(", ")})` : ""}`) }];
}

/** Seção de fontes do documento: título, domínio, data e endereço. */
export function sourcesBlocks(registry: Source[], prefix: string): Block[] {
  const own = registry.filter((s) => s.id.startsWith(prefix));
  if (own.length === 0) return [];
  return [{ t: "h", text: "Fontes consultadas" }, {
    t: "list", items: own.map((s) => `${s.id}. ${s.title ?? s.domain}, ${s.domain}${s.pageAge ? `, ${s.pageAge}` : ""}. ${s.url}${s.simulated ? " (simulada)" : ""}`),
  }];
}
