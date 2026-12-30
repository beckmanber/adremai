import { describe, expect, it } from "vitest";
import { useTestDb } from "../support/db";
import {
  avaliarAcoes, decidirAcao, decidirPauta, loadSeoOverview, registrarRecomendacoes, saveSeoSnapshot, sincronizarPauta, sugerirPautasDoMonitor,
} from "@/lib/ops/seo";

// Operação de SEO (ADR 0042): o servidor grava e lê; usuários não têm acesso a nenhuma das três tabelas.
describe("operação de SEO no banco", () => {
  const db = useTestDb();
  const base = { titulo: "Texto", palavra_chave: "", publico: "", justificativa: "", beneficio: "", categoria: "", origem: "redacao" };
  const h = (c: string) => c.repeat(64);

  it("grava e lê o retrato mais recente", async () => {
    await saveSeoSnapshot(db.pool, "semanal", 0, { recomendacoes: [] });
    await saveSeoSnapshot(db.pool, "manual", 2, { gsc: { indisponivel: "x" } });
    const o = await loadSeoOverview(db.pool);
    expect(o.historico).toHaveLength(2);
    expect(o.ultimo?.periodo).toBe("manual");
    expect(o.ultimo?.criticos).toBe(2);
  });

  it("recusa valores fora do domínio", async () => {
    await expect(db.pool.query("insert into app_private.seo_snapshots (periodo, dados) values ('diario', '{}')")).rejects.toThrow();
    await expect(db.pool.query("insert into app_private.seo_snapshots (periodo, dados) values ('manual', '[]')")).rejects.toThrow();
    await expect(db.pool.query("insert into app_private.journal_pautas (slug, titulo) values ('Slug Ruim', 'abc')")).rejects.toThrow();
    await expect(db.pool.query("insert into app_private.seo_acoes (tipo, chave, descricao) values ('x', 'k', 'd')")).rejects.toThrow();
  });

  it("authenticated e anon não leem nem escrevem", async () => {
    for (const role of ["authenticated", "anon"]) for (const t of ["seo_snapshots", "seo_acoes", "journal_pautas"]) {
      const c = await db.pool.connect();
      try {
        await c.query("begin"); await c.query(`set local role ${role}`);
        await expect(c.query(`select * from app_private.${t}`)).rejects.toThrow();
      } finally { await c.query("rollback").catch(() => {}); c.release(); }
    }
  });

  it("recomendação não duplica enquanto aberta e é avaliada só depois de feita", async () => {
    const rec = { prioridade: 3, acao: "Reescrever título", porque: "CTR baixo", onde: "/journal/a", chave: "titulo:/journal/a" };
    const lb = () => ({ cliques: 2, impressoes: 400, posicao: 3 });
    expect(await registrarRecomendacoes(db.pool, [rec], lb)).toBe(1);
    expect(await registrarRecomendacoes(db.pool, [rec], lb)).toBe(0);
    const id = (await loadSeoOverview(db.pool)).acoes.find((a) => a.chave === "titulo:/journal/a")!.id;
    expect(await avaliarAcoes(db.pool, [{ pagina: "/journal/a", cliques: 30, impressoes: 400, posicao: 3 }])).toBe(0);
    expect(await decidirAcao(db.pool, id, "feita", "operador:teste")).toBe(true);
    const daqui29 = new Date(Date.now() + 29 * 86400000);
    expect(await avaliarAcoes(db.pool, [{ pagina: "/journal/a", cliques: 30, impressoes: 400, posicao: 3 }], daqui29)).toBe(1);
    const depois = (await loadSeoOverview(db.pool)).acoes.find((a) => a.id === id)!;
    expect(depois.status).toBe("avaliada");
    expect((depois.resultado as { conclusao: string }).conclusao).toBe("melhorou");
    // Fechada, a mesma chave pode voltar a ser recomendada.
    expect(await registrarRecomendacoes(db.pool, [rec], lb)).toBe(1);
  });

  it("decisão de ação só vale a partir do estado certo", async () => {
    await registrarRecomendacoes(db.pool, [{ prioridade: 4, acao: "a", porque: "b", onde: "/", chave: "k1" }], () => null);
    const id = (await loadSeoOverview(db.pool)).acoes.find((a) => a.chave === "k1")!.id;
    expect(await decidirAcao(db.pool, id, "recusar", "op")).toBe(true);
    expect(await decidirAcao(db.pool, id, "feita", "op")).toBe(false);
  });

  it("aprovação do texto fica presa ao hash lido; texto novo volta para revisão", async () => {
    await sincronizarPauta(db.pool, { ...base, slug: "pauta-a" });
    let p = (await loadSeoOverview(db.pool)).pautas.find((x) => x.slug === "pauta-a")!;
    expect(p.status).toBe("sugerida");
    expect((await decidirPauta(db.pool, p.id, "aprovar_texto", "op", undefined, h("a"))).ok).toBe(false);
    expect((await decidirPauta(db.pool, p.id, "aprovar_pauta", "op")).ok).toBe(true);
    await sincronizarPauta(db.pool, { ...base, slug: "pauta-a", rascunho: "---\na: b\n---\ntexto", rascunho_hash: h("a") });
    p = (await loadSeoOverview(db.pool)).pautas.find((x) => x.slug === "pauta-a")!;
    expect(p.status).toBe("em_revisao");
    expect((await decidirPauta(db.pool, p.id, "pedir_alteracoes", "op")).ok).toBe(false);
    expect((await decidirPauta(db.pool, p.id, "aprovar_texto", "op", undefined, h("b"))).ok).toBe(false);
    expect((await decidirPauta(db.pool, p.id, "aprovar_texto", "op", undefined, h("a"))).ok).toBe(true);
    p = (await loadSeoOverview(db.pool)).pautas.find((x) => x.slug === "pauta-a")!;
    expect(p.aprovado_hash).toBe(h("a"));
    // Sincronizar o mesmo texto não mexe na aprovação; texto diferente anula e volta para revisão.
    await sincronizarPauta(db.pool, { ...base, slug: "pauta-a", rascunho: "x", rascunho_hash: h("a") });
    expect((await loadSeoOverview(db.pool)).pautas.find((x) => x.slug === "pauta-a")!.status).toBe("aprovada");
    await sincronizarPauta(db.pool, { ...base, slug: "pauta-a", rascunho: "y", rascunho_hash: h("c") });
    p = (await loadSeoOverview(db.pool)).pautas.find((x) => x.slug === "pauta-a")!;
    expect(p.status).toBe("em_revisao");
    expect(p.aprovado_hash).toBeNull();
  });

  it("sugestão do monitor não sobrescreve pauta existente nem decisão", async () => {
    await sincronizarPauta(db.pool, { ...base, slug: "pauta-b" });
    const id = (await loadSeoOverview(db.pool)).pautas.find((x) => x.slug === "pauta-b")!.id;
    await decidirPauta(db.pool, id, "recusar", "op", "fora do foco");
    expect(await sugerirPautasDoMonitor(db.pool, [{ ...base, slug: "pauta-b", origem: "monitor" }, { ...base, slug: "pauta-c", origem: "monitor" }])).toBe(1);
    await sincronizarPauta(db.pool, { ...base, slug: "pauta-b" });
    expect((await loadSeoOverview(db.pool)).pautas.find((x) => x.slug === "pauta-b")!.status).toBe("recusada");
  });
});
