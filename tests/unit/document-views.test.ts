import { describe, expect, it } from "vitest";
import { artifactModel, type Block } from "@/lib/documents/model";
import { docOrder, docKindLabel, kindView, relTime, safeHex, safeUrl, shortDate } from "@/lib/documents/views";

const paleta = [
  { nome: "Verde floresta", hex: "#315A49", papel: "primaria", uso: "Botões" },
  { nome: "Papel", hex: "#f7faf8", papel: "fundo", uso: "Fundo" },
  { nome: "Carvão", hex: "#17231e", papel: "texto", uso: "Texto" },
  { nome: "Folha", hex: "#9bc8af", papel: "destaque", uso: "Detalhes" },
  { nome: "Branco", hex: "#ffffff", papel: "superficie", uso: "Cartões" },
  { nome: "Quebrado", hex: "url(javascript:alert(1))", papel: "borda", uso: "x" },
];
const marcaV2 = {
  resumo: "r", conceito: "Calma e confiável.", personalidade: ["calma", "precisa", "próxima"], paleta,
  tipografia: { titulos: "Inter", texto: "Inter", justificativa: "Legível." },
  simbolo: { svg: "<svg/>", descricao: "Um ramo.", significado: "Crescimento." }, aplicacoes: [], restricoes: ["Não distorcer"], diferenciacao: [], alertas: [], limites: "",
};
const marcaV3 = {
  ...marcaV2, como_aplicar: "Brancos levemente esverdeados e carvão profundo dão o tom.",
  tema_escuro: { fundo: "#17231e", texto: "#edf4ef", primaria: "#9bc8af", neutra: "#293a31", superficie: "#202e27", borda: "#35473d" },
  forma: { cantos: "suaves", raio_px: 6, descricao: "Formas gentis." },
};
const swatches = (b: Block[]) => b.filter((x): x is Extract<Block, { t: "swatches" }> => x.t === "swatches");
const base = { id: "a1", version: 1, title: "Identidade visual", summary: "s", status: "valido", simulated: false, createdAt: "2026-10-28T12:00:00.000Z", obsoleteReason: null };

