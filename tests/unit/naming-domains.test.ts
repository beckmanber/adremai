import { describe, expect, it } from "vitest";
import { checkDomainRdap } from "@/lib/integrations/domains/rdap";
import { AssistedInpiSearch, MockTrademarkSearch } from "@/lib/integrations/naming/inpi";
import { summarizeTrademark, type TrademarkQuery } from "@/lib/integrations/naming/types";

const q = (term: string, kind: TrademarkQuery["kind"], niceClasses = [35]): TrademarkQuery => ({ term, kind, niceClasses });

// AC21 — fonte indisponível ou conflito nunca vira "nome livre".
describe("AC21 triagem de marca", () => {
  it("fonte indisponível torna o resultado inconclusivo", async () => {
    const src = new MockTrademarkSearch("INPI", {}, true);
    const s = summarizeTrademark([await src.search(q("lumora", "exata")), await src.search(q("lumor", "radical"))], [35]);
    expect(s.risk).toBe("inconclusivo");
    expect(s.gaps.join(" ")).toContain("fonte indisponível");
    expect(JSON.stringify(s)).not.toMatch(/\blivre\b(?! ou registrável)/);
  });

  it("consulta assistida do INPI fica pendente, não aprovada", async () => {
    const s = summarizeTrademark([await new AssistedInpiSearch().search(q("lumora", "exata"))], [35]);
    expect(s.risk).toBe("inconclusivo");
  });

  it("ocorrência gera conflito provável", async () => {
    const src = new MockTrademarkSearch("INPI", { lumora: ["LUMORA COSMÉTICOS"] });
    expect(summarizeTrademark([await src.search(q("lumora", "exata"))], [35]).risk).toBe("conflito_provavel");
  });

  it("resultados de mock nunca aparecem como triagem limpa", async () => {
    const src = new MockTrademarkSearch("INPI");
    const s = summarizeTrademark([await src.search(q("lumora", "exata")), await src.search(q("lumor", "radical"))], [35]);
    expect(s.risk).toBe("inconclusivo");
  });

  it("classe exigida sem consulta é lacuna", () => {
    const s = summarizeTrademark([{
      source: "INPI", query: q("lumora", "exata", [35]), status: "sem_ocorrencia_nas_consultas", checkedAt: new Date().toISOString(),
      occurrences: [], coverageNote: "", method: "consulta_assistida",
    }], [35, 41]);
    expect(s.gaps).toContain("classe 41 sem consulta concluída");
  });
});

describe("RDAP de domínios", () => {
  const fake = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;

  it("404 significa apenas ausência de registro nesta consulta", async () => {
    const r = await checkDomainRdap("exemplo-adremai.com", fake(404));
    expect(r.status).toBe("sem_registro_no_rdap");
    expect(r.note).toContain("registrador");
  });

  it("erro, timeout e status inesperado não viram disponibilidade", async () => {
    expect((await checkDomainRdap("x.com", fake(500))).status).toBe("consulta_falhou");
    const boom = (async () => { throw new Error("ECONNRESET"); }) as unknown as typeof fetch;
    expect((await checkDomainRdap("x.com", boom)).status).toBe("consulta_falhou");
    expect((await checkDomainRdap("x.com.br", fake(404))).status).toBe("consulta_falhou");
    expect((await checkDomainRdap("-x.com", fake(404))).status).toBe("consulta_falhou");
  });
});
