import { PDFDocument } from "pdf-lib";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { artifactModel, contentBlocks, modelText } from "@/lib/documents/model";
import { renderPdf, winAnsi } from "@/lib/documents/pdf";

const artifact = {
  id: "a1", kind: "estrategia", version: 2, title: "Estratégia preliminar", summary: "[Simulação] Hipótese: SaaS de cobrança.",
  content: { problema: "Startups perdem receita com cobrança manual.", riscos: ["Demanda não comprovada", "Preço não testado"], triagem: { risk: "baixo_risco", gaps: [] } },
  status: "valido", simulated: true, createdAt: "2026-10-27T12:00:00.000Z", obsoleteReason: null,
};

/** Texto visível do PDF: descomprime os streams de conteúdo e junta os literais `( ... ) Tj`. */
async function pdfText(bytes: Uint8Array): Promise<string> {
  const raw = Buffer.from(bytes).toString("latin1");
  const chunks: string[] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const buf = Buffer.from(m[1], "latin1");
    try { chunks.push(inflateSync(buf).toString("latin1")); } catch { chunks.push(m[1]); }
  }
  const hex = chunks.join("\n").matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g);
  return [...hex].map((h) => Buffer.from(h[1], "hex").toString("latin1")).join("\n");
}

// O gerador de PDF fica só para os termos públicos do Adremai (D40); os documentos da empresa não têm PDF.
describe("documentos: modelo único; gerador de PDF dos termos", () => {
  it("conteúdo vira seções legíveis, sem JSON cru", () => {
    const blocks = contentBlocks(artifact.content);
    expect(blocks[0]).toEqual({ t: "h", text: "Problema" });
    expect(blocks).toContainEqual({ t: "list", items: ["Demanda não comprovada", "Preço não testado"] });
    expect(blocks).toContainEqual({ t: "fields", items: [{ label: "Risco", value: "baixo risco" }, { label: "Lacunas", value: "nenhum" }] });
    const visible = blocks.flatMap((b) => b.t === "list" ? b.items : b.t === "fields" ? b.items.map((i) => i.value) : "text" in b ? [b.text] : []);
    expect(visible.join(" ")).not.toMatch(/[{}"]/);
  });

  it("decisões que embasam o documento aparecem nele; simulação e desatualização avisadas", () => {
    const m = artifactModel({ ...artifact, status: "obsoleto", obsoleteReason: { motivo: "nome mudou" } }, "Cobra Fácil", [
      { topic: "nome", value: "Cobra Fácil", version: 2, by: "fundador", status: "vigente" },
      { topic: "publico", value: "SaaS B2B", version: 1, by: "cofundadora_delegada", status: "vigente" },
    ]);
    const text = modelText(m);
    expect(text).toContain("DECISÕES QUE EMBASAM ESTE DOCUMENTO");
    expect(text).toContain("Nome: Cobra Fácil (versão 2, decidido por você)");
    expect(text).toContain("escolha interna do seu cofundador");
    expect(text).toContain("Conteúdo simulado");
    expect(text).toContain("Versão desatualizada");
    expect(text).not.toContain("[Simulação]");
    expect(m.fileBase).toBe("cobra-facil-estrategia-preliminar-v2");
  });

  it("gera PDF válido, A4, com título, acentos e paginação", async () => {
    const long = Array.from({ length: 120 }, (_, i) => `Item ${i + 1}: funcionalidade com validação e integração`);
    const m = artifactModel({ ...artifact, content: { ...artifact.content, backlog: long } }, "Cobra Fácil", []);
    const bytes = await renderPdf(m, { generatedAt: new Date("2026-10-27T12:00:00Z") });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
    expect([Math.round(w), Math.round(h)]).toEqual([595, 842]);
    expect(doc.getTitle()).toBe("Estratégia · Cobra Fácil");
    const text = await pdfText(bytes);
    expect(text).toContain("Estratégia");
    expect(text).toContain("Startups perdem receita com cobrança manual.");
    expect(text).toContain("Item 120: funcionalidade com validação e integração");
    expect(text).toContain(`1 / ${doc.getPageCount()}`);
    expect(text).toContain("Gerado pelo Adremai");
  });

  it("conteúdo hostil é texto inerte; símbolos fora do Latin-1 são transliterados", async () => {
    expect(winAnsi("A → B ≥ 3 ✓ 漢")).toBe("A -> B >= 3 v ?");
    const m = artifactModel({ ...artifact, content: { body: '<script>alert(1)</script> /JavaScript (x)' } }, "X", []);
    const bytes = await renderPdf(m);
    const raw = Buffer.from(bytes).toString("latin1");
    expect(raw).not.toMatch(/\/JS\b|\/JavaScript\s*\(|\/OpenAction|\/Launch|\/EmbeddedFile/);
    expect(await pdfText(bytes)).toContain("<script>alert(1)</script>");
  });
});
