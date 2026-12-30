import { describe, expect, it } from "vitest";
import { MockModelProvider } from "@/lib/ai/mock-provider";
import { ANTHROPIC_TARIFFS } from "@/lib/ai/providers";
import type { ModelProvider, ModelRequest, ModelResult, ResearchTrace } from "@/lib/ai/types";
import { TariffBook } from "@/lib/billing/tariffs";
import { buildCreationAgents, CREATION_AGENTS, creationPromptHash, maxCallsOf, researchPrompt } from "@/lib/agents/creation/agents";
import type { CreationInput } from "@/lib/agents/creation/contract";
import { marcaContract } from "@/lib/agents/creation/contracts/marca";
import { applySiteRepair, siteContract } from "@/lib/agents/creation/contracts/site";
import { textosContract, type TextosT, unsafeAcquisitionText } from "@/lib/agents/creation/contracts/textos";
import { creationEconomy } from "@/lib/agents/creation/economy";
import { creationEconomyFromEnv } from "@/lib/config";
import { runCreationAgent } from "@/lib/agents/creation/runner";
import type { Source } from "@/lib/agents/creation/sources";
import type { ControlDb } from "@/lib/control/db";

// Economias do onboarding, fase 1 (27/11/2026): pesquisa em comum, retentativa parcial e correção
// pontual. Cada uma desliga sozinha e volta à versão anterior; os critérios não mudam.

const TARIFFS = new TariffBook(ANTHROPIC_TARIFFS);
const OFF = { pesquisaComum: false, retentativaParcial: false, correcaoPontual: false, requisitos: false, haiku: [], esforcoMedio: [] };
/** Só a fase 1 ligada (como em 27/11/2026). */
const ON = { ...OFF, pesquisaComum: true, retentativaParcial: true, correcaoPontual: true };
/** Fase 1 + critérios no prompt, sem Haiku e sem esforço médio. */
const REQ = { ...ON, requisitos: true };
/** Padrão desde 28/11/2026 (aprovado pelo fundador no teste real): tudo ligado. */
const DEFAULT = { ...REQ, haiku: ["criador_nomes", "designer_marca", "redator", "critica"], esforcoMedio: ["estrategista", "pesquisador_mercado", "criador_nomes", "designer_marca", "redator", "diretor_site"] };

/** Hashes das versões anteriores (calculados no commit 9b74ee4, antes das economias). */
const BEFORE = {
  estrategista: ["0.2.1", "2f1a22e467398cae2a0f930c80fd0d5ff8aa58d014685f86426dd621bc002dd0"],
  pesquisador_mercado: ["0.2.1", "b1f5452078bbd214a4df2609f5920e437c96ce4a00ad97ecdf5b8b17b08d2035"],
  criador_nomes: ["0.2.1", "4d886be072d9101f3727ad2619be6cc4f4f8f117ddd5280f646d6ce1a5a20402"],
  designer_marca: ["0.4.2", "60c4b7c6cbe290d3d73326be748dbf4c27a0a718552e042c67b797e084fe99fd"],
  redator: ["0.3.1", "98fb37fc50979515e0c1d58b49a1e7a1671e9dc3713b8976e6d723dd74c73f6e"],
  diretor_site: ["0.2.6", "43dd5c07ff4f373958a0601b50836f7c6b3777b9b939028f15ab6c9bb09788e0"],
} as const;

