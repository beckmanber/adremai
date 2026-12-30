import { randomUUID } from "node:crypto";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { driveBuildRun } from "@/lib/build/driver";
import { signTicket } from "@/lib/build/preview-ticket";
import { SimulatedSandboxProvider, simulatedVerifyOk } from "@/lib/build/sandbox";
import { INTERNAL_PHASES } from "@/lib/pipeline/plan";
import { createPreviewProxy } from "../../scripts/preview-proxy.mjs";
import { previewHealth } from "@/lib/build/service";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, type Tenant } from "../support/fixtures";

// Prévia privada em origem isolada (J1-07, J1-12): ticket assinado, membership revalidada,
// token de tráfego injetado no servidor, cookie da prévia nunca repassado ao app gerado.

const KEY = Buffer.alloc(32, 7);

describe("proxy da prévia privada", () => {
  const db = useTestDb();
  let t: Tenant;
  let previewId: string;
  let proxy: Server;
  let upstreamServer: Server;
  let base: string;
  let seen: { headers: IncomingHttpHeaders; url: string }[] = [];

  beforeAll(async () => {
    t = await createTenant(db.pool, () => db.createUser(), "Previa");
    await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, t.companyId]);
    const mandate = await grantAutonomous(db.pool, t, { phases: INTERNAL_PHASES, tools: ["model.generate"] });
    const runtime = { target: "x", sandbox: new SimulatedSandboxProvider([
      { match: /^node --version/, results: [{ stdout: "v24.1.0" }] },
      { match: /^npm test/, results: [{ stdout: "ℹ pass 17\nℹ fail 0" }] },
      { match: /^node scripts\/verify\.mjs/, results: [{ stdout: simulatedVerifyOk() }] },
    ]) };
    const enqueue = (m: string, phase: string, input: object | null) => one<{ id: string }>(db.pool,
      "select public.enqueue_build_run($1, $2, $3, $4, $5, $6, $7) id", [t.owner, t.tenantId, t.companyId, m, phase, randomUUID(), input]).then((r) => r.id);
    const run1 = await enqueue(mandate, "discovery", { description: "Floricultura de bairro com entrega de buquês." });
    await driveBuildRun(db.pool, t, run1, { workerId: "w1", runtime });
    const { id: specId } = await one<{ id: string }>(db.pool, "select id from public.build_specs where run_id = $1", [run1]);
    const acc = await one<{ r: { mandate_id: string } }>(db.pool, "select public.accept_build_spec($1, $2, $3, true, 'USD', 0, now() + interval '1 day') r", [t.owner, t.tenantId, specId]);
    const run2 = await enqueue(acc.r.mandate_id, "building", null);
    await driveBuildRun(db.pool, t, run2, { workerId: "w2", runtime });
    const { id: buildId } = await one<{ id: string }>(db.pool, "select id from public.builds where run_id = $1", [run2]);
    const run3 = await enqueue(acc.r.mandate_id, "reviewing", { buildId });
    await driveBuildRun(db.pool, t, run3, { workerId: "w3", runtime });
    previewId = (await one<{ id: string }>(db.pool, "select id from public.previews where run_id = $1", [run3])).id;

    upstreamServer = createServer((req, res) => {
      seen.push({ headers: req.headers, url: req.url! });
      if (req.url === "/redir") {
        res.writeHead(303, { Location: `http://127.0.0.1:${(upstreamServer.address() as { port: number }).port}/painel` });
        return res.end();
      }
      res.writeHead(200, { "Content-Type": "text/html", "Set-Cookie": "sessao=abc; Path=/painel; HttpOnly" });
      res.end("<h1>app gerado</h1>");
    });
    await new Promise<void>((r) => upstreamServer.listen(0, "127.0.0.1", r));
    proxy = createServer(createPreviewProxy({ pool: db.pool, key: KEY }));
    await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;
  });

  afterAll(() => {
    proxy?.close();
    upstreamServer?.close();
  });

  const enter = async (ticket: string, at = base) => {
    const r = await fetch(`${at}/__adremai/entrar?t=${encodeURIComponent(ticket)}`, { redirect: "manual" });
    return { status: r.status, cookie: (r.headers.getSetCookie()[0] ?? "").split(";")[0] };
  };
  // Instância nova = cache vazio (o cache de 30 s é intencional; aqui o banco muda entre cenários).
  const fresh: Server[] = [];
  const newProxy = async () => {
    const srv = createServer(createPreviewProxy({ pool: db.pool, key: KEY }));
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    fresh.push(srv);
    return `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  };
  afterAll(() => fresh.forEach((f) => f.close()));

  it("ticket inválido, expirado ou de outra chave é recusado", async () => {
    expect((await enter("lixo.assinatura")).status).toBe(403);
    expect((await enter(signTicket({ pid: previewId, uid: t.owner, exp: Date.now() - 1000 }, KEY))).status).toBe(403);
    expect((await enter(signTicket({ pid: previewId, uid: t.owner, exp: Date.now() + 60_000 }, Buffer.alloc(32, 1)))).status).toBe(403);
    expect((await fetch(`${base}/`)).status).toBe(401);
  });

  it("não membro não entra mesmo com ticket assinado", async () => {
    const stranger = await db.createUser();
    expect((await enter(signTicket({ pid: previewId, uid: stranger, exp: Date.now() + 60_000 }, KEY))).status).toBe(403);
  });

  it("execução simulada: membro entra e vê aviso explícito (sem servidor real)", async () => {
    const e = await enter(signTicket({ pid: previewId, uid: t.owner, exp: Date.now() + 60_000 }, KEY));
    expect(e.status).toBe(303);
    expect(e.cookie).toMatch(/^__adremai_previa=/);
    const page = await fetch(`${base}/`, { headers: { cookie: e.cookie } });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("modo simulado");
  });

  it("execução real: token de tráfego injetado no servidor; cookie da prévia não chega ao app; Location reescrito", async () => {
    const up = `http://127.0.0.1:${(upstreamServer.address() as { port: number }).port}`;
    await db.pool.query("update public.previews set execution = 'e2b' where id = $1", [previewId]);
    await db.pool.query("update app_private.preview_secrets set upstream = $2, traffic_token = 'tok-123' where preview_id = $1", [previewId, up]);
    const px = await newProxy();
    const e = await enter(signTicket({ pid: previewId, uid: t.owner, exp: Date.now() + 60_000 }, KEY), px);
    seen = [];
    const r = await fetch(`${px}/pagina?x=1`, { headers: { cookie: `${e.cookie}; app=1` } });
    expect(await r.text()).toBe("<h1>app gerado</h1>");
    expect(r.headers.getSetCookie()).toEqual(["sessao=abc; Path=/painel; HttpOnly"]);
    expect(seen[0].url).toBe("/pagina?x=1");
    expect(seen[0].headers["e2b-traffic-access-token"]).toBe("tok-123");
    expect(seen[0].headers.cookie).toBe("app=1");
    const red = await fetch(`${px}/redir`, { headers: { cookie: e.cookie }, redirect: "manual" });
    expect(red.headers.get("location")).toBe("/painel");
  });

  it("erro da infraestrutura da sandbox (JSON com sandboxId) vira página do produto; a verificação de saúde aponta indisponível", async () => {
    const infra = async () => new Response(JSON.stringify({ sandboxId: "sbx_1", message: "The sandbox is running but port is not open" }),
      { status: 502, headers: { "content-type": "application/json" } });
    const srv = createServer(createPreviewProxy({ pool: db.pool, key: KEY, fetchImpl: infra }));
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    fresh.push(srv);
    const px = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    const e = await enter(signTicket({ pid: previewId, uid: t.owner, exp: Date.now() + 60_000 }, KEY), px);
    const r = await fetch(`${px}/`, { headers: { cookie: e.cookie } });
    const html = await r.text();
    expect(r.status).toBe(503);
    expect(r.headers.get("content-type")).toMatch(/text\/html/);
    expect(html).toContain("A prévia não está respondendo");
    expect(html).not.toContain("sandboxId");
    const scope = { tenantId: t.tenantId, companyId: t.companyId, role: "owner" };
    expect((await previewHealth(db.pool, scope, previewId, infra as typeof fetch)).state).toBe("indisponivel");
    const okFetch = async () => new Response("<h1>ok</h1>", { status: 200, headers: { "content-type": "text/html" } });
    expect((await previewHealth(db.pool, scope, previewId, okFetch as typeof fetch)).state).toBe("disponivel");
  });

  it("remover a membership corta o acesso; prévia expirada fica encerrada", async () => {
    const member = await db.createUser();
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [t.tenantId, member]);
    const e = await enter(signTicket({ pid: previewId, uid: member, exp: Date.now() + 60_000 }, KEY), await newProxy());
    expect(e.status).toBe(303);
    await db.pool.query("delete from public.memberships where tenant_id = $1 and user_id = $2", [t.tenantId, member]);
    expect((await fetch(`${await newProxy()}/`, { headers: { cookie: e.cookie } })).status).toBe(410);
    await db.pool.query("update public.previews set expires_at = now() - interval '1 second' where id = $1", [previewId]);
    const owner = await enter(signTicket({ pid: previewId, uid: t.owner, exp: Date.now() + 60_000 }, KEY), await newProxy());
    expect(owner.status).toBe(403);
    expect((await previewHealth(db.pool, { tenantId: t.tenantId, companyId: t.companyId, role: "owner" }, previewId)).state).toBe("encerrada");
  });
});
