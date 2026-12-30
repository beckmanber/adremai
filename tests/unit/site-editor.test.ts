import { describe, expect, it } from "vitest";
import { marcaContract } from "@/lib/agents/creation/contracts/marca";
import { siteContract, toDesign } from "@/lib/agents/creation/contracts/site";
import { textosContract } from "@/lib/agents/creation/contracts/textos";
import { ILLUSTRATIVE_SEAL, type DesignV1 } from "@/lib/design/contract";
import { applySiteEdit, editableContent } from "@/lib/site/editor";
import { annotate } from "@/lib/site/editable-preview";
import type { MarkupNode } from "@/lib/design/contract";

// Editor do site (fundador, 27/11/2026): textos e ordem das seções sobre a árvore do design, com as mesmas
// validações do design gerado. Nada de HTML, atributo ou estrutura muda.

function design(): DesignV1 {
  const base = { companyName: "Quórum", dataClass: "sintetica", decisions: {}, deliverables: {}, sources: [], today: "2026-11-27" };
  const marca = marcaContract.simulated(base, []);
  const input = { ...base, deliverables: { marca, voz_textos: textosContract.simulated(base, []) } };
  const built = toDesign(siteContract.simulated(input, []), marca);
  if (!built.ok) throw new Error(built.error);
  return built.design;
}

describe("editor do site", () => {
  it("lista as seções da página inicial com os textos, na ordem, com o título como rótulo", () => {
    const s = editableContent(design());
    expect(s.length).toBeGreaterThan(2);
    expect(s.every((x) => /^[a-z][a-z0-9-]*$/.test(x.id))).toBe(true);
    expect(s.flatMap((x) => x.fields).every((f) => f.text.trim().length > 0 && f.path.startsWith(""))).toBe(true);
    expect(s[0].fields.some((f) => f.tag === "h1")).toBe(true);
  });

  it("troca o texto do caminho e reordena só as seções; a versão de base não muda", () => {
    const d = design();
    const s = editableContent(d);
    const h1 = s[0].fields.find((f) => f.tag === "h1")!;
    const order = [s[0].id, s[2].id, s[1].id, ...s.slice(3).map((x) => x.id)];
    const r = applySiteEdit(d, { order, ops: [{ op: "texto", node: h1.path, text: "Quanto fica de cada venda" }] }, { email: null });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.changed).toBe(2);
    const after = editableContent(r.design);
    expect(after.map((x) => x.id)).toEqual(order);
    expect(after.find((x) => x.id === s[0].id)!.fields.find((f) => f.path === h1.path)!.text).toBe("Quanto fica de cada venda");
    // A apresentação (título principal) não sai do topo.
    expect(s[0].fixed).toBe(true);
    expect(applySiteEdit(d, { order: [s[1].id, s[0].id, ...s.slice(2).map((x) => x.id)] }, { email: null }).ok).toBe(false);
    expect(editableContent(d)[0].fields.find((f) => f.path === h1.path)!.text).toBe(h1.text);
  });

  it("texto com marcação continua texto (o runtime escapa) e caracteres de controle saem", () => {
    const d = design();
    const p = editableContent(d)[0].fields[0];
    const r = applySiteEdit(d, { order: editableContent(d).map((x) => x.id), ops: [{ op: "texto", node: p.path, text: "<script>alert(1)</script>\u0007 ok" }] }, { email: null });
    expect(r.ok).toBe(true);
    if (r.ok) expect(editableContent(r.design)[0].fields[0].text).toBe("<script>alert(1)</script> ok");
  });

  it("recusa ordem que não confere, caminho inexistente, texto vazio e texto longo demais", () => {
    const d = design();
    const ids = editableContent(d).map((x) => x.id);
    const f = editableContent(d)[0].fields[0];
    expect(applySiteEdit(d, { order: ids.slice(1) }, { email: null }).ok).toBe(false);
    expect(applySiteEdit(d, { order: [...ids.slice(1), "outra"] }, { email: null }).ok).toBe(false);
    expect(applySiteEdit(d, { order: ids, ops: [{ op: "texto", node: `${ids[0]}.99.0`, text: "x" }] }, { email: null }).ok).toBe(false);
    expect(applySiteEdit(d, { order: ids, ops: [{ op: "texto", node: f.path, text: "   " }] }, { email: null }).ok).toBe(false);
    expect(applySiteEdit(d, { order: ids, ops: [{ op: "texto", node: f.path, text: "a".repeat(2_001) }] }, { email: null }).ok).toBe(false);
  });

  it("seção com dados de exemplo não pode perder o selo “Dados ilustrativos”", () => {
    const d = design();
    const sections = editableContent(d);
    const ill = sections.find((s) => d.ilustrativo.includes(s.id) && s.fields.some((f) => f.text.includes(ILLUSTRATIVE_SEAL)));
    if (!ill) return; // o design simulado desta marca não tem seção ilustrativa
    const seal = ill.fields.find((f) => f.text.includes(ILLUSTRATIVE_SEAL))!;
    const r = applySiteEdit(d, { order: sections.map((x) => x.id), ops: [{ op: "texto", node: seal.path, text: "Números reais" }] }, { email: null });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(" ")).toContain("Dados ilustrativos");
  });

  it("a prévia editável marca exatamente os campos e as seções que o editor do servidor aceita", () => {
    const d = design();
    const marked: string[] = [];
    const sections: string[] = [];
    const walk = (ns?: MarkupNode[]) => ns?.forEach((n) => {
      if ("slot" in n) return;
      if (n.attrs?.["data-field"]) marked.push(n.attrs["data-field"]);
      if (n.attrs?.["data-section"]) sections.push(n.attrs["data-section"]);
      walk(n.children);
    });
    walk(annotate(d.home));
    const s = editableContent(d);
    expect(marked.sort()).toEqual(s.flatMap((x) => x.fields.map((f) => f.path)).sort());
    expect(sections).toEqual(s.map((x) => x.id));
  });
});

