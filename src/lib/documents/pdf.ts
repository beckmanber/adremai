import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { asTextItems, type Block, type DocModel } from "./model";

// PDF verdadeiro (D30): gerado no servidor a partir do mesmo modelo do leitor. A4, margens
// de 56 pt, quebra de linha e de página, cabeçalho com empresa e rodapé com paginação.
// Fontes padrão (Helvetica) cobrem Latin-1 (WinAnsi): acentos do português funcionam; símbolos
// fora dessa tabela são transliterados. Fonte da marca de cada empresa fica para o marco B.

const A4 = { w: 595.28, h: 841.89 };
const M = 56;
const INK = rgb(0.11, 0.11, 0.12);
const SOFT = rgb(0.38, 0.38, 0.4);
const LINE = rgb(0.85, 0.84, 0.82);
const ACCENT = rgb(0.72, 0.33, 0.16);
const WARN_BG = rgb(0.99, 0.95, 0.88);

const MAP: Record<string, string> = {
  "→": "->", "←": "<-", "≥": ">=", "≤": "<=", "≈": "~", "✓": "v", "✔": "v", "✗": "x", "…": "...", " ": " ",
  " ": " ", " ": " ", "‑": "-", "−": "-",
};

/** Mantém o que a codificação WinAnsi representa; translitera ou remove o resto. */
export function winAnsi(s: string): string {
  let out = "";
  for (const ch of s.replace(/\r\n?/g, "\n").replace(/\t/g, "  ")) {
    if (MAP[ch] !== undefined) { out += MAP[ch]; continue; }
    const c = ch.codePointAt(0)!;
    if (c === 10 || (c >= 32 && c <= 126) || (c >= 160 && c <= 255) || "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".includes(ch)) { out += ch; continue; }
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    out += /^[\x20-\x7e]+$/.test(base) ? base : "?";
  }
  return out;
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const para of winAnsi(text).split("\n")) {
    let cur = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) { cur = next; continue; }
      if (cur) lines.push(cur);
      // Palavra maior que a linha (URL, hash): corta por caractere.
      let w = word;
      while (font.widthOfTextAtSize(w, size) > width) {
        let i = w.length;
        while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > width) i--;
        lines.push(w.slice(0, i)); w = w.slice(i);
      }
      cur = w;
    }
    lines.push(cur);
  }
  return lines;
}

export async function renderPdf(m: DocModel, opts: { generatedAt?: Date } = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const generatedAt = opts.generatedAt ?? new Date();
  pdf.setTitle(winAnsi(`${m.title} · ${m.company}`));
  pdf.setAuthor("Adremai");
  pdf.setCreator("Adremai");
  pdf.setProducer("Adremai");
  pdf.setLanguage("pt-BR");
  pdf.setCreationDate(generatedAt);
  pdf.setModificationDate(generatedAt);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = A4.w - 2 * M;

  let page!: PDFPage;
  let y = 0;
  const newPage = () => {
    page = pdf.addPage([A4.w, A4.h]);
    y = A4.h - M;
    page.drawText(winAnsi(m.company), { x: M, y: A4.h - 34, size: 8, font: regular, color: SOFT });
    page.drawLine({ start: { x: M, y: A4.h - 40 }, end: { x: A4.w - M, y: A4.h - 40 }, thickness: 0.5, color: LINE });
  };
  const ensure = (h: number) => { if (y - h < M + 20) newPage(); };
  const text = (s: string, o: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; indent?: number; gap?: number; lead?: number } = {}) => {
    const font = o.font ?? regular, size = o.size ?? 10.5, lead = o.lead ?? size * 1.45, indent = o.indent ?? 0;
    for (const line of wrap(s, font, size, width - indent)) {
      ensure(lead);
      page.drawText(line, { x: M + indent, y: y - size, size, font, color: o.color ?? INK });
      y -= lead;
    }
    y -= o.gap ?? 0;
  };

  newPage();
  // Capa compacta: título, empresa e metadados.
  page.drawRectangle({ x: M, y: y - 3, width: 28, height: 3, color: ACCENT });
  y -= 16;
  text(m.title, { font: bold, size: 22, lead: 28, gap: 4 });
  text(m.company, { size: 12, color: SOFT, gap: 6 });
  text(m.meta.map((x) => `${x.label}: ${x.value}`).join("   ·   "), { size: 8.5, color: SOFT, gap: 10 });
  page.drawLine({ start: { x: M, y }, end: { x: A4.w - M, y }, thickness: 0.5, color: LINE });
  y -= 18;

  for (const raw of m.blocks) {
    // Cores e links (documentos da empresa) não aparecem nos termos; se aparecerem, viram lista de texto.
    const b: Block = raw.t === "swatches" || raw.t === "links" ? { t: "list", items: asTextItems(raw) } : raw;
    if (b.t === "h") {
      ensure(40);
      y -= 8;
      text(b.text, { font: bold, size: 13, lead: 18, gap: 4 });
    } else if (b.t === "p") {
      text(b.text, { gap: 6 });
    } else if (b.t === "list") {
      for (const item of b.items) {
        const lines = wrap(item, regular, 10.5, width - 14);
        ensure(15.2);
        page.drawText("•", { x: M + 2, y: y - 10.5, size: 10.5, font: regular, color: ACCENT });
        for (const line of lines) {
          ensure(15.2);
          page.drawText(line, { x: M + 14, y: y - 10.5, size: 10.5, font: regular, color: INK });
          y -= 15.2;
        }
        y -= 2;
      }
      y -= 4;
    } else if (b.t === "fields") {
      for (const f of b.items) {
        text(f.label, { font: bold, size: 9, color: SOFT, lead: 12.5 });
        text(f.value, { gap: 5 });
      }
      y -= 2;
    } else {
      const lines = wrap(b.text, regular, 9.5, width - 20);
      const h = lines.length * 13.5 + 14;
      ensure(h);
      page.drawRectangle({ x: M, y: y - h, width, height: h, color: b.tone === "warn" ? WARN_BG : rgb(0.95, 0.95, 0.96) });
      page.drawRectangle({ x: M, y: y - h, width: 2, height: h, color: b.tone === "warn" ? ACCENT : SOFT });
      let ly = y - 7;
      for (const line of lines) { page.drawText(line, { x: M + 12, y: ly - 9.5, size: 9.5, font: regular, color: INK }); ly -= 13.5; }
      y -= h + 10;
    }
  }

  const pages = pdf.getPages();
  const stamp = generatedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  pages.forEach((p, i) => {
    p.drawText(winAnsi(`Gerado pelo Adremai em ${stamp}`), { x: M, y: 30, size: 7.5, font: regular, color: SOFT });
    const label = `${i + 1} / ${pages.length}`;
    p.drawText(label, { x: A4.w - M - regular.widthOfTextAtSize(label, 7.5), y: 30, size: 7.5, font: regular, color: SOFT });
  });
  return pdf.save();
}
