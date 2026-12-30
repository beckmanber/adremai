import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CREATION_AGENTS } from "@/lib/agents/creation/agents";
import { js, withLimits } from "@/lib/agents/creation/contract";
import { marcaContract } from "@/lib/agents/creation/contracts/marca";

// B2 (14/11/2026): o designer reprovou duas vezes por passar de limites que o schema enviado ao modelo
// não descrevia. withLimits leva os limites do zod (o que o código cobra) para as descrições.
type Node = { type?: string; description?: string; properties?: Record<string, Node>; items?: Node };
const strip = (n: Node): unknown => ({ ...n, description: undefined, properties: n.properties && Object.fromEntries(Object.entries(n.properties).map(([k, v]) => [k, strip(v)])), items: n.items && strip(n.items) });

describe("withLimits", () => {
  it("anota strings e listas sem mudar a estrutura", () => {
    const schema = z.object({ a: z.string().trim().max(200).min(1), b: z.array(z.object({ c: z.string().max(80) })).min(1).max(3), d: z.object({ e: z.string().max(10) }).optional() });
    const json = js.obj({ a: js.str(""), b: js.arr(js.obj({ c: js.str("Curto.") }), "Lista."), d: js.obj({ e: js.str("") }) });
    const out = withLimits(json, schema) as Node;
    expect(out.properties!.a.description).toBe("(Limite: até 200 caracteres.)");
    expect(out.properties!.b.description).toBe("Lista. (Limite: de 1 a 3 item(ns).)");
    expect(out.properties!.b.items!.properties!.c.description).toBe("Curto. (Limite: até 80 caracteres.)");
    expect(out.properties!.d.properties!.e.description).toBe("(Limite: até 10 caracteres.)");
    expect(strip(out)).toEqual(strip(json as Node));
    expect((json.properties.a as Node).description).toBe(""); // não altera o original
  });

  it("o designer recebe os limites que reprovaram no B2", () => {
    const out = withLimits(marcaContract.jsonSchema, marcaContract.schema) as Node;
    expect(out.properties!.como_aplicar.description).toContain("até 600 caracteres");
    expect(out.properties!.referencias.items!.properties!.o_que_aproveitar.properties!.tipografia.description).toContain("até 200 caracteres");
    expect(out.properties!.referencias.description).toContain("de 0 a 3");
  });

  it("todos os contratos de criação geram schema anotado com a mesma estrutura", () => {
    for (const a of Object.values(CREATION_AGENTS)) {
      const parts = a.contract.parts?.map((p) => p.jsonSchema) ?? [a.contract.jsonSchema];
      for (const p of parts) {
        const out = withLimits(p, a.contract.schema);
        expect(strip(out as Node)).toEqual(strip(p as Node));
        expect(JSON.stringify(out)).toContain("(Limite:");
      }
    }
  });
});