describe("editor do site: seções, blocos, formatação e links", () => {
  const ids = (d: DesignV1) => editableContent(d).map((x) => x.id);
  const anchors = (nodes: MarkupNode[] | undefined, out: string[] = []): string[] => {
    for (const n of nodes ?? []) if (!("slot" in n)) { if (n.tag === "a" && n.attrs?.href?.startsWith("#")) out.push(n.attrs.href); anchors(n.children, out); }
    return out;
  };

  it("exclui uma seção, tira do menu os links para ela e não deixa excluir a apresentação", () => {
    const d = design();
    const s = editableContent(d);
    const victim = s.find((x) => !x.fixed && anchors([...d.chrome.header, ...d.home]).includes(`#${x.id}`)) ?? s[1];
    const r = applySiteEdit(d, { order: ids(d).filter((x) => x !== victim.id), ops: [{ op: "excluir", node: victim.id }] }, { email: null });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(ids(r.design)).not.toContain(victim.id);
    expect(anchors([...r.design.chrome.header, ...r.design.chrome.footer, ...r.design.home])).not.toContain(`#${victim.id}`);
    const hero = applySiteEdit(d, { order: ids(d), ops: [{ op: "excluir", node: s[0].id }] }, { email: null });
    expect(hero.ok).toBe(false);
  });

  it("duplica uma seção com nome novo e uma cópia com texto editado pela chave da cópia", () => {
    const d = design();
    const s = editableContent(d);
    const src = s.find((x) => !x.fixed && x.fields.length > 0)!;
    const f = src.fields[0];
    const order = ids(d).flatMap((x) => (x === src.id ? [x, "n1"] : [x]));
    const r = applySiteEdit(d, { order, ops: [{ op: "duplicar", node: src.id, novo: "n1", id: `${src.id}-copia` }, { op: "texto", node: `n1>${f.path}`, text: "Texto só da cópia" }] }, { email: null });
    if (r.ok) {
      const after = editableContent(r.design);
      expect(after.map((x) => x.id)).toContain(`${src.id}-copia`);
      expect(after.find((x) => x.id === `${src.id}-copia`)!.fields.some((x) => x.text === "Texto só da cópia")).toBe(true);
      expect(after.find((x) => x.id === src.id)!.fields[0].text).toBe(f.text);
    } else {
      // Só a regra de grade de cartões iguais pode recusar uma cópia de seção.
      expect(r.problems.join(" ")).toContain("grade de cartões");
    }
    expect(applySiteEdit(d, { order, ops: [{ op: "duplicar", node: src.id, novo: "n1", id: s[0].id }] }, { email: null }).ok).toBe(false);
  });

  it("duplica e exclui um bloco dentro da seção", () => {
    const d = design();
    const f = editableContent(d)[1].fields[0];
    const dup = applySiteEdit(d, { order: ids(d), ops: [{ op: "duplicar", node: f.path, novo: "n1" }] }, { email: null });
    expect(dup.ok).toBe(true);
    if (dup.ok) expect(editableContent(dup.design)[1].fields.filter((x) => x.text === f.text).length).toBe(2);
    const del = applySiteEdit(d, { order: ids(d), ops: [{ op: "excluir", node: f.path }] }, { email: null });
    if (del.ok) expect(editableContent(del.design)[1].fields.some((x) => x.path === f.path && x.text === f.text)).toBe(false);
  });

  it("seção de texto nova só vai ao ar com título e texto escritos", () => {
    const d = design();
    const order = [...ids(d), "n1"];
    const op = { op: "nova_secao" as const, novo: "n1", id: "nova-secao" };
    const raw = applySiteEdit(d, { order, ops: [op] }, { email: null });
    expect(raw.ok).toBe(false);
    if (!raw.ok) expect(raw.problems.join(" ")).toContain("seção nova");
    const r = applySiteEdit(d, { order, ops: [op, { op: "texto", node: "n1.0.0", text: "Como cobramos" }, { op: "texto", node: "n1.0.1", text: "Plano único, sem fidelidade." }] }, { email: null });
    expect(r.ok).toBe(true);
    if (r.ok) expect(editableContent(r.design).at(-1)!.fields.map((x) => x.text)).toEqual(["Como cobramos", "Plano único, sem fidelidade."]);
  });

  it("formatação vira classes fechadas com as regras do editor uma vez só, e volta ao padrão", () => {
    const d = design();
    const f = editableContent(d)[1].fields[0];
    const r = applySiteEdit(d, { order: ids(d), ops: [{ op: "estilo", node: f.path, estilo: { alinhar: "centro", tamanho: "maior", negrito: true, italico: true } }] }, { email: null });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.design.css.split("editor do titular").length).toBe(2);
    const again = applySiteEdit(r.design, { order: ids(d), ops: [{ op: "estilo", node: f.path, estilo: {} }] }, { email: null });
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.design.css.split("editor do titular").length).toBe(2);
  });

  it("link só para destino permitido: seção que existe ou página do site", () => {
    const d = design();
    const link = (() => { const out: string[] = []; const w = (ns: MarkupNode[] | undefined, b: string) => ns?.forEach((n, i) => { if ("slot" in n) return; if (n.tag === "a") out.push(`${b}.${i}`); w(n.children, `${b}.${i}`); }); for (const s of d.home) if (!("slot" in s) && s.id) w(s.children, s.id); return out[0]; })();
    if (!link) return;
    const to = (href: string) => applySiteEdit(d, { order: ids(d), ops: [{ op: "link", node: link, href }] }, { email: null }).ok;
    expect(to(`#${ids(d).at(-1)}`)).toBe(true);
    expect(to("/contato")).toBe(true);
    expect(to("#nao-existe")).toBe(false);
    expect(to("https://exemplo.com")).toBe(false);
    expect(to("javascript:alert(1)")).toBe(false);
  });
});

