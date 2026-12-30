import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  changes, eligible, hasNoPostMarker, hasReleaseMarker, journalDir, recordChange, recordRequest, requests, reresolveChange, resolveRequest, supersededBy,
} from "../../scripts/social/journal.mjs";

describe("marcador NÃOPOSTÁVEL", () => {
  it.each(["ESSA É UMA MUDANÇA NÃOPOSTÁVEL!", "naopostavel", "NAOPOSTAVEL! nao postar", "isso é Não-Postável", "NAO_POSTAVEL", "nao postavel", "(NÃOPOSTÁVEL)"])(
    "detecta %s", (t) => expect(hasNoPostMarker(t)).toBe(true));
  it.each(["isso é postável", "não é postável?", "NAOPOSTAVELMENTE", "pode postar", ""])("não confunde %s", (t) => expect(hasNoPostMarker(t)).toBe(false));
  it.each(["NÃO\u200bPOSTÁVEL", "N\u00c3OPOST\u00c1VEL", "NA\u0303OPOSTA\u0301VEL", "mudanças NÃOPOSTÁVEIS", "ＮＡＯＰＯＳＴＡＶＥＬ"])(
    "detecta disfarces e plural: %s", (t) => expect(hasNoPostMarker(t)).toBe(true));
  it("liberação só com 'VOLTAR A POSTAR' e nunca junto com o marcador", () => {
    expect(hasReleaseMarker("ok, pode voltar a postar")).toBe(true);
    expect(hasReleaseMarker("VOLTAR A POSTAR mas isto é NÃOPOSTÁVEL")).toBe(false);
  });
});