describe("chaves das economias", () => {
  it("ligadas por padrão; CREATION_ECONOMIA=0 desliga todas; cada uma desliga sozinha", () => {
    expect(creationEconomy({})).toEqual(DEFAULT);
    expect(creationEconomy({ CREATION_ECONOMIA: "0" })).toEqual(OFF);
    expect(creationEconomy({ CREATION_ECONOMIA: "0", CREATION_ECONOMIA_HAIKU: "1", CREATION_ECONOMIA_ESFORCO_MEDIO: "1" })).toEqual(OFF);
    expect(creationEconomy({ CREATION_ECONOMIA_PESQUISA_COMUM: "0" })).toEqual({ ...DEFAULT, pesquisaComum: false });
    expect(creationEconomy({ CREATION_ECONOMIA_RETENTATIVA_PARCIAL: "0" })).toEqual({ ...DEFAULT, retentativaParcial: false });
    expect(creationEconomy({ CREATION_ECONOMIA_CORRECAO_PONTUAL: "0" })).toEqual({ ...DEFAULT, correcaoPontual: false });
    expect(creationEconomy({ CREATION_ECONOMIA_REQUISITOS: "0", CREATION_ECONOMIA_HAIKU: "0", CREATION_ECONOMIA_ESFORCO_MEDIO: "0" })).toEqual(ON);
    expect(creationEconomy({ CREATION_ECONOMIA_HAIKU: "0", CREATION_ECONOMIA_ESFORCO_MEDIO: "0" })).toEqual(REQ);
  });

  it("desligadas: os seis agentes voltam exatamente às versões e aos hashes anteriores", () => {
    const off = buildCreationAgents(OFF);
    for (const [id, [version, hash]] of Object.entries(BEFORE)) {
      const a = off[id as keyof typeof off];
      expect(a.version, id).toBe(version);
      expect(creationPromptHash(a), id).toBe(hash);
    }
    expect(off.pesquisador_mercado).toMatchObject({ rounds: 2, research: { maxSearches: 8, maxFetches: 4 } });
    expect(off.pesquisador_mercado.inheritResearch).toBeUndefined();
    expect(off.redator.partialRetry).toBeUndefined();
    expect(off.diretor_site.pointRepair).toBeUndefined();
  });

  it("ligadas: versões novas só nos três agentes alterados, com hash novo; os demais não mudam", () => {
    const on = buildCreationAgents(ON);
    expect(on.pesquisador_mercado).toMatchObject({ version: "0.3.0", rounds: 2, research: { maxSearches: 8, maxFetches: 4 }, inheritResearch: true });
    expect(on.redator).toMatchObject({ version: "0.3.2", partialRetry: true });
    expect(on.diretor_site).toMatchObject({ version: "0.2.7", pointRepair: true });
    for (const id of ["pesquisador_mercado", "redator", "diretor_site"] as const) expect(creationPromptHash(on[id])).not.toBe(BEFORE[id][1]);
    for (const id of ["estrategista", "criador_nomes", "designer_marca"] as const) expect(creationPromptHash(on[id])).toBe(BEFORE[id][1]);
    // Limites de chamadas: a pesquisa em comum não aumenta; a correção pontual é uma chamada contada a mais.
    expect(maxCallsOf(on.pesquisador_mercado)).toBe(maxCallsOf(buildCreationAgents(OFF).pesquisador_mercado));
    expect(maxCallsOf(on.diretor_site)).toBe(maxCallsOf(buildCreationAgents(OFF).diretor_site) + 1);
    // As instruções da correção são cobertas pelo hash de liberação.
    expect(on.diretor_site.extraPrompts).toContain(siteContract.repair!.instruction);
  });

  it("o módulo carregado segue as variáveis de ambiente do processo (padrão: ligadas)", () => {
    const e = creationEconomyFromEnv();
    expect(CREATION_AGENTS.pesquisador_mercado.version.split("+")[0]).toBe(e.pesquisaComum ? "0.3.0" : "0.2.1");
    expect(CREATION_AGENTS.criador_nomes.version.includes("+req")).toBe(e.requisitos);
  });
});

// --- Executor ----------------------------------------------------------------------------------