describe("editor do site: negrito e itálico em parte do texto", () => {
  const ids = (d: DesignV1) => editableContent(d).map((x) => x.id);
  const nodeAt = (d: DesignV1, path: string) => {
    const [id, ...idx] = path.split(".");
    let n = d.home.find((x) => !("slot" in x) && x.id === id) as Exclude<MarkupNode, { slot: string }>;
    for (const i of idx) n = n.children![Number(i)] as typeof n;
    return n;
  };

  it("grava só o trecho em negrito, continua um campo só e volta a texto simples", () => {
    const d = design();
    const f = editableContent(d)[1].fields.find((x) => x.tag === "p") ?? editableContent(d)[1].fields[0];
    const runs = [{ text: "Quanto fica " }, { text: "de cada venda", negrito: true }, { text: " no fim" }, { text: " do mês", negrito: true, italico: true }];
    const r = applySiteEdit(d, { order: ids(d), ops: [{ op: "trechos", node: f.path, runs }] }, { email: null });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const n = nodeAt(r.design, f.path);
    expect(n.text).toBeUndefined();
    expect(n.children).toEqual([{ tag: "span", text: "Quanto fica " }, { tag: "strong", text: "de cada venda" }, { tag: "span", text: " no fim" }, { tag: "strong", children: [{ tag: "em", text: " do mês" }] }]);
    // O parágrafo com trechos é um campo só, na prévia editável e no servidor.
    const after = editableContent(r.design)[1].fields;
    expect(after.find((x) => x.path === f.path)!.text).toBe("Quanto fica de cada venda no fim do mês");
    expect(after.some((x) => x.path.startsWith(`${f.path}.`))).toBe(false);
    const marked: string[] = [];
    const walk = (ns?: MarkupNode[]) => ns?.forEach((x) => { if ("slot" in x) return; if (x.attrs?.["data-field"]) marked.push(x.attrs["data-field"]); walk(x.children); });
    walk(annotate(r.design.home));
    expect(marked.sort()).toEqual(editableContent(r.design).flatMap((x) => x.fields.map((y) => y.path)).sort());
    // Formatar o texto todo continua valendo num parágrafo com trechos.
    expect(applySiteEdit(r.design, { order: ids(d), ops: [{ op: "estilo", node: f.path, estilo: { alinhar: "centro" } }] }, { email: null }).ok).toBe(true);
    // Tirar o negrito de tudo volta a texto simples.
    const back = applySiteEdit(r.design, { order: ids(d), ops: [{ op: "trechos", node: f.path, runs: [{ text: "Quanto fica de cada venda" }] }] }, { email: null });
    expect(back.ok).toBe(true);
    if (back.ok) { expect(nodeAt(back.design, f.path).text).toBe("Quanto fica de cada venda"); expect(nodeAt(back.design, f.path).children).toBeUndefined(); }
  });

  it("trecho continua texto (marcação escapada), recusa vazio, longo e nó que não é texto", () => {
    const d = design();
    const s = editableContent(d)[1];
    const f = s.fields[0];
    const op = (node: string, runs: { text: string; negrito?: boolean }[]) => applySiteEdit(d, { order: ids(d), ops: [{ op: "trechos", node, runs }] }, { email: null });
    const x = op(f.path, [{ text: "<img src=x>", negrito: true }, { text: " ok" }]);
    expect(x.ok).toBe(true);
    if (x.ok) expect(JSON.stringify(nodeAt(x.design, f.path).children)).toContain("<img src=x>");
    expect(op(f.path, [{ text: "   ", negrito: true }]).ok).toBe(false);
    expect(op(f.path, [{ text: "a".repeat(1_500), negrito: true }, { text: "b".repeat(600) }]).ok).toBe(false);
    expect(op(s.id, [{ text: "seção inteira", negrito: true }]).ok).toBe(false);
  });
});
