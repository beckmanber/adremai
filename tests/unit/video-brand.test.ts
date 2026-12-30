import { describe, expect, it } from "vitest";
import { MarcaRead, type MarcaReadT } from "@/lib/agents/creation/contracts/marca";
import { brandHash, videoBrandFrom } from "@/lib/video/brand";
import raw from "../fixtures/video/marca-ficticia.json";

const marca = (): MarcaReadT => MarcaRead.parse(structuredClone(raw));
const company = { nome: "Fluxa", siteUrl: "https://fluxa.adremai.site" };

describe("videoBrandFrom", () => {
  it("usa as cores por papel da marca aceita, em minúsculas", () => {
    const b = videoBrandFrom(marca(), company);
    expect(b.cores.primaria).toBe("#0e5a5a");
    expect(b.cores.destaque).toBe("#e8674a");
    expect(b.cores.fundo).toBe("#f4f6f5");
    expect(b.fonteTitulo).toBe("Space Grotesk");
    expect(b.fonteTexto).toBe("IBM Plex Sans");
    expect(b.raioPx).toBe(8);
    expect(b.nome).toBe("Fluxa");
    expect(b.cores.escuro).toEqual({ fundo: "#0f1414", texto: "#eef2f1" });
  });

  it("cai em papéis existentes quando faltam destaque, texto suave e tema escuro", () => {
    const m = marca();
    m.paleta = m.paleta.filter((c) => c.papel !== "destaque" && c.papel !== "texto_suave");
    delete m.tema_escuro;
    const b = videoBrandFrom(m, company);
    expect(b.cores.destaque).toBe(b.cores.primaria);
    expect(b.cores.suave).toBe(b.cores.texto);
    expect(b.cores.escuro).toBeUndefined();
  });

  it("recusa símbolo com script", () => {
    const m = marca();
    m.simbolo.svg = '<svg viewBox="0 0 10 10"><script>alert(1)</script><path d="M0 0L10 10"/></svg>';
    expect(() => videoBrandFrom(m, company)).toThrow();
  });

  it("brandHash é estável e muda quando uma cor muda", () => {
    const a = brandHash(videoBrandFrom(marca(), company));
    expect(brandHash(videoBrandFrom(marca(), company))).toBe(a);
    const m = marca();
    m.paleta[0].hex = "#0E5A5B";
    expect(brandHash(videoBrandFrom(m, company))).not.toBe(a);
  });
});
