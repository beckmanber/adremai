// JSON enviado e recebido dos modelos. Sem dependências: o bundle do vídeo importa content/script.ts,
// que usa estes construtores, e não pode puxar módulos de servidor.

/** JSON Schema enviado ao fornecedor: sem limites de tamanho/quantidade (a API não aceita); limites vão na descrição. */
export const js = {
  str: (description: string) => ({ type: "string", description }),
  bool: (description: string) => ({ type: "boolean", description }),
  int: (description: string, values?: number[]) => ({ type: "integer", description, ...(values ? { enum: values } : {}) }),
  enum: (values: readonly string[], description = "") => ({ type: "string", enum: [...values], ...(description ? { description } : {}) }),
  obj: (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties }),
  arr: (items: unknown, description: string) => ({ type: "array", description, items }),
};

/** Extrai o objeto JSON da resposta (aceita cerca de bloco de código); não "conserta" conteúdo. */
export function extractJson(raw: string): { ok: true; value: unknown } | { ok: false; error: "resposta_sem_json" | "json_invalido" } {
  const s = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return { ok: false, error: "resposta_sem_json" };
  try {
    return { ok: true, value: JSON.parse(s.slice(a, b + 1)) };
  } catch {
    return { ok: false, error: "json_invalido" };
  }
}