describe("visões dos documentos (D40)", () => {
  it("guia de design: tema claro e escuro em cartões de cor; cor inválida descartada", () => {
    const b = kindView("marca", { saida: marcaV3 })!;
    const [light, dark] = swatches(b);
    expect(light.title).toBe("Tema claro");
    expect(light.items[0]).toEqual({ label: "Fundo", hex: "#f7faf8", note: "Papel" });
    expect(light.items.map((i) => i.hex)).toContain("#315a49");
    expect(light.items.some((i) => i.label === "Borda")).toBe(false);
    expect(dark.title).toBe("Tema escuro");
    expect(dark.items.map((i) => i.label)).toEqual(["Fundo", "Texto", "Primária", "Neutra", "Superfície", "Borda"]);
    // Visão única (área interna): Identidade (conceito primeiro) e depois o Manual (como aplicar).
    expect(b[0]).toEqual({ t: "h", text: "Conceito" });
    expect(b).toContainEqual({ t: "h", text: "Como aplicar a marca" });
    expect(b).toContainEqual({ t: "p", text: "Cantos levemente arredondados, raio de 6px. Formas gentis." });
  });

  it("D47: Identidade de marca e Manual da marca, com missão, promessa e voz das outras entregas", () => {
    const related = {
      missao: { missao: "Ajudar quem vende a saber quanto fica.", o_que_construimos: "Uma calculadora.", para_onde_vamos: "Contas claras." },
      mensagens: { promessa: "Quanto fica de cada venda, em segundos.", pilares: ["Clareza", "Honestidade", "Rapidez"] },
      voz: { atributos: [{ atributo: "Direta", faz: "fala o número", evita: "jargão" }], exemplos: [{ evitar: "Otimize sua receita", preferir: "Veja quanto fica" }], vocabulario_do_publico: [] },
    };
    const id = kindView("identidade", { saida: marcaV3 }, related)!;
    const heads = (x: typeof id) => x.filter((y) => y.t === "h").map((y) => (y as { text: string }).text);
    expect(heads(id)).toEqual(expect.arrayContaining(["Conceito", "Missão", "Promessa", "Paleta", "Tipografia"]));
    expect(heads(id)).not.toContain("Nunca");
    expect(heads(id)).not.toContain("Voz");
    const man = kindView("manual", { saida: marcaV3 }, related)!;
    expect(heads(man)[0]).toBe("Como aplicar a marca");
    expect(heads(man)).toEqual(expect.arrayContaining(["Voz", "Exemplos de escrita", "Pilares da mensagem"]));
    expect(heads(man)).not.toContain("Paleta");
    expect(man).toContainEqual({ t: "list", items: ["Em vez de “Otimize sua receita”, “Veja quanto fica”"] });
    // Sem as entregas relacionadas, os dois continuam legíveis só com a marca.
    expect(kindView("identidade", { saida: marcaV3 })).not.toBeNull();
    expect(kindView("manual", { saida: marcaV3 })).not.toBeNull();
    // Título só com o tipo.
    expect(artifactModel({ ...base, kind: "marca", view: "manual", content: { saida: marcaV3 } }, "Verdal", []).title).toBe("Manual da marca");
  });

  it("marca antiga (sem tema escuro, forma ou como aplicar) continua legível", () => {
    const b = kindView("marca", { saida: marcaV2 })!;
    expect(swatches(b)).toHaveLength(1);
    expect(swatches(b)[0].title).toBeUndefined();
    expect(b[1]).toEqual({ t: "p", text: "Calma e confiável." });
    expect(b.some((x) => x.t === "h" && x.text === "Forma")).toBe(false);
  });

  it("saída fora do formato cai nos blocos gravados", () => {
    expect(kindView("marca", { saida: { paleta: "x" } })).toBeNull();
    expect(kindView("estrategia", { saida: { resumo: "r" } })).toBeNull();
    const m = artifactModel({ ...base, kind: "marca", content: { saida: { foo: 1 }, documento: [{ t: "h", text: "Gravado" }] } }, "Verdal", []);
    expect(m.blocks).toContainEqual({ t: "h", text: "Gravado" });
  });

  it("fontes viram links só com http/https; o resto fica como texto", () => {
    const content = {
      saida: { resumo: "Mercado adjacente.", concorrentes: [{ nome: "Prisync", o_que_oferece: "Monitora preços.", preco_observado: "", brechas: "" }],
        sinais_de_demanda: [{ afirmacao: "Divergência de preço gera reprovação.", tipo: "fato_pesquisado", fontes: ["P1"] }], tendencias: [] },
      fontes: [
        { id: "P1", url: "https://www.prisync.com/precos", domain: "prisync.com", title: "Preços", pageAge: null },
        { id: "P2", url: "javascript:alert(1)", domain: "mal.example", title: "Armadilha", pageAge: null },
        { id: "E1", url: "https://outra.example", domain: "outra.example", title: "De outro agente", pageAge: null },
      ],
    };
    const b = kindView("pesquisa", content)!;
    expect(b.slice(0, 4)).toEqual([{ t: "h", text: "Resumo" }, { t: "p", text: "Mercado adjacente." }, { t: "h", text: "Sinais de mercado" },
      { t: "list", items: ["Divergência de preço gera reprovação."] }]);
    const links = b.find((x) => x.t === "links") as Extract<Block, { t: "links" }>;
    expect(links.items).toEqual([{ label: "Preços (prisync.com)", url: "https://www.prisync.com/precos" }, { label: "Armadilha (mal.example)", url: "" }]);
  });

  it("pesquisa de mercado: lacunas ficam nos dados, fora do documento do cliente", () => {
    const b = kindView("pesquisa", { saida: { resumo: "r", lacunas: [{ descricao: "Sem dado de churn.", pergunta: "Qual o churn?" }], hipoteses: [] } })!;
    expect(JSON.stringify(b)).not.toContain("O que a pesquisa não encontrou");
    expect(JSON.stringify(b)).not.toContain("Qual o churn?");
  });

  it("blocos gravados: a lista de fontes vira links verificados", () => {
    const m = artifactModel({ ...base, kind: "estrategia", content: {
      documento: [{ t: "h", text: "Tese" }, { t: "p", text: "x" }, { t: "h", text: "Fontes consultadas" }, { t: "list", items: ["E1. a"] }],
      fontes: [{ id: "E1", url: "https://fonte.example/a", domain: "fonte.example", title: "A", pageAge: "1 out 2026" }] } }, "Verdal", []);
    expect(m.blocks).toContainEqual({ t: "links", items: [{ label: "A (fonte.example), 1 out 2026", url: "https://fonte.example/a" }] });
    expect(m.title).toBe("Estratégia");
    expect(m.kindLabel).toBe("Estratégia");
  });

  it("perfil e missão; destino só com URL válida", () => {
    const p = kindView("perfil", { saida: { o_que_e: "Serviço de IA.", objetivo: "Validar.", para_quem: "Lojas.", ofertas: ["Checagem"], voz: ["prática", "clara"], destino: null } })!;
    expect(p).toContainEqual({ t: "p", text: "Prática, clara." });
    expect(p.some((x) => x.t === "links")).toBe(false);
    const q = kindView("perfil", { saida: { o_que_e: "x", destino: "javascript:x" } })!;
    expect(q.some((x) => x.t === "h" && x.text === "Destino")).toBe(false);
    const mi = kindView("missao", { saida: { missao: "M.", o_que_construimos: "C.", para_onde_vamos: "P." } })!;
    expect(mi.filter((x) => x.t === "h").map((x) => (x as { text: string }).text)).toEqual(["Missão", "O que estamos construindo", "Para onde vamos"]);
  });

  it("títulos, ordem, datas e validadores", () => {
    // Fundador, 27/11/2026: títulos sem o nome da empresa.
    expect(docKindLabel("perfil")).toBe("Perfil da empresa");
    expect(docKindLabel("identidade")).toBe("Identidade de marca");
    expect(docKindLabel("pesquisa")).toBe("Pesquisa de mercado");
    expect(["nome", "roadmap", "marca", "perfil"].sort((a, b) => docOrder(a) - docOrder(b))).toEqual(["roadmap", "perfil", "marca", "nome"]);
    const now = new Date("2026-11-02T15:00:00Z");
    expect(relTime("2026-11-02T03:30:00Z", now)).toBe("hoje");
    expect(relTime("2026-11-01T12:00:00Z", now)).toBe("ontem");
    expect(relTime("2026-10-29T12:00:00Z", now)).toBe("há 4 dias");
    expect(relTime("2026-08-20T12:00:00Z", now)).toBe("há 2 meses");
    expect(shortDate("2026-10-28T12:00:00Z")).toBe("28 OUT 2026");
    expect(safeHex("#ABCDEF")).toBe("#abcdef");
    expect(safeHex("red")).toBeNull();
    expect(safeUrl("http://a.example/x")).toBe("http://a.example/x");
    expect(safeUrl("data:text/html,x")).toBeNull();
  });
});
