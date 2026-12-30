import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// D39: publicar no X é coisa da operação (scripts e worker), nunca do produto nem dos agentes.
// Nenhum código do app, dos componentes ou dos agentes importa o módulo social ou o cliente do X.
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|mjs|js)$/.test(p) ? [p] : [];
});

describe("fronteira da presença no X", () => {
  it("agentes, rotas, páginas e componentes não alcançam o envio ao X", () => {
    // Só o diretório do X no worker (src/trigger/social) pode importar o módulo.
    const allowedDir = join("src", "trigger", "social") + "/";
    const offenders = walk("src").filter((f) => !f.startsWith(allowedDir))
      .filter((f) => /scripts\/social|twitter-api-v2|build-in-public/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("configuração única do worker (20/11/2026): tudo sobe junto, com o Remotion, e nenhum cron de minuto declarado", () => {
    // Cada deploy substitui a versão inteira do projeto: uma configuração só, para nada sumir da nuvem.
    for (const old of ["trigger.content.config.ts", "trigger.social.config.ts"]) expect(existsSync(old)).toBe(false);
    const cfg = readFileSync("trigger.config.ts", "utf8");
    expect(cfg).toMatch(/dirs: \["\.\/src\/trigger"\]/);
    // Sem as extensões do Remotion o Reel quebra na nuvem.
    expect(cfg).toMatch(/aptGet\(/);
    expect(cfg).toMatch(/additionalFiles\(\{ files: \["\.\/videos\/build\/\*\*"\] \}\)/);
    // A rotina de minuto a minuto só liga por agendamento criado no painel, por decisão do fundador.
    const tasks = walk(join("src", "trigger")).map((f) => readFileSync(f, "utf8")).join("\n");
    expect(tasks).not.toMatch(/\* \* \* \* \*/);
    expect(tasks).not.toMatch(/pattern: "\*\/1 /);
  });
});
