import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkComposition } from "@/lib/video/composition-check";

const fx = (f: string) => readFileSync(join(__dirname, "../fixtures/video/composicoes", `${f}.txt`), "utf8");
const rules = (src: string) => checkComposition(src).violations.map((v) => v.rule);

describe("checkComposition", () => {
  it("aceita composição que só usa o kit", () => {
    expect(checkComposition(fx("ok.tsx"))).toEqual({ ok: true, violations: [] });
  });

  it("aceita o Exemplo escrito à mão", () => {
    const r = checkComposition(readFileSync(join(__dirname, "../../videos/src/marca/Exemplo.tsx"), "utf8"));
    expect(r.violations).toEqual([]);
  });

  it.each([
    ["import-dinamico.tsx", "proibido"],
    ["import-fs.tsx", "import"],
    ["cor-template.tsx", "cor"],
    ["cor-hex.tsx", "cor"],
    ["cor-nome.tsx", "cor"],
    ["fonte.tsx", "fonte"],
    ["global-fetch.tsx", "proibido"],
    ["require.tsx", "proibido"],
    ["html.tsx", "proibido"],
    ["dois-exports.tsx", "sintaxe"],
    ["sem-video.tsx", "sintaxe"],
    ["sintaxe.tsx", "sintaxe"],
  ])("%s → %s", (file, rule) => {
    const r = checkComposition(fx(file));
    expect(r.ok).toBe(false);
    expect(rules(fx(file))).toContain(rule);
  });

  // Brechas demonstradas na revisão de 11/12/2026: cada uma precisa ser recusada.
  it.each([
    ["sombra do cor do kit", 'import { Body } from "./kit";\nconst cor = (_b: unknown, s: string) => s;\nexport const Video = () => <Body text={cor(null, "x")} start={0} top={300} />;'],
    ["cor do kit com marca forjada", 'import { cor, Body } from "./kit";\nexport const Video = () => <Body text={cor({ cores: { texto: "r" + "ed" } } as never, "texto")} start={0} top={300} />;'],
    ["elemento style", "export const Video = () => <style>{`div{color:red}`}</style>;"],
    ["div direto com texto (fora do medidor de estouro)", "export const Video = () => <div>texto solto</div>;"],
    ["img com URL externa", 'export const Video = () => <img src="https://exemplo.com/x.png" />;'],
    ["Img do remotion", 'import { Img } from "remotion";\nexport const Video = () => <Img src="x.png" />;'],
    ["atributo style em componente do kit", 'import { Body } from "./kit";\nexport const Video = () => <Body text="x" start={0} top={300} style={{ opacity: 1 }} />;'],
    ["chave calculada em objeto", 'const k = "co" + "lor";\nconst s = { [k]: 1 };\nexport const Video = () => { void s; return null; };'],
    ["Object.assign", "const s = Object.assign({}, { a: 1 });\nexport const Video = () => { void s; return null; };"],
    ["setTimeout com texto", 'export const Video = () => { setTimeout("x", 1); return null; };'],
    ["top[k]", 'const k = "fe";\nexport const Video = () => { void top[k]; return null; };'],
    ["crypto", "export const Video = () => { crypto.getRandomValues(new Uint8Array(1)); return null; };"],
    ["console silenciado", "console.log = () => {};\nexport const Video = () => null;"],
    ["URL de dados", 'const u = "data:image/svg+xml,<svg/>";\nexport const Video = () => { void u; return null; };'],
  ])("brecha: %s", (_name, src) => {
    expect(checkComposition(src).ok).toBe(false);
  });

  it("recusa arquivo acima de 60 000 caracteres", () => {
    const src = fx("ok.tsx") + "\n//" + "x".repeat(60_001);
    expect(rules(src)).toContain("tamanho");
  });

  it("recusa família genérica de fonte", () => {
    expect(rules('export const Video = () => <div style={{ fontFamily: "serif" }} />;')).toContain("fonte");
  });

  it("recusa cor rgb e hsl", () => {
    expect(rules('export const Video = () => <div style={{ color: "rgb(1,2,3)" }} />;')).toContain("cor");
    expect(rules('export const Video = () => <div style={{ color: "hsl(1 2% 3%)" }} />;')).toContain("cor");
  });

  it("recusa acesso a process e window", () => {
    expect(rules("export const Video = () => { process.exit(1); return null; };")).toContain("proibido");
    expect(rules("export const Video = () => { window.location.href = 'x'; return null; };")).toContain("proibido");
  });
});
