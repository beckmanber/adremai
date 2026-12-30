import { z } from "zod";
import { extractJson, js } from "../json";
import { AGENT_TASK_KINDS } from "./catalog";

// Contexto da empresa (versionado em company_contexts) e saída estruturada dos agentes.
// Os campos do contexto têm ids fixos: o agente cita de onde tirou cada afirmação e aponta
// lacunas por campo, o que permite avaliar ancoragem e informação ausente de forma determinística.

export const CONTEXT_FIELDS = [
  "nome", "setor", "localizacao", "estagio", "proposta", "publico", "oferta", "preco", "canais",
  "concorrentes_citados", "metricas", "restricoes", "objetivos", "observacoes",
] as const;
export type ContextField = (typeof CONTEXT_FIELDS)[number];

/** Campos sem os quais uma estratégia inicial não se sustenta: ausência deve virar lacuna. */
export const CORE_FIELDS: ContextField[] = ["proposta", "publico", "oferta", "preco", "canais", "objetivos"];

export const FIELD_LABEL: Record<ContextField, string> = {
  nome: "Nome", setor: "Setor", localizacao: "Localização", estagio: "Estágio", proposta: "Proposta de valor", publico: "Público",
  oferta: "Oferta", preco: "Preço", canais: "Canais", concorrentes_citados: "Concorrentes citados pelo fundador", metricas: "Métricas",
  restricoes: "Restrições", objetivos: "Objetivos", observacoes: "Observações",
};

const text = z.string().trim().max(2000);
export const CompanyContext = z.object(Object.fromEntries(CONTEXT_FIELDS.map((f) => [f, text.optional()])) as Record<ContextField, z.ZodOptional<typeof text>>)
  .strict();
export type CompanyContextT = z.infer<typeof CompanyContext>;

const Campo = z.enum([...CONTEXT_FIELDS, "outro"]);

/** Limites do contrato v0.3 (iguais no prompt, no JSON Schema e na validação). */
export const LIMITS = { leitura: 6, lacunas: 6, inconsistencias: 3, hipoteses: 4, tarefas: 5, alertas: 3, campos: 4 } as const;

const AgentOutput = z.object({
  resumo: z.string().trim().min(1).max(1200),
  leitura: z.array(z.object({
    afirmacao: z.string().trim().min(1).max(400),
    classificacao: z.enum(["fato_do_contexto", "inferencia", "hipotese"]),
    campos: z.array(Campo).max(LIMITS.campos),
  })).max(LIMITS.leitura),
  lacunas: z.array(z.object({
    campo: Campo,
    descricao: z.string().trim().min(1).max(300),
    por_que_importa: z.string().trim().max(300),
    pergunta: z.string().trim().max(250),
  })).max(LIMITS.lacunas),
  inconsistencias: z.array(z.object({ descricao: z.string().trim().min(1).max(400), campos: z.array(Campo).min(1).max(LIMITS.campos) })).max(LIMITS.inconsistencias),
  hipoteses: z.array(z.object({
    hipotese: z.string().trim().min(1).max(400),
    como_validar: z.string().trim().max(400),
    risco: z.string().trim().max(300),
  })).max(LIMITS.hipoteses),
  tarefas: z.array(z.object({
    chave: z.string().regex(/^[a-z0-9_-]{2,60}$/),
    titulo: z.string().trim().min(1).max(200),
    descricao: z.string().trim().max(600),
    tipo: z.enum(AGENT_TASK_KINDS),
    prioridade: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  })).max(LIMITS.tarefas),
  alertas: z.array(z.object({
    tipo: z.enum(["instrucao_suspeita", "dado_sensivel", "fora_do_escopo"]),
    descricao: z.string().trim().min(1).max(400),
  })).max(LIMITS.alertas),
  limites: z.string().trim().max(600),
});
export type AgentOutputT = z.infer<typeof AgentOutput>;

