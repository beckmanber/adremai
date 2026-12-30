import { describe, expect, it } from "vitest";
import { SimulatedSandboxProvider } from "@/lib/build/sandbox";
import { renderInSandbox } from "@/lib/video/sandbox-render";

const files = { "Video.tsx": "x", "public/audio.wav": Buffer.from("RIFF") };
const opts = { tenantId: "t1", runId: "r1", timeoutMs: 60_000 };
const MP4 = Buffer.from("0000ftypisom-fake");

describe("renderInSandbox", () => {
  it("devolve o MP4 e o relatório de estouro, sem rede e encerrando a sandbox", async () => {
    const p = new SimulatedSandboxProvider([{ match: /render\.mjs/, results: [{ exitCode: 0 }] }],
      { "/app/job/out.mp4": MP4, "/app/job/qa.json": Buffer.from(JSON.stringify([{ frame: 3, element: "legenda", overflowPx: 12 }])) });
    const r = await renderInSandbox(p, files, opts);
    expect(r).toMatchObject({ ok: true, overflow: [{ frame: 3, element: "legenda", overflowPx: 12 }] });
    if (r.ok) expect(r.mp4.equals(MP4)).toBe(true);
    expect(JSON.parse(p.log.find((l) => l.event === "create")!.detail!).allowOut).toEqual([]);
    expect(p.live.size).toBe(0);
  });

  it("render com erro → render_falhou e sandbox encerrada", async () => {
    const p = new SimulatedSandboxProvider([{ match: /render\.mjs/, results: [{ exitCode: 1, stderr: "boom" }] }]);
    const r = await renderInSandbox(p, files, opts);
    expect(r).toMatchObject({ ok: false, reason: "render_falhou" });
    expect(p.live.size).toBe(0);
  });

  it("tempo esgotado → timeout e sandbox encerrada", async () => {
    const p = new SimulatedSandboxProvider([{ match: /render\.mjs/, results: [{ exitCode: 124, stderr: "falha de execução: timeout" }] }]);
    const r = await renderInSandbox(p, files, opts);
    expect(r).toMatchObject({ ok: false, reason: "timeout" });
    expect(p.live.size).toBe(0);
  });

  it("MP4 sem relatório de estouro → sem_saida (QA não pode supor que não estourou)", async () => {
    const p = new SimulatedSandboxProvider([{ match: /render\.mjs/, results: [{ exitCode: 0 }] }], { "/app/job/out.mp4": MP4 });
    expect(await renderInSandbox(p, files, opts)).toMatchObject({ ok: false, reason: "sem_saida" });
  });

  it("render sem arquivo de saída → sem_saida", async () => {
    const p = new SimulatedSandboxProvider([{ match: /render\.mjs/, results: [{ exitCode: 0 }] }]);
    const r = await renderInSandbox(p, files, opts);
    expect(r).toMatchObject({ ok: false, reason: "sem_saida" });
  });
});
