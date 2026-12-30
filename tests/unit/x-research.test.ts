import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { collect, POST_READ_MICROS, QUERIES, score, USER_READ_MICROS } from "../../scripts/social/x-research.mjs";

let n = 0;
const page = (size: number, newAuthors = true) => ({
  data: Array.from({ length: size }, () => {
    n++;
    return { id: `t${n}`, author_id: newAuthors ? `u${n}` : "u0", conversation_id: `t${n}`, created_at: new Date(n * 1000).toISOString(), public_metrics: { like_count: n } };
  }),
  includes: { users: newAuthors ? Array.from({ length: size }, (_, i) => ({ id: `u${n - size + 1 + i}`, public_metrics: { followers_count: 10 } })) : [] },
  meta: { next_token: "mais" },
});

describe("pesquisa somente-leitura no X", () => {
  it("nunca passa do teto: confere o pior caso antes de cada requisição", async () => {
    const calls: unknown[] = [];
    const max = 2_000_000; // US$ 2
    const r = await collect({ search: async (p: { max_results: number }) => { calls.push(p); return page(p.max_results); }, maxMicros: max, topThreads: 5, withAuthors: true });
    expect(r.spentMicros).toBeLessThanOrEqual(max);
    expect(r.stopped).toBe("teto");
    // 1ª página: US$ 1,50; a 2ª (pior caso US$ 1,50) passaria de US$ 2. Sobra para continuações de 20 tweets (US$ 0,30 cada, pior caso).
    expect((calls as { query: string }[]).filter((c) => !c.query.startsWith("conversation_id:")).length).toBe(1);
    expect(calls.length).toBe(2); // 1 busca + 1 continuação (US$ 1,80); a 2ª continuação passaria de US$ 2
  });

  it("autor e post repetidos não são cobrados de novo; continuação só do próprio autor", async () => {
    const r = await collect({
      search: async (p: { query: string }) => p.query.startsWith("conversation_id:")
        ? { data: [{ id: "c1", author_id: "u0", created_at: "2026-11-10T00:00:01Z" }, { id: "c2", author_id: "outro", created_at: "2026-11-10T00:00:02Z" }] }
        : { ...page(3, false), includes: { users: [{ id: "u0", public_metrics: { followers_count: 5 } }] }, meta: {} },
      maxMicros: 8_000_000, topThreads: 1, withAuthors: true, queries: [{ lang: "pt", q: "x", pages: 2 }],
    });
    expect(r.threads[0].parts).toEqual(["c1"]);
    // 3 posts + c1 + c2 (o X cobra tudo que devolve, mesmo o descartado) + 1 autor; a 2ª página da consulta não existe (sem next_token).
    expect(r.spentMicros).toBe(5 * POST_READ_MICROS + 1 * USER_READ_MICROS);
  });

  it("consultas só de posts originais e sem nenhuma chamada de escrita no módulo", () => {
    for (const q of QUERIES) expect(q.q).toMatch(/-is:retweet -is:reply/);
    const src = readFileSync("scripts/social/x-research.mjs", "utf8");
    expect(src).not.toMatch(/\.tweet\(|postToX|\.like\(|\.follow\(|\.reply\(|\.retweet\(/);
    expect(src).toMatch(/readOnly/);
  });

  it("sem --autores: busca por relevância, sem ler perfis (só posts são cobrados)", async () => {
    const calls: Record<string, unknown>[] = [];
    const r = await collect({ search: async (p: Record<string, unknown>) => { calls.push(p); return { ...page(100), includes: {} }; }, maxMicros: 1_000_000, topThreads: 0 });
    expect(calls[0].sort_order).toBe("relevancy");
    expect(calls[0].expansions).toBeUndefined();
    expect(r.spentMicros).toBe(200 * POST_READ_MICROS);
  });

  it("engajamento normalizado pelos seguidores", () => {
    expect(score({ public_metrics: { like_count: 10, retweet_count: 5 } }, 0).raw).toBe(20);
    expect(score({ public_metrics: { like_count: 10 } }, 9000).norm).toBeCloseTo(0.001);
  });
});