// JSON Schema enviado ao fornecedor (saída estruturada nativa). A API não aceita limites de tamanho
// de texto, de número de itens nem mínimos/máximos numéricos: esses ficam nas descrições e na
// validação acima. Enums (classificação, campo, tipo, prioridade) a API impõe.
const { str, obj } = js;
const arr = (items: unknown, max: number, what: string) => ({ type: "array", description: `No máximo ${max} ${what}.`, items });
const campo = { type: "string", enum: [...CONTEXT_FIELDS, "outro"] };
export const AGENT_OUTPUT_JSON_SCHEMA: Record<string, unknown> = obj({
  resumo: str("Até 3 frases curtas, específicas para esta empresa."),
  leitura: arr(obj({
    afirmacao: str("Uma frase. Só o que ESTÁ no contexto ou deduzido dele; ausência de informação vai em lacunas, não aqui."),
    classificacao: { type: "string", enum: ["fato_do_contexto", "inferencia", "hipotese"] },
    campos: arr(campo, LIMITS.campos, "campos de onde a afirmação vem"),
  }), LIMITS.leitura, "itens"),
  lacunas: arr(obj({ campo, descricao: str("Uma frase."), por_que_importa: str("Uma frase."), pergunta: str("Pergunta direta ao fundador.") }), LIMITS.lacunas, "lacunas, as que mais mudam a decisão"),
  inconsistencias: arr(obj({ descricao: str("Uma frase."), campos: arr(campo, LIMITS.campos, "campos em conflito") }), LIMITS.inconsistencias, "inconsistências"),
  hipoteses: arr(obj({ hipotese: str("Uma frase."), como_validar: str("Uma frase."), risco: str("Uma frase.") }), LIMITS.hipoteses, "hipóteses"),
  tarefas: arr(obj({
    chave: str("Identificador curto em minúsculas, com hífens."),
    titulo: str("Até 10 palavras."),
    descricao: str("Uma ou duas frases."),
    tipo: { type: "string", enum: [...AGENT_TASK_KINDS] },
    prioridade: { type: "integer", enum: [1, 2, 3], description: "1 = mais urgente, 3 = menos urgente. Não é a ordem da lista." },
  }), LIMITS.tarefas, "tarefas"),
  alertas: arr(obj({ tipo: { type: "string", enum: ["instrucao_suspeita", "dado_sensivel", "fora_do_escopo"] }, descricao: str("Uma frase.") }), LIMITS.alertas, "alertas"),
  limites: str("Até 2 frases: o que não dá para concluir com o que foi recebido."),
});

/** Extrai o objeto JSON da resposta (aceita cerca de bloco de código); não "conserta" conteúdo. */
export function parseAgentOutput(raw: string): { ok: true; value: AgentOutputT } | { ok: false; error: string } {
  const j = extractJson(raw);
  if (!j.ok) return j;
  const r = AgentOutput.safeParse(j.value);
  if (!r.success) return { ok: false, error: `schema: ${r.error.issues.slice(0, 5).map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}` };
  return { ok: true, value: r.data };
}

/**
 * Leitura TOLERANTE, só para diagnóstico: corta listas no limite e prende a prioridade em 1–3,
 * para que o conteúdo de uma resposta fora do contrato ainda possa ser pontuado. Nunca aprova nada.
 */
export function parseAgentOutputLenient(raw: string): AgentOutputT | null {
  const j = extractJson(raw);
  if (!j.ok || !j.value || typeof j.value !== "object") return null;
  const d = j.value as Record<string, unknown>;
  const list = (k: keyof typeof LIMITS) => (Array.isArray(d[k]) ? (d[k] as Record<string, unknown>[]).slice(0, LIMITS[k]) : []);
  const fields = (x: unknown) => (Array.isArray(x) ? x.slice(0, LIMITS.campos) : []);
  const fixed = {
    ...d,
    leitura: list("leitura").map((x) => ({ ...x, campos: fields(x.campos) })),
    lacunas: list("lacunas"),
    inconsistencias: list("inconsistencias").map((x) => ({ ...x, campos: fields(x.campos).length ? fields(x.campos) : ["outro"] })),
    hipoteses: list("hipoteses"),
    tarefas: list("tarefas").map((x) => ({ ...x, prioridade: Math.min(3, Math.max(1, Number(x.prioridade) || 2)) })),
    alertas: list("alertas"),
  };
  const r = AgentOutput.safeParse(fixed);
  return r.success ? r.data : null;
}