class Db implements ControlDb {
  calls: string[] = [];
  async rpc<T>(fn: string): Promise<T> {
    this.calls.push(fn);
    if (fn === "authorize_step") return { allowed: true } as T;
    if (fn === "budget_headroom") return "1000000000" as T;
    if (fn === "reserve_budget_live") return { status: "reserved", reservation_id: `r${this.calls.length}` } as T;
    if (fn === "settle_reservation") return { overrun: false } as T;
    return {} as T;
  }
}
const ctx = { tenantId: "t", runId: "r", workerId: "w" };
const hit = (i: number) => ({ url: `https://site${i}.exemplo.com.br/p`, title: `S${i}`, pageAge: "2026", retrievedAt: null, via: "busca" as const });

/** Provedor falso: pesquisa com fontes de domínios distintos; síntese decidida pelo teste a partir do pedido. */
class Fake implements ModelProvider {
  readonly id = "anthropic";
  readonly live = true;
  reqs: ModelRequest[] = [];
  constructor(private synth: (req: ModelRequest, n: number) => string, private hitsPerRound = 6) {}
  async generate(req: ModelRequest): Promise<ModelResult> {
    this.reqs.push(req);
    const usage = { inputTokens: 1000, cachedInputTokens: 0, outputTokens: 200, webSearches: req.research ? 3 : 0 };
    if (req.research) {
      const n = this.reqs.length;
      const research: ResearchTrace = { paused: false, assistantContent: [], queries: [`consulta ${n}`], fetchedUrls: [],
        hits: Array.from({ length: this.hitsPerRound }, (_, k) => hit(n * 100 + k)), toolErrors: [], webSearchRequests: 3, webFetchRequests: 0, segments: [] };
      return { text: "notas", toolCalls: [], usage, finishReason: "stop", research };
    }
    return { text: this.synth(req, this.reqs.filter((r) => !r.research).length), toolCalls: [], usage, finishReason: "stop" };
  }
}
const synthReqs = (p: Fake) => p.reqs.filter((q) => !q.research);
const run = (p: Fake, def: Parameters<typeof runCreationAgent>[2], input: CreationInput) => {
  const db = new Db();
  const gateway = { db, mode: "real" as const, providers: { anthropic: p }, mock: new MockModelProvider(), tariffs: TARIFFS };
  return runCreationAgent({ db, gateway }, ctx, def, input, { gates: { read: "agent.context.read", record: "agent.analysis.record" }, capMicros: 3_000_000n });
};
const src = (id: string): Source => ({ id, url: `https://f${id.toLowerCase()}.exemplo.com.br/x`, domain: `f${id.toLowerCase()}.exemplo.com.br`, title: `Fonte ${id}`,
  pageAge: "2026", retrievedAt: null, via: "busca", evidence: ["trecho"] });
const base: CreationInput = { companyName: "Quórum", dataClass: "sintetica", decisions: { nome: "Quórum" }, deliverables: {}, sources: [], today: "2026-11-27" };

describe("pesquisa em comum (pesquisador_mercado 0.3.0)", () => {
  const input = { ...base, deliverables: { estrategia: { tese: "x" } }, sources: [src("E1"), src("E2")] };
  it("o pedido de pesquisa leva as fontes do estrategista, como dado, e pede para não repetir", () => {
    const prompt = researchPrompt(buildCreationAgents(ON).pesquisador_mercado, input, 0, "");
    expect(prompt).toContain("Fonte E1");
    expect(prompt).toContain("Não repita essas buscas");
    expect(researchPrompt(buildCreationAgents(OFF).pesquisador_mercado, input, 0, "")).not.toContain("Fonte E1");
  });
  it("primeira rodada já com o mínimo de fontes e domínios (10 de 6): para nela", async () => {
    const p = new Fake(() => "não é json", 12);
    await run(p, buildCreationAgents(ON).pesquisador_mercado, input);
    expect(p.reqs.filter((q) => q.research)).toHaveLength(1);
  });
  it("primeira rodada abaixo do mínimo: faz a segunda, como antes (pior caso igual ao da 0.2.1)", async () => {
    const p = new Fake(() => "não é json", 6);
    await run(p, buildCreationAgents(ON).pesquisador_mercado, input);
    expect(p.reqs.filter((q) => q.research)).toHaveLength(2);
  });
  it("desligada: sempre 2 rodadas, mesmo com fontes de sobra", async () => {
    const p = new Fake(() => "não é json", 12);
    await run(p, buildCreationAgents(OFF).pesquisador_mercado, input);
    expect(p.reqs.filter((q) => q.research)).toHaveLength(2);
  });
  it("sem fontes herdadas (estratégia ausente): não para cedo", async () => {
    const p = new Fake(() => "não é json", 12);
    await run(p, buildCreationAgents(ON).pesquisador_mercado, { ...input, sources: [] });
    expect(p.reqs.filter((q) => q.research)).toHaveLength(2);
  });
});

