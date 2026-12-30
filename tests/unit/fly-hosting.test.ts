import { describe, expect, it } from "vitest";
import { embedOriginsFromEnv, FlyHosting } from "@/lib/build/fly";

// Adaptador Fly.io com a API Machines falsa: cria app, volume e máquina na primeira versão; atualiza a mesma máquina
// (mesmo volume) nas seguintes; só confirma com a máquina iniciada; remover é idempotente e só toca apps de site.
function fakeFly(opts: { waitFails?: boolean; foreignApp?: boolean; stoppedAfterUpdate?: boolean } = {}) {
  let started = false;
  const calls: string[] = [];
  const state = { apps: new Set<string>(), volumes: [] as { id: string; name: string; state: string }[], machines: [] as { id: string; name: string; config?: Record<string, unknown> }[] };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const fetch = async (url: string, init?: RequestInit) => {
    const u = new URL(url); const m = init?.method ?? "GET"; const p = u.pathname.replace("/v1", "");
    calls.push(`${m} ${p}`);
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer tok");
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (m === "POST" && p === "/apps") { if (state.apps.has(body.app_name) || opts.foreignApp) return json(422, { error: "taken" }); state.apps.add(body.app_name); return json(201, {}); }
    if (m === "GET" && /^\/apps\/[^/]+$/.test(p)) return json(200, { organization: { slug: opts.foreignApp ? "outra" : "personal" } });
    if (m === "GET" && p.endsWith("/volumes")) return json(200, state.volumes);
    if (m === "POST" && p.endsWith("/volumes")) { const v = { id: `vol${state.volumes.length}`, name: body.name, state: "created" }; state.volumes.push(v); return json(200, v); }
    if (m === "GET" && p.endsWith("/machines")) return json(200, state.machines);
    if (m === "POST" && p.endsWith("/machines")) { const x = { id: `m${state.machines.length}`, name: body.name, config: body.config, instance_id: "i1" }; state.machines.push(x); return json(200, x); }
    if (m === "POST" && /\/machines\/[^/]+$/.test(p)) { const x = state.machines.find((y) => p.endsWith(y.id))!; x.config = body.config; return json(200, { ...x, instance_id: "i2" }); }
    if (m === "GET" && p.includes("/wait")) {
      if (opts.stoppedAfterUpdate && !started) return json(408, { error: "deadline_exceeded: machine failed to reach desired state, started, currently stopped" });
      return opts.waitFails ? json(408, { error: "timeout" }) : json(200, { ok: true });
    }
    if (m === "GET" && /\/machines\/[^/]+$/.test(p)) return json(200, { state: started ? "started" : "stopped" });
    if (m === "POST" && p.endsWith("/start")) { started = true; return json(200, { ok: true }); }
    if (m === "DELETE") return state.apps.delete(p.split("/")[2]) ? json(202, {}) : json(404, { error: "not found" });
    return json(500, { error: `inesperado ${m} ${p}` });
  };
  return { calls, state, fetch };
}

const files = { "server.mjs": "console.log(1)", "config/site.json": "{\"a\":\"ção\"}" };
const make = (f: ReturnType<typeof fakeFly>) => new FlyHosting({ token: "tok", org: "personal", region: "gru", baseDomain: "adremai.site", secret: "s".repeat(40),
  files: async () => files, slug: async () => "vetagenda", fetch: f.fetch as never });
const rel = (id: string) => ({ companyId: "c1", releaseId: id, commit: "a".repeat(40), artifactHash: "b".repeat(64) });

describe("FlyHosting", () => {
  it("máquina desligada pelo autostop depois da atualização: liga e confirma (27/11/2026)", async () => {
    const f = fakeFly({ stoppedAfterUpdate: true });
    expect(await make(f).deploy(rel("r1"))).toEqual({ url: "https://vetagenda.adremai.site/", remoteId: "adremai-s-vetagenda" });
    expect(f.calls.filter((c) => c.endsWith("/start"))).toHaveLength(1);
  });
  it("repassa ao site só as origens válidas do painel (FRAME_ANCESTORS)", async () => {
    const f = fakeFly();
    await new FlyHosting({ token: "tok", org: "personal", region: "gru", baseDomain: "adremai.site", secret: "s".repeat(40), embedOrigins: ["http://localhost:3000"],
      files: async () => files, slug: async () => "vetagenda", fetch: f.fetch as never }).deploy(rel("r1"));
    expect((f.state.machines[0].config as { env: Record<string, string> }).env.FRAME_ANCESTORS).toBe("http://localhost:3000");
    expect(embedOriginsFromEnv({ SITES_EMBED_ORIGINS: "https://app.adremai.com http://evil.example https://x.com/path" })).toEqual(["https://app.adremai.com"]);
  });
  it("primeira versão cria app, volume e máquina com os arquivos; a seguinte atualiza a mesma máquina e o mesmo volume", async () => {
    const f = fakeFly(); const fly = make(f);
    expect(await fly.deploy(rel("r1"))).toEqual({ url: "https://vetagenda.adremai.site/", remoteId: "adremai-s-vetagenda" });
    const cfg = f.state.machines[0].config as { files: { guest_path: string; raw_value: string }[]; mounts: { volume: string }[]; env: Record<string, string>; services: { autostop: string }[] };
    expect(cfg.files.find((x) => x.guest_path === "/app/config/site.json")?.raw_value).toBe(Buffer.from(files["config/site.json"]).toString("base64"));
    expect(cfg.mounts[0].volume).toBe("vol0");
    expect(cfg.env).toMatchObject({ DATA_DIR: "/data", HTTPS: "1", ADREMAI_RELEASE: "r1", TRUSTED_CLIENT_IP_HEADER: "x-adremai-client-ip", SITE_HOSTS: "vetagenda.adremai.site" });
    expect((cfg as unknown as { services: { concurrency: { hard_limit: number } }[] }).services[0].concurrency.hard_limit).toBe(60);
    expect(cfg.services[0].autostop).toBe("stop");
    const secret = cfg.env.APP_SECRET;
    await fly.deploy(rel("r2"));
    expect(f.state.machines).toHaveLength(1);
    expect(f.state.volumes).toHaveLength(1);
    expect((f.state.machines[0].config as { env: Record<string, string> }).env).toMatchObject({ ADREMAI_RELEASE: "r2", APP_SECRET: secret });
  });

  it("sem a máquina iniciar não há sucesso; nome de outra organização é recusado", async () => {
    await expect(make(fakeFly({ waitFails: true })).deploy(rel("r1"))).rejects.toThrow("não iniciou");
    await expect(make(fakeFly({ foreignApp: true })).deploy(rel("r1"))).rejects.toThrow("outra organização");
  });

  it("remover apaga o app do site uma vez e ignora o resto", async () => {
    const f = fakeFly(); const fly = make(f);
    await fly.deploy(rel("r1"));
    await fly.remove({ remoteId: "adremai-s-vetagenda" });
    await fly.remove({ remoteId: "adremai-s-vetagenda" });
    await fly.remove({ remoteId: "adremai-sites" });
    await fly.remove({ remoteId: null });
    expect(f.calls.filter((c) => c.startsWith("DELETE"))).toEqual(["DELETE /apps/adremai-s-vetagenda", "DELETE /apps/adremai-s-vetagenda"]);
  });
});
