import { describe, expect, it } from "vitest";
import { modelText } from "@/lib/documents/model";
import { ACCEPTANCE_SET, LEGAL_DOCS, LEGAL_ORDER, legalModel } from "@/lib/legal/documents";
import { legalEntity } from "@/lib/legal/entity";

const full = legalEntity({ ADREMAI_LEGAL_NAME: "Adremai Ltda.", ADREMAI_LEGAL_DOCUMENT: "CNPJ 00.000.000/0001-00", ADREMAI_LEGAL_ADDRESS: "São Paulo, SP", ADREMAI_PRIVACY_EMAIL: "privacidade@exemplo.com" });
const pf = legalEntity({ ADREMAI_LEGAL_KIND: "pf", ADREMAI_LEGAL_NAME: "Fulano de Tal", ADREMAI_LEGAL_DOCUMENT: "000.000.000-00", ADREMAI_PRIVACY_EMAIL: "contato@exemplo.com" });

describe("termos do Adremai (D31)", () => {
  it("identificação do controlador vem do ambiente; ausente vira pendência visível, nunca inventada", () => {
    const e = legalEntity({});
    expect(e.complete).toBe(false);
    expect(e.missing.sort()).toEqual(["address", "contact", "document", "name"]);
    expect(modelText(legalModel(LEGAL_DOCS.privacidade, e))).toContain("[razão social a informar]");
    expect(full.complete).toBe(true);
    expect(full.salesReady).toBe(true);
  });

  it("pessoa física: nome e contato nos termos; CPF nunca exibido; não pronto para vender online", () => {
    expect(pf.complete).toBe(true);
    expect(pf.salesReady).toBe(false);
    for (const slug of LEGAL_ORDER) {
      const t = modelText(legalModel(LEGAL_DOCS[slug], pf));
      expect(t).not.toContain("000.000.000-00");
      expect(t).not.toContain("a informar");
    }
    expect(modelText(legalModel(LEGAL_DOCS.privacidade, pf))).toContain("Fulano de Tal, pessoa física responsável pelo Adremai");
  });

  it("privacidade: base da transferência internacional (art. 33, IX) e itens do art. 9º", () => {
    const t = modelText(legalModel(LEGAL_DOCS.privacidade, full));
    expect(t).toContain("art. 33, IX");
    expect(t).toContain("art. 7º, V");
    for (const s of ["Adremai Ltda.", "privacidade@exemplo.com", "Anthropic", "Supabase", "E2B", "30 dias", "2 anos", "ANPD", "treinar modelos"]) expect(t).toContain(s);
    expect(t).not.toMatch(/cofundadora|a Adremai\b/);
  });

  it("termos repassam ao usuário o aviso exigido pelos Termos Comerciais da Anthropic (D.3)", () => {
    expect(modelText(legalModel(LEGAL_DOCS.termos, full))).toMatch(/Afirmações factuais nos resultados não devem ser tomadas como verdadeiras/);
  });

  it("todo documento tem versão no formato aceito pelo banco e entra no conjunto de aceite", () => {
    for (const s of LEGAL_ORDER) expect(LEGAL_DOCS[s].version).toMatch(/^[0-9]+\.[0-9]+$/);
    expect(ACCEPTANCE_SET.map((a) => a.document)).toEqual(LEGAL_ORDER);
  });
});