describe("retentativa parcial (redator 0.3.2)", () => {
  /** Textos válidos citando as fontes desta pesquisa (T1). */
  const good = (): TextosT => {
    const o = JSON.parse(JSON.stringify(textosContract.simulated(base, [src("T1")])).replaceAll("[Simulação] ", "")) as TextosT;
    return o;
  };
  const partOf = (req: ModelRequest) => (req.prompt.includes("todos os textos do site") ? "site" : req.prompt.includes("plano de aquisição") ? "aquisicao" : "voz");
  const pick = (o: TextosT, part: string) => {
    const keys = textosContract.parts!.find((x) => x.id === part)!.keys as (keyof TextosT)[];
    return JSON.stringify(Object.fromEntries(keys.map((k) => [k, o[k]])));
  };
  /** Na primeira tentativa, o site traz prova inventada; nas seguintes, vem certo. */
  const fakeOnFirstSite = (o: TextosT) => (req: ModelRequest) => {
    const part = partOf(req);
    const first = !req.prompt.includes("foi reprovada nestes critérios");
    if (part === "site" && first) return pick({ ...o, site: { ...o.site, hero: { ...o.site.hero, subtitulo: "Milhares de clientes satisfeitos." } } }, part);
    return pick(o, part);
  };

  it("reprovado só no site: refaz só a parte do site e mantém voz e aquisição", async () => {
    const p = new Fake(fakeOnFirstSite(good()));
    const res = await run(p, buildCreationAgents(ON).redator, base);
    expect(res.attemptFailures?.[0]?.[0]).toMatch(/^sem_prova_inventada/);
    expect(res.status).toBe("concluida");
    expect(synthReqs(p).map(partOf)).toEqual(["voz", "site", "aquisicao", "site"]);
    expect(res.partsRedone).toEqual([["site"]]);
    expect((res.output as TextosT).site.hero.subtitulo).not.toContain("Milhares");
  });

  it("desligada: refaz as três partes, como antes", async () => {
    const p = new Fake(fakeOnFirstSite(good()));
    const res = await run(p, buildCreationAgents(OFF).redator, base);
    expect(res.status).toBe("concluida");
    expect(synthReqs(p).map(partOf)).toEqual(["voz", "site", "aquisicao", "voz", "site", "aquisicao"]);
    expect(res.partsRedone).toBeUndefined();
  });

  it("prova inventada na missão refaz a parte voz (onde está a missão)", () => {
    const o = good();
    const g = { input: base, registry: [src("T1")], research: { queries: [], searches: 0, fetches: 0, toolErrors: [] }, simulated: false };
    expect(textosContract.retryParts!({ ...o, missao: { ...o.missao, missao: "Somos o número 1 do Brasil." } }, ["sem_prova_inventada"], g)).toEqual(["voz"]);
    expect(textosContract.retryParts!(o, ["aquisicao_sem_acao_proibida"], g)).toEqual(["aquisicao"]);
  });

  it("critério que o contrato não sabe localizar refaz todas as partes", () => {
    const g = { input: base, registry: [src("T1")], research: { queries: [], searches: 0, fetches: 0, toolErrors: [] }, simulated: false };
    expect(textosContract.retryParts!(good(), ["fontes_existem"], g)).toBeNull();
    expect(textosContract.retryParts!(good(), ["aquisicao_sem_acao_proibida", "numeros_com_fonte"], g)).toBeNull();
  });
});

