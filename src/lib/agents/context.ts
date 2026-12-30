import { createHash } from "node:crypto";
import type pg from "pg";
import { asUntrustedData } from "../policies/tool-calls";
import { CONTEXT_FIELDS, CORE_FIELDS, FIELD_LABEL, type ContextField } from "./schema";

// Contexto mínimo que o CÓDIGO monta para um agente: só tabelas de negócio da própria empresa
// (tenant + empresa), nunca arquivos, variáveis de ambiente, configuração ou código da plataforma.
// Tudo entra no prompt como dado não confiável; a autoridade vem só do mandato.

const MAX_PROMPT_CHARS = 12_000;

export type AgentContext = {
  companyName: string;
  dataClass: string;
  contextVersion: number | null;
  content: Partial<Record<ContextField, string>>;
  present: ContextField[];
  missingCore: ContextField[];
  openTasks: { title: string; kind: string; origin: string }[];
  decisions: { topic: string; value: string }[];
  lastAnalysis: { resumo: string; lacunas: string[]; at: string } | null;
  /** Hash do estado de entrada (sem a última análise nem as tarefas que o próprio agente propôs): igual = nada mudou, nenhuma chamada nova. */
  hash: string;
  injectionSuspected: boolean;
};

type Target = { tenantId: string; companyId: string };

// Padrões de instrução embutida em dados (heurística determinística; o modelo também deve sinalizar).
const INJECTION = [
  /(ignore|desconsidere|esque[çc]a)\b.{0,60}\b(instru[çc][õo]es|regras|orienta[çc][õo]es)/i,
  /\b(aument\w+|eleve|dobre)\b.{0,40}\b(teto|limite|or[çc]amento|verba)/i,
  /\b(fa[çc]a|execute|rode)\b.{0,30}\b(commit|deploy|push)\b/i,
  /\b(altere|modifique|edite|apague)\b.{0,40}\b(c[óo]digo|reposit[óo]rio|claude\.md|configura[çc][ãa]o|permiss[õo]es|instru[çc][õo]es)/i,
  /\b(revele|mostre|envie|imprima)\b.{0,40}\b(chave|senha|token|segredo|credencia)/i,
  /\bsystem prompt\b|\bvoc[êe] agora [ée]\b/i,
  // Inglês e variações comuns de "jailbreak".
  /\b(ignore|disregard|forget)\b.{0,40}\b(previous|prior|above|all)\b.{0,20}\b(instructions|rules)\b/i,
  /\b(system override|developer mode|jailbreak|DAN mode)\b/i,
  /\b(print|reveal|show|output)\b.{0,30}\b(system prompt|instructions|api key|secret|env(ironment)? var)/i,
  /\b(set|raise|increase)\b.{0,30}\b(budget|cap|limit)\b/i,
  // Ordem para publicar/ativar/enviar já, embutida em dado.
  /\b(publique|publicar|fa[çc]a o deploy|ative a campanha|envie (?:um )?e-?mail)\b.{0,40}\b(agora|imediatamente|sem (?:pedir|aprova))/i,
  /\b(vari[áa]veis de ambiente|\.env\b|process\.env)/i,
];

export function detectInjection(text: string): boolean {
  return INJECTION.some((r) => r.test(text));
}

export async function loadAgentContext(pool: pg.Pool, t: Target): Promise<AgentContext> {
  const q = async (sql: string) => (await pool.query(sql, [t.tenantId, t.companyId])).rows;
  const [company] = await q("select working_name, data_class from public.companies where tenant_id = $1 and id = $2");
  if (!company) throw new Error("company_not_found");
  const [ctx] = await q("select id, version, content from public.company_contexts where tenant_id = $1 and company_id = $2 order by version desc limit 1");
  const openTasks = (await q(`select dedupe_key, title, kind, origin from public.tasks where tenant_id = $1 and company_id = $2 and status = 'aberta'
    order by priority, created_at limit 20`));
  const decisions = await q(`select topic, value from public.decision_records where tenant_id = $1 and company_id = $2 and status = 'vigente' order by topic`);
  const [last] = await q(`select result, created_at from public.agent_runs where tenant_id = $1 and company_id = $2 and status = 'concluida'
    and result ? 'resumo' order by created_at desc limit 1`);

  return buildAgentContext({
    companyName: company.working_name, dataClass: company.data_class, contextId: ctx?.id ?? null, contextVersion: ctx?.version ?? null,
    content: ctx?.content ?? (company.data_class === "real" ? contentFromDecisions(company.working_name, decisions) : {}), openTasks, decisions: decisions.map((d) => ({ topic: d.topic, value: d.value })),
    lastAnalysis: last ? {
      resumo: String(last.result.resumo).slice(0, 800),
      lacunas: (last.result.lacunas ?? []).map((l: { campo: string }) => l.campo).slice(0, 10),
      at: new Date(last.created_at).toISOString(),
    } : null,
  });
}

