import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MarcaRead } from "@/lib/agents/creation/contracts/marca";
import { videoBrandFrom } from "@/lib/video/brand";
import { brandFonts, buildRenderPackage, type RenderPackageInput } from "@/lib/video/render-package";
import raw from "../fixtures/video/marca-ficticia.json";

const brand = videoBrandFrom(MarcaRead.parse(structuredClone(raw)), { nome: "Fluxa", siteUrl: "https://fluxa.adremai.site" });
const exemplo = readFileSync(join(__dirname, "../../videos/src/marca/Exemplo.tsx"), "utf8");
const input = (over: Partial<RenderPackageInput> = {}): RenderPackageInput => ({
  composition: exemplo, brand, timeline: { duration: 24, words: [], audio: "audio.wav" }, audio: Buffer.from("RIFF"),
  fonts: brandFonts(brand), images: [{ file: "site.png", data: Buffer.from([0x89, 0x50]) }], ...over,
});

describe("buildRenderPackage", () => {
  it("leva composição, kit, entry fixo, render fixo, props e arquivos públicos", () => {
    const files = buildRenderPackage(input());
    expect(files["Video.tsx"]).toBe(exemplo);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["entry.tsx", "render.mjs", "kit/index.ts", "kit/brand.tsx", "props.json", "public/audio.wav", "public/img/site.png"]));
    const props = JSON.parse(String(files["props.json"]));
    expect(props.brand).toEqual(brand);
    expect(props.images).toEqual(["site.png"]);
    expect(props.fonts.map((f: { family: string }) => f.family)).toEqual(expect.arrayContaining(["Space Grotesk", "IBM Plex Sans"]));
    for (const f of props.fonts) expect(files[`public/fonts/${f.file}`]).toBeInstanceOf(Buffer);
  });

  it("recusa composição reprovada na checagem", () => {
    expect(() => buildRenderPackage(input({ composition: 'export const Video = () => <div style={{ color: "red" }} />;' }))).toThrow(/cor/);
  });

  it("recusa timeline fora de 0–40 s antes de gastar com render", () => {
    expect(() => buildRenderPackage(input({ timeline: { duration: 41, words: [], audio: null } }))).toThrow(/duração/);
    expect(() => buildRenderPackage(input({ timeline: { duration: 0, words: [], audio: null } }))).toThrow(/duração/);
  });

  it("recusa nome de imagem com caminho", () => {
    expect(() => buildRenderPackage(input({ images: [{ file: "../x.png", data: Buffer.from("x") }] }))).toThrow();
  });
});