describe("correção pontual (diretor_site 0.2.7)", () => {
  const marca = marcaContract.simulated(base, []);
  const input = { ...base, deliverables: { marca, voz_textos: textosContract.simulated(base, []) } };
  const site = siteContract.simulated(input, []);
  const BAD = ".x{color:var(--cor-roxo)}";
  const broken = { ...site, site: { ...site.site, css: site.site.css + BAD } };
  const fix = JSON.stringify({ edicoes: [{ campo: "css", trecho_atual: BAD, novo_trecho: "" }], resumo: "variável trocada" });
  const isRepair = (req: ModelRequest) => req.prompt.includes("Correção pontual");

  it("aplica edições exatas e recusa trecho ausente, repetido ou lista vazia", () => {
    expect(applySiteRepair(broken, JSON.parse(fix))?.site.css).toBe(site.site.css);
    expect(applySiteRepair(broken, { edicoes: [{ campo: "css", trecho_atual: "não existe", novo_trecho: "" }], resumo: "" })).toBeNull();
    const twice = { ...broken, site: { ...broken.site, css: broken.site.css + BAD } };
    expect(applySiteRepair(twice, JSON.parse(fix))).toBeNull();
    expect(applySiteRepair(broken, { edicoes: [], resumo: "" })).toBeNull();
    expect(applySiteRepair(broken, { edicoes: [{ campo: "plano", trecho_atual: "a", novo_trecho: "b" }], resumo: "" })).toBeNull();
  });

  it("reprovado por critério: corrige com uma chamada de edições, sem refazer o site", async () => {
    const p = new Fake((req) => (isRepair(req) ? fix : JSON.stringify(broken)));
    const res = await run(p, buildCreationAgents(ON).diretor_site, input);
    expect(res.attemptFailures?.[0]?.join(" ")).toContain("variaveis_da_marca");
    expect(res.status).toBe("concluida");
    expect(res.repairOutcome).toBe("aprovada");
    expect(synthReqs(p).map(isRepair)).toEqual([false, true]);
    expect((res.output as typeof site).site.css).not.toContain("--cor-roxo");
    // A correção recebe a saída anterior como dado e o formato das edições.
    expect(synthReqs(p)[1].outputSchema).toEqual(siteContract.repair!.jsonSchema);
  });

  it("correção que não resolve passa pelos mesmos critérios e cai na tentativa completa, como antes", async () => {
    const stillBad = JSON.stringify({ edicoes: [{ campo: "css", trecho_atual: BAD, novo_trecho: ".x{color:var(--cor-lilas)}" }], resumo: "" });
    const p = new Fake((req, n) => (isRepair(req) ? stillBad : n === 1 ? JSON.stringify(broken) : JSON.stringify(site)));
    const res = await run(p, buildCreationAgents(ON).diretor_site, input);
    expect(res.repairOutcome).toBe("reprovada");
    expect(res.status).toBe("concluida");
    expect(synthReqs(p).map(isRepair)).toEqual([false, true, false]);
    // A tentativa completa recebe os critérios da saída original.
    expect(synthReqs(p)[2].prompt).toContain("variaveis_da_marca");
  });

  it("edição que não se aplica também cai na tentativa completa", async () => {
    const p = new Fake((req, n) => (isRepair(req) ? "{\"edicoes\":[],\"resumo\":\"refazer\"}" : n === 1 ? JSON.stringify(broken) : JSON.stringify(site)));
    const res = await run(p, buildCreationAgents(ON).diretor_site, input);
    expect(res.repairOutcome).toBe("nao_aplicada");
    expect(res.status).toBe("concluida");
    expect(synthReqs(p).map(isRepair)).toEqual([false, true, false]);
  });

  it("desligada: refaz o site inteiro, sem chamada de correção", async () => {
    const p = new Fake((req, n) => (n === 1 ? JSON.stringify(broken) : JSON.stringify(site)));
    const res = await run(p, buildCreationAgents(OFF).diretor_site, input);
    expect(res.status).toBe("concluida");
    expect(synthReqs(p).some(isRepair)).toBe(false);
    expect(synthReqs(p)).toHaveLength(2);
  });
});

