import type { Files } from "../build/package";
import { METRICS_SCRIPT, PLAN, SIZE, type Renderer, type RenderedMetrics, type RenderResult, type Shot } from "./render";

// Renderizador LOCAL (D41): sobe o runtime do pacote num diretório temporário e fotografa com o
// Chrome da máquina, sem rede externa. Só laboratório e testes do operador.

export class LocalRenderer implements Renderer {
  readonly kind = "local" as const;
  constructor(private readonly opts: { chromePath?: string } = {}) {
    if (process.env.NODE_ENV === "production") throw new Error("renderizador local é só para laboratório e testes");
  }

  async render(files: Files): Promise<RenderResult> {
    const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { dirname, join } = await import("node:path");
    const { spawn } = await import("node:child_process");
    const { createServer } = await import("node:net");
    const { chromium } = await import("playwright-core");
    const dir = mkdtempSync(join(tmpdir(), "adremai-render-"));
    for (const [p, c] of Object.entries(files)) { mkdirSync(join(dir, dirname(p)), { recursive: true }); writeFileSync(join(dir, p), c); }
    const port = await new Promise<number>((ok) => { const s = createServer().listen(0, () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
    // Só o necessário para o runtime: nenhuma variável da plataforma chega ao processo do site.
    const env = { PORT: String(port), DATA_DIR: join(dir, "data"), PATH: process.env.PATH ?? "", NODE_ENV: "production" } as NodeJS.ProcessEnv;
    const child = spawn(process.execPath, ["server.mjs"], { cwd: dir, env, stdio: "ignore" });
    const base = `http://127.0.0.1:${port}`;
    const browser = await chromium.launch({ executablePath: this.opts.chromePath ?? process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
    try {
      for (let i = 0; i < 50; i++) { try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* subindo */ } await new Promise((r) => setTimeout(r, 100)); }
      const shots: Shot[] = [];
      const metrics: RenderedMetrics[] = [];
      for (const item of PLAN) {
        const size = SIZE[item.viewport];
        const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, javaScriptEnabled: true });
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
        // Nada sai para a rede além do próprio site.
        await page.route("**/*", (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
        await page.goto(base + item.page, { waitUntil: "load" });
        await page.evaluate("document.fonts.ready");
        await page.waitForTimeout(1200);
        const m = await page.evaluate(METRICS_SCRIPT) as Omit<RenderedMetrics, "page" | "viewport" | "consoleErrors">;
        metrics.push({ ...m, page: item.page, viewport: item.viewport, consoleErrors: errors.filter((e) => !/favicon/.test(e)) });
        const total = await page.evaluate("document.documentElement.scrollHeight") as number;
        for (let k = 0; k < item.parts && k * size.height < total; k++) {
          await page.evaluate(`window.scrollTo(0, ${k * size.height})`);
          await page.waitForTimeout(150);
          const png = await page.screenshot({ type: "png" });
          shots.push({ page: item.page, viewport: item.viewport, part: k + 1, png: png.toString("base64"), width: size.width, height: size.height });
        }
        await ctx.close();
      }
      return { shots, metrics };
    } finally {
      await browser.close();
      child.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