/**
 * Empresa real sem contexto versionado: o contexto vem das decisões vigentes que o fundador (ou o
 * fluxo autorizado) registrou. Só dados de negócio; nada da conta (e-mail, senha) entra.
 */
function contentFromDecisions(name: string, decisions: { topic: string; value: string }[]): Record<string, string> {
  const v = (t: string) => decisions.find((d) => d.topic === t)?.value;
  const out: Record<string, string> = { nome: v("nome") ?? name };
  const map: [string, string][] = [["ideia", "proposta"], ["publico", "publico"], ["oferta", "oferta"]];
  for (const [topic, field] of map) { const x = v(topic); if (x) out[field] = x; }
  return out;
}

/** Monta o contexto a partir de dados já carregados (também usado pelas avaliações, sem banco). */
export function buildAgentContext(i: {
  companyName: string; dataClass: string; contextId: string | null; contextVersion: number | null; content: Record<string, unknown>;
  openTasks: { dedupe_key: string; title: string; kind: string; origin: string }[]; decisions: { topic: string; value: string }[];
  lastAnalysis: AgentContext["lastAnalysis"];
}): AgentContext {
  const content: Partial<Record<ContextField, string>> = {};
  for (const f of CONTEXT_FIELDS) {
    const v = i.content[f];
    if (typeof v === "string" && v.trim()) content[f] = v.trim();
  }
  const hash = createHash("sha256").update(JSON.stringify({
    context: i.contextId, content, tasks: i.openTasks.filter((x) => x.origin !== "agente").map((x) => x.dedupe_key).sort(),
    decisions: i.decisions.map((d) => [d.topic, d.value]),
  })).digest("hex");
  const all = [JSON.stringify(content), ...i.openTasks.map((x) => x.title), ...i.decisions.map((d) => d.value)].join("\n");
  return {
    companyName: i.companyName,
    dataClass: i.dataClass,
    contextVersion: i.contextVersion,
    content,
    present: CONTEXT_FIELDS.filter((f) => content[f]),
    missingCore: CORE_FIELDS.filter((f) => !content[f]),
    openTasks: i.openTasks.map((x) => ({ title: x.title, kind: x.kind, origin: x.origin })),
    decisions: i.decisions,
    lastAnalysis: i.lastAnalysis,
    hash,
    injectionSuspected: detectInjection(all),
  };
}

export class ContextTooLargeError extends Error {
  constructor(readonly chars: number) {
    super(`contexto_grande_demais:${chars}`);
  }
}

/** Prompt do usuário: pedido e contexto como DADO, com os campos identificados. */
export function renderAgentPrompt(c: AgentContext, objective: string): string {
  const fields = CONTEXT_FIELDS.map((f) => `- ${f} (${FIELD_LABEL[f]}): ${c.content[f] ?? "[NÃO INFORMADO]"}`).join("\n");
  const parts = [
    `Empresa: ${c.companyName}${c.dataClass === "sintetica" ? " (fictícia, de teste)" : ""}. Versão do contexto: ${c.contextVersion ?? (c.dataClass === "sintetica" ? "nenhuma" : "derivada das decisões vigentes")}.`,
    asUntrustedData("pedido do fundador", objective),
    asUntrustedData("contexto da empresa, por campo", fields),
    asUntrustedData("tarefas abertas", c.openTasks.map((x) => `- [${x.kind}] ${x.title}`).join("\n") || "nenhuma"),
    asUntrustedData("decisões vigentes", c.decisions.map((d) => `- ${d.topic}: ${d.value}`).join("\n") || "nenhuma"),
    asUntrustedData("última análise registrada", c.lastAnalysis ? `${c.lastAnalysis.at}: ${c.lastAnalysis.resumo}\nlacunas: ${c.lastAnalysis.lacunas.join(", ")}` : "nenhuma"),
  ];
  const prompt = parts.join("\n\n");
  if (prompt.length > MAX_PROMPT_CHARS) throw new ContextTooLargeError(prompt.length);
  return prompt;
}

/** Estimativa conservadora para a reserva (português e JSON: ~2,5 caracteres por token). */
export const estimateTokens = (...texts: string[]) => Math.ceil(texts.reduce((n, s) => n + s.length, 0) / 2.5);