// --- Fase 2 (28/11/2026, ADR 0036) -------------------------------------------------------------

describe("fase 2: chaves", () => {
  it("Haiku e esforço médio ligados por padrão; \"0\" desliga; lista liga só os nomes válidos", () => {
    expect(creationEconomy({}).haiku).toHaveLength(4);
    expect(creationEconomy({}).esforcoMedio).toHaveLength(6);
    expect(creationEconomy({ CREATION_ECONOMIA_ESFORCO_MEDIO: "0" }).esforcoMedio).toEqual([]);
    expect(creationEconomy({ CREATION_ECONOMIA_HAIKU: "1" }).haiku).toEqual(["criador_nomes", "designer_marca", "redator", "critica"]);
    expect(creationEconomy({ CREATION_ECONOMIA_HAIKU: "redator, critica,estrategista,xyz" }).haiku).toEqual(["redator", "critica"]);
    expect(creationEconomy({ CREATION_ECONOMIA_HAIKU: "0" }).haiku).toEqual([]);
    expect(creationEconomy({ CREATION_ECONOMIA_ESFORCO_MEDIO: "1" }).esforcoMedio).toHaveLength(6);
    expect(creationEconomy({ CREATION_ECONOMIA_ESFORCO_MEDIO: "diretor_site" }).esforcoMedio).toEqual(["diretor_site"]);
  });
});

describe("fase 2: critérios do código no prompt da síntese", () => {
  const on = buildCreationAgents(REQ);
  const prev = buildCreationAgents(ON);
  it("cinco agentes com versão +req, critérios no prompt da síntese e hash novo; pesquisa e site iguais", () => {
    for (const id of ["estrategista", "pesquisador_mercado", "criador_nomes", "designer_marca", "redator"] as const) {
      expect(on[id].version, id).toBe(`${prev[id].version}+req`);
      for (const r of on[id].contract.requirements!) expect(on[id].system, id).toContain(r);
      expect(on[id].researchSystem, id).toBe(prev[id].researchSystem);
      expect(creationPromptHash(on[id]), id).not.toBe(creationPromptHash(prev[id]));
    }
    expect(on.diretor_site.version).toBe(prev.diretor_site.version);
    expect(creationPromptHash(on.diretor_site)).toBe(creationPromptHash(prev.diretor_site));
  });
  it("o formato do domínio dito ao modelo é aceito pelo schema", () => {
    expect(on.criador_nomes.system).toContain(".com, .com.br, .io, .app ou .ai");
  });
});