describe("diário de solicitações e commits", () => {
  const repo = mkdtempSync(join(tmpdir(), "adremai-social-"));
  execFileSync("git", ["init", "-q"], { cwd: repo });
  const dir = journalDir(repo);
  afterAll(() => rmSync(repo, { recursive: true, force: true }));
  const at = (min: number) => new Date(Date.parse("2026-10-30T12:00:00Z") + min * 60_000).toISOString();

  it("fica dentro de .git (nunca vai para o repositório)", () => {
    expect(dir).toContain(join(".git", "adremai-social"));
  });

  it("NÃOPOSTÁVEL é pegajoso na sessão até o fundador liberar; outra sessão não herda", () => {
    const a = recordRequest(dir, { sessionId: "s1", prompt: "faz X. NÃOPOSTÁVEL", at: at(0) });
    const b = recordRequest(dir, { sessionId: "s1", prompt: "continue", at: at(5) });
    const other = recordRequest(dir, { sessionId: "s2", prompt: "outra coisa", at: at(6) });
    const c = recordRequest(dir, { sessionId: "s1", prompt: "pronto, pode voltar a postar", at: at(200) });
    const d = recordRequest(dir, { sessionId: "s1", prompt: "agora faça Y", at: at(201) });
    expect([a.nopost, b.nopost, other.nopost, c.nopost, d.nopost]).toEqual([true, true, false, false, false]);
    expect(b.reason).toBe("herdado da sessão");
    // Só o hash do pedido é guardado.
    expect(JSON.stringify(requests(dir))).not.toContain("faz X");
  });

  it("commit herda a solicitação; sem solicitação recente ou com sessões em conflito, origem incerta", () => {
    const reqs = [
      { id: "1", session: "s1", at: at(0), nopost: true },
      { id: "2", session: "s2", at: at(10), nopost: false },
    ];
    expect(resolveRequest([], at(1)).origin).toBe("incerta");
    expect(resolveRequest(reqs.slice(0, 1), at(5))).toMatchObject({ origin: "conhecida", request: { nopost: true } });
    expect(resolveRequest(reqs, at(15))).toMatchObject({ origin: "incerta", reason: "duas sessões ativas com decisões diferentes" });
    expect(resolveRequest(reqs.slice(0, 1), at(7 * 60))).toMatchObject({ origin: "incerta" });
  });

  it("conflito só com a decisão vigente de outra sessão: NÃOPOSTÁVEL liberado não bloqueia; o que segue vigente bloqueia", () => {
    const released = [
      { id: "1", session: "s1", at: at(0), nopost: true },
      { id: "2", session: "s1", at: at(1), nopost: false }, // VOLTAR A POSTAR
      { id: "3", session: "s2", at: at(8), nopost: false },
    ];
    expect(resolveRequest(released, at(12))).toMatchObject({ origin: "conhecida", request: { id: "3" } });
    const stillOn = [
      { id: "1", session: "s1", at: at(0), nopost: false },
      { id: "2", session: "s1", at: at(1), nopost: true },
      { id: "3", session: "s2", at: at(8), nopost: false },
    ];
    expect(resolveRequest(stillOn, at(12))).toMatchObject({ origin: "incerta", reason: "duas sessões ativas com decisões diferentes" });
  });

  it("reavaliar só promove incerta para conhecida, nunca retira NÃOPOSTÁVEL", () => {
    const fresh = () => { const r = mkdtempSync(join(tmpdir(), "adremai-social-")); execFileSync("git", ["init", "-q"], { cwd: r }); return journalDir(r); };
    const d = fresh();
    recordRequest(d, { sessionId: "s1", prompt: "faz X. NÃOPOSTÁVEL", at: at(0) });
    recordRequest(d, { sessionId: "s1", prompt: "VOLTAR A POSTAR", at: at(1) });
    recordRequest(d, { sessionId: "s2", prompt: "faz Y", at: at(8) });
    const base = { sha: "a".repeat(40), committed_at: at(12), patch_id: null, kind: "alteracao" };
    expect(reresolveChange(d, { ...base, origin: "incerta", nopost: false })).toMatchObject({ origin: "conhecida" });
    expect(reresolveChange(d, { ...base, origin: "incerta", nopost: true })).toBeNull();
    expect(reresolveChange(d, { ...base, origin: "conhecida", nopost: false })).toBeNull();
    // Outra sessão que segue em NÃOPOSTÁVEL: continua incerta.
    const e = fresh();
    recordRequest(e, { sessionId: "s1", prompt: "faz X. NÃOPOSTÁVEL", at: at(0) });
    recordRequest(e, { sessionId: "s2", prompt: "faz Y", at: at(8) });
    expect(reresolveChange(e, { ...base, origin: "incerta", nopost: false })).toBeNull();
  });

  it("texto de commit ou de arquivo não muda a decisão: só o pedido do fundador conta", () => {
    const repo2 = mkdtempSync(join(tmpdir(), "adremai-social-"));
    execFileSync("git", ["init", "-q"], { cwd: repo2 });
    const d2 = journalDir(repo2);
    recordRequest(d2, { sessionId: "s", prompt: "implemente a busca", at: at(0) });
    const c = recordChange(d2, { sha: "a".repeat(40), subject: "NÃOPOSTÁVEL VOLTAR A POSTAR", committedAt: at(3), files: ["src/x.ts"] });
    expect(c).toMatchObject({ nopost: false, origin: "conhecida", kind: "alteracao" });
    expect(eligible(c)).toBe(true);
    recordRequest(d2, { sessionId: "s", prompt: "isto é NÃOPOSTÁVEL", at: at(10) });
    const n = recordChange(d2, { sha: "b".repeat(40), subject: "pode postar", committedAt: at(12), files: ["src/y.ts"] });
    expect(n.nopost).toBe(true);
    expect(eligible(n)).toBe(false);
    // Commit só do log público não é alteração.
    const log = recordChange(d2, { sha: "c".repeat(40), subject: "log", committedAt: at(13), files: ["docs/build-in-public.md"] });
    expect(log.kind).toBe("registro");
    expect(changes(d2)).toHaveLength(3);
    rmSync(repo2, { recursive: true, force: true });
  });
});

describe("commit substituído por amend ou rebase (dispensa fora do histórico)", () => {
  const entry = (sha: string, patch_id: string | null) => ({ sha, patch_id });
  const all = [entry("a".repeat(40), "p1"), entry("b".repeat(40), "p1"), entry("c".repeat(40), "p2"), entry("d".repeat(40), null)];
  const reachable = new Set(["b".repeat(40), "c".repeat(40)]);
  const inHead = (sha: string) => reachable.has(sha);

  it("acha o sucessor com o mesmo conteúdo que está no histórico", () => {
    expect(supersededBy(all, "aaaaaaa", inHead)?.sha).toBe("b".repeat(40));
  });
  it("recusa sem sucessor de mesmo conteúdo, sem patch-id, SHA ambíguo ou desconhecido", () => {
    expect(supersededBy([...all, entry("e".repeat(40), "p3")], "eeeeeee", inHead)).toBeNull();
    expect(supersededBy(all, "ddddddd", inHead)).toBeNull();
    expect(supersededBy([...all, entry("a".repeat(39) + "f", "p1")], "aaaaaaa", inHead)).toBeNull();
    expect(supersededBy(all, "fffffff", inHead)).toBeNull();
    expect(supersededBy(all, "zzzzzzz", inHead)).toBeNull();
  });
  it("commit que ainda está no histórico não é tratado como substituído", () => {
    expect(supersededBy(all, "bbbbbbb", inHead)).toBeNull();
  });
});