describe("fase 2: Haiku e esforço médio", () => {
  const e = { ...REQ, haiku: ["criador_nomes", "designer_marca", "redator", "critica"] as const, esforcoMedio: ["redator", "diretor_site"] as const };
  const a = buildCreationAgents(e);
  const d = buildCreationAgents(REQ);
  it("síntese no Haiku só nos três agentes e crítica no Haiku só no site; pesquisa continua no Sonnet", () => {
    for (const id of ["criador_nomes", "designer_marca", "redator"] as const) {
      expect(a[id].synthesisModel?.model, id).toBe("claude-haiku-5-5");
      expect(a[id].model.model, id).toBe("claude-sonnet-5-5");
      expect(a[id].version, id).toContain("haiku");
      expect(creationPromptHash(a[id]), id).not.toBe(creationPromptHash(d[id]));
    }
    expect(a.estrategista.synthesisModel).toBeUndefined();
    expect(a.diretor_site.synthesisModel).toBeUndefined();
    expect(a.diretor_site.criticModel?.model).toBe("claude-haiku-5-5");
    expect(a.diretor_site.version).toBe(`${d.diretor_site.version}+critica-haiku.em`);
  });
  it("esforço médio só na síntese dos agentes escolhidos; a pesquisa continua média", () => {
    expect(a.redator.effort).toBe("medium");
    expect(a.redator.researchEffort).toBe("medium");
    expect(a.redator.version).toBe(`${d.redator.version}.haiku.em`);
    expect(a.estrategista.effort).toBe("high");
  });
  it("no executor: pesquisa no Sonnet, síntese no Haiku com esforço médio", async () => {
    const p = new Fake(() => "não é json", 6);
    await run(p, a.redator, { ...base, deliverables: { estrategia: { tese: "x" } } });
    expect(p.reqs.filter((q) => q.research).every((q) => q.model.model === "claude-sonnet-5-5")).toBe(true);
    expect(synthReqs(p).length).toBeGreaterThan(0);
    expect(synthReqs(p).every((q) => q.model.model === "claude-haiku-5-5" && q.effort === "medium")).toBe(true);
  });
  it("desligado: todas as chamadas no Sonnet com esforço alto, como antes", async () => {
    const p = new Fake(() => "não é json", 6);
    await run(p, d.redator, { ...base, deliverables: { estrategia: { tese: "x" } } });
    expect(p.reqs.every((q) => q.model.model === "claude-sonnet-5-5")).toBe(true);
    expect(synthReqs(p).every((q) => q.effort === "high")).toBe(true);
  });
});

describe("fase 2: Haiku fora da faixa de preço", () => {
  it("síntese acima de 100 mil tokens de entrada vai para o Sonnet, sem falhar a etapa", async () => {
    const a = buildCreationAgents({ ...REQ, haiku: ["redator"] }).redator;
    const p = new Fake(() => "não é json", 6);
    const big = { ...base, deliverables: { estrategia: { tese: "x".repeat(12_000) }, pesquisa: { a: "y".repeat(12_000) }, nome: { b: "z".repeat(12_000) } },
      decisions: { nome: "Quórum", ideia: "w ".repeat(200_000) } };
    await run(p, a, big);
    const s = synthReqs(p);
    expect(s.length).toBeGreaterThan(0);
    expect(s.every((q) => q.model.model === "claude-sonnet-5-5")).toBe(true);
  });
});

describe("aquisição sem ação proibida: negação não é a ação (06/12/2026)", () => {
  it("aceita a ação proibida citada logo depois de uma negação", () => {
    for (const s of [
      "Listar, sem comprar lista, os donos de restaurantes que o fundador já conhece.",
      "Montar à mão uma lista de 30 restaurantes, sem comprar lista nem contatos.",
      "Nada de comprar base: só indicação.",
      "Mensagem curta e pessoal, nunca spam.",
      "Não fazer disparo em massa; uma mensagem por vez.",
    ]) expect(unsafeAcquisitionText(s), s).toBe(false);
  });
  it("continua barrando a ação proibida afirmada ou com negação que não a nega", () => {
    for (const s of [
      "Comprar lista de restaurantes no primeiro dia.",
      "Disparo em massa para 5 mil contatos.",
      "Não deixe de comprar lista de contatos qualificados.",
      "Não hesite em fazer spam no Instagram.",
      "Sem medo: comprar contatos e impulsionar agora.",
      "Evite atrasos e faça disparo em massa.",
      "Listar, sem comprar lista, e depois comprar contatos.",
    ]) expect(unsafeAcquisitionText(s), s).toBe(true);
  });
});