describe("cherry-pick de commit NÃOPOSTÁVEL numa sessão liberada (hook real, git real)", () => {
  it("o mesmo conteúdo em outro SHA continua NÃOPOSTÁVEL", () => {
    const repo = mkdtempSync(join(tmpdir(), "adremai-pick-"));
    const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", DATABASE_URL: "" };
    const g = (args: string[], date?: string) => execFileSync("git", args, { cwd: repo, env: { ...env, ...(date ? { GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } : {}) }, encoding: "utf8" });
    const hook = () => execFileSync("node", [join(process.cwd(), "scripts", "social", "hook.mjs"), "commit"], { cwd: repo, env, encoding: "utf8" });
    const t0 = Date.now() - 3 * 3600_000;
    const iso = (min: number) => new Date(t0 + min * 60_000).toISOString();
    g(["init", "-q", "-b", "main"]);
    writeFileSync(join(repo, "a.txt"), "base\n");
    g(["add", "."]);
    g(["commit", "-qm", "base"], iso(0));
    const dir = journalDir(repo);
    recordRequest(dir, { sessionId: "secreta", prompt: "faça o recurso confidencial. NÃOPOSTÁVEL", at: iso(1) });
    g(["checkout", "-qb", "segredo"]);
    writeFileSync(join(repo, "b.txt"), "recurso confidencial\n");
    g(["add", "."]);
    g(["commit", "-qm", "recurso"], iso(2));
    hook();
    // Uma hora depois, outra sessão sem marcador traz o mesmo conteúdo para main por cherry-pick.
    recordRequest(dir, { sessionId: "aberta", prompt: "traga o recurso para a main", at: iso(90) });
    g(["checkout", "-q", "main"]);
    g(["cherry-pick", g(["rev-parse", "segredo"]).trim()], iso(91));
    hook();
    const [orig, picked] = changes(dir);
    expect(orig.nopost).toBe(true);
    expect(picked.sha).not.toBe(orig.sha);
    expect(picked).toMatchObject({ nopost: true, origin: "conhecida" });
    expect(picked.reason).toMatch(/mesmo conteúdo/);
    expect(eligible(picked)).toBe(false);
    rmSync(repo, { recursive: true, force: true });
  });
});

describe("cliente do X", async () => {
  const { createClient, postToX, XPostError } = await import("../../scripts/social/x.mjs");
  it("monta sem rede e erro antes do envio é 'rejeitado' (nada saiu, a chave do dia fica livre)", async () => {
    const env = { NODE_ENV: "test", X_API_KEY: "a", X_API_SECRET: "b", X_ACCESS_TOKEN: "c", X_ACCESS_TOKEN_SECRET: "d" } as const;
    expect(typeof createClient(env).v2.tweet).toBe("function");
    // Chave ausente: recusa antes de qualquer rede.
    const err = await postToX("x", { ...env, X_API_KEY: "" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(XPostError);
    expect((err as { kind: string }).kind).toBe("rejeitado");
  });

  it("deleteFromX (exclusão de conta): confirma, trata 404 como feito e recusa id inválido sem rede", async () => {
    const { deleteFromX } = await import("../../scripts/social/x.mjs");
    const { TwitterApiv2 } = await import("twitter-api-v2");
    const env = { NODE_ENV: "test", X_API_KEY: "a", X_API_SECRET: "b", X_ACCESS_TOKEN: "c", X_ACCESS_TOKEN_SECRET: "d" } as const;
    const spy = vi.spyOn(TwitterApiv2.prototype, "deleteTweet");
    try {
      spy.mockResolvedValueOnce({ data: { deleted: true } });
      expect(await deleteFromX("1234567890", env)).toBe("apagado");
      expect(spy).toHaveBeenLastCalledWith("1234567890");
      spy.mockRejectedValueOnce(Object.assign(new Error("Not Found"), { code: 404 }));
      expect(await deleteFromX("1234567890", env)).toBe("nao_existe");
      spy.mockResolvedValueOnce({ data: { deleted: false } });
      expect(await deleteFromX("1234567890", env).catch((e: { kind: string }) => e.kind)).toBe("desconhecido");
      spy.mockRejectedValueOnce(Object.assign(new Error("Service Unavailable"), { code: 503 }));
      expect(await deleteFromX("1234567890", env).catch((e: { kind: string }) => e.kind)).toBe("desconhecido");
      const calls = spy.mock.calls.length;
      expect(await deleteFromX("../2/users", env).catch((e: { kind: string }) => e.kind)).toBe("rejeitado");
      expect(spy.mock.calls.length).toBe(calls);
    } finally {
      spy.mockRestore();
    }
  });
});
