import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND, PILLARS } from "@/lib/content/brand";
import { captionText, checkScript } from "@/lib/content/checks";
import { EVIDENCE } from "@/lib/content/evidence";
import { applyFittingRewrites, applyRewrites, nextPillar, overlongOf, systemPrompt } from "@/lib/content/generator";
import { checkVideo, moovBeforeMdat, type VideoFacts } from "@/lib/content/media";
import { alignScenes } from "@/lib/content/narration";
import { fingerprintOf, jaccard, repetitionHits } from "@/lib/content/repetition";
import { SAMPLE_SCRIPT } from "@/lib/content/sample";
import { currentSlot, decide, zonedToUtc, type ScheduleSettings } from "@/lib/content/schedule";
import { LIMITS, normalizeModelOutput, REEL_SCRIPT_JSON, ReelScriptSchema, type ReelScript } from "@/lib/content/script";
import { buildTimeline } from "@/lib/content/timeline";
import { decryptToken, encryptToken } from "@/lib/integrations/instagram/account";
import { debugTokenInfo, MetaGraph } from "@/lib/integrations/instagram/graph";
import { IgError } from "@/lib/integrations/instagram/types";

// D42: Instagram autônomo da marca. Sem modelo, sem rede, sem render (o render real fica no content:lab).

const clone = (s: ReelScript): ReelScript => JSON.parse(JSON.stringify(s));
const check = (s: ReelScript, history = [] as ReturnType<typeof fingerprintOf>[]) => checkScript({ script: s, pillar: s.pilar, history, registry: [] });
const failed = (s: ReelScript, history = [] as ReturnType<typeof fingerprintOf>[]) => check(s, history).gates.filter((g) => !g.passed && g.hard).map((g) => g.id);

describe("roteiro: contrato e critérios editoriais", () => {
  it("o roteiro de referência é válido e passa em todos os critérios", () => {
    expect(ReelScriptSchema.safeParse(SAMPLE_SCRIPT).success).toBe(true);
    expect(failed(SAMPLE_SCRIPT)).toEqual([]);
  });

  it("cada limite do schema aparece na descrição enviada ao modelo (a API não aceita limites)", () => {
    const json = JSON.stringify(REEL_SCRIPT_JSON);
    for (const [k, n] of Object.entries(LIMITS)) {
      if (["captionBody", "topic", "objective", "argument", "closing", "quote", "narration", "claim", "message", "support", "listTitle"].includes(k)) {
        expect(json, k).toContain(`Máximo ${n} caracteres`);
      }
    }
  });

  it("campos opcionais vazios do modelo viram ausentes antes da validação", () => {
    const raw = JSON.parse(JSON.stringify(SAMPLE_SCRIPT));
    raw.cenas[0].rotulo = "";
    const n = normalizeModelOutput(raw) as ReelScript;
    expect("rotulo" in n.cenas[0]).toBe(false);
    expect(ReelScriptSchema.safeParse(n).success).toBe(true);
  });

  it("cena plana do modelo (todos os campos, vazios fora do tipo) volta ao formato de cada tipo", () => {
    const flat = (sc: Record<string, unknown>) => ({
      rotulo: "", linhas: [], enfase: "", apoio: "", titulo: "", itens: [],
      mensagens: [], pares: [], passos: [], citacao: "", autoria: "", linha: "", opcoes: [], escolhida: 0, motivo: "", hipotese: "",
      narracao: "", evidencias: [], fontes: [], ...sc,
    });
    const item = (o: unknown) => ({ rotulo: (o as { rotulo: string }).rotulo, detalhe: (o as { texto: string }).texto });
    const raw = JSON.parse(JSON.stringify(SAMPLE_SCRIPT));
    raw.cenas = raw.cenas.map((c: Record<string, unknown>) => flat({ ...c, ...(c.resultado ? { itens: [item(c.resultado)], resultado: undefined } : {}), ...(c.antes ? { itens: [item(c.antes), item(c.depois)], antes: undefined, depois: undefined } : {}) }));
    raw.cenas.splice(1, 0, flat({ tipo: "documento", rotulo: "Plano", titulo: "Semana 1", pares: [{ chave: "Oferta", valor: "Teste com 5 clínicas" }, { chave: "Canal", valor: "Indicação" }] }));
    const n = normalizeModelOutput(raw) as ReelScript;
    const r = ReelScriptSchema.safeParse(n);
    expect(r.success, JSON.stringify(r.error?.issues?.slice(0, 3))).toBe(true);
    expect(n.cenas[1]).toMatchObject({ tipo: "documento", linhas: [{ chave: "Oferta", valor: "Teste com 5 clínicas" }, { chave: "Canal", valor: "Indicação" }] });
    expect("opcoes" in n.cenas[1]).toBe(false);
    expect(n.cenas.map((c) => c.tipo)).toEqual(["gancho", "documento", ...SAMPLE_SCRIPT.cenas.slice(1).map((c) => c.tipo)]);
    // Esquema enviado ao modelo: cena única, sem união de tipos (limite de gramática da Anthropic).
    expect(JSON.stringify(REEL_SCRIPT_JSON)).not.toContain("anyOf");
    const exp = n.cenas.find((c) => c.tipo === "experimento");
    expect(exp).toMatchObject({ resultado: SAMPLE_SCRIPT.cenas.find((c) => c.tipo === "experimento")!.resultado });
    // Contraste vindo como dois itens [antes, depois].
    const ct = normalizeModelOutput({ ...raw, cenas: [flat({ tipo: "contraste", titulo: "Antes e depois", itens: [{ rotulo: "Antes", detalhe: "Tudo junto" }, { rotulo: "Depois", detalhe: "Um teste" }] })] }) as ReelScript;
    expect(ct.cenas[0]).toEqual({ tipo: "contraste", titulo: "Antes e depois", antes: { rotulo: "Antes", texto: "Tudo junto" }, depois: { rotulo: "Depois", texto: "Um teste" }, narracao: "", evidencias: [], fontes: [] });
  });

  it("parte técnica da IA não é assunto do cliente: evidência interna fora do contrato e termos reprovados no tom", async () => {
    const { PUBLIC_EVIDENCE } = await import("@/lib/content/evidence");
    expect(PUBLIC_EVIDENCE.map((e) => e.id)).not.toContain("verba_antes_da_ia");
    expect(JSON.stringify(REEL_SCRIPT_JSON)).not.toContain("verba_antes_da_ia");
    const s = clone(SAMPLE_SCRIPT);
    s.legenda.corpo = "Você controla os tokens e o teto de verba de cada chamada.";
    expect(failed(s)).toContain("tom_da_marca");
  });

  it("reprova nome no feminino, tom fora da marca e link na legenda", () => {
    const s = clone(SAMPLE_SCRIPT);
    s.legenda.corpo = "A Adremai vai revolucionar seu negócio com lucro garantido. Veja em https://exemplo.com";
    expect(failed(s)).toEqual(expect.arrayContaining(["nomenclatura", "tom_da_marca", "sem_link_ou_destino_inexistente"]));
  });

  it("número só com afirmação sustentada; função em construção não pode ser dita como pronta", () => {
    const s = clone(SAMPLE_SCRIPT);
    s.legenda.corpo = "Founders perdem 40% do tempo com ferramentas.";
    expect(failed(s)).toContain("numeros_com_fonte");
    const t = clone(SAMPLE_SCRIPT);
    t.afirmacoes = [{ texto: "O Adremai cria o negócio inteiro com site, e-mail e anúncios.", evidencia: "negocio_ponta_a_ponta" }];
    expect(failed(t)).toContain("funcao_em_construcao_identificada");
    t.afirmacoes = [{ texto: "Estamos construindo o caminho da ideia ao negócio no ar.", evidencia: "negocio_ponta_a_ponta" }];
    expect(failed(t)).not.toContain("funcao_em_construcao_identificada");
    const u = clone(SAMPLE_SCRIPT);
    u.afirmacoes = [{ texto: "Fato sem nada", evidencia: "nao_existe" }];
    expect(failed(u)).toContain("afirmacoes_com_evidencia");
  });

  it("marcador de lista numerada não conta como dado; número no item continua exigindo fonte (15/11/2026)", () => {
    const s = clone(SAMPLE_SCRIPT);
    s.legenda.corpo = "Briefing de quatro linhas:\n1. Contexto: quem é o cliente.\n2. Tarefa: uma entrega só.\n 3) Formato: lista curta.";
    expect(failed(s)).not.toContain("numeros_com_fonte");
    const t = clone(SAMPLE_SCRIPT);
    t.legenda.corpo = "Antes de pedir:\n1. Founders perdem 40% do tempo com ferramentas.";
    expect(failed(t)).toContain("numeros_com_fonte");
    const u = clone(SAMPLE_SCRIPT);
    u.legenda.corpo = "Faça isso em 3 dias.";
    expect(failed(u)).toContain("numeros_com_fonte");
  });

  it("instrução do editor pede marcadores nas listas da legenda", () => {
    expect(systemPrompt()).toContain("Listas na legenda usam marcadores");
  });

  it("demonstração fictícia precisa ser identificada", () => {
    const s = clone(SAMPLE_SCRIPT);
    s.legenda.corpo = "A nuvio confirma consultas sozinha.";
    expect(failed(s)).toContain("demo_identificada");
    s.legenda.corpo = "A nuvio (startup fictícia) confirma consultas sozinha.";
    expect(failed(s)).not.toContain("demo_identificada");
  });

  it("estrutura: começa no gancho, termina no fechamento; pilar não muda por conta própria", () => {
    const s = clone(SAMPLE_SCRIPT);
    s.cenas = [s.cenas[1], ...s.cenas.slice(1)];
    expect(failed(s)).toContain("estrutura");
    expect(checkScript({ script: SAMPLE_SCRIPT, pillar: "ia_aplicada", history: [], registry: [] }).gates.find((g) => g.id === "pilar_do_briefing")?.passed).toBe(false);
  });

  it("repetição: a mesma pauta reescrita reprova; uma pauta vizinha passa", () => {
    const fp = fingerprintOf(SAMPLE_SCRIPT, "2026-11-05");
    expect(failed(SAMPLE_SCRIPT, [fp])).toContain("sem_repeticao");
    const other = clone(SAMPLE_SCRIPT);
    other.pauta = "Como separar o que o cliente pede do que ele realmente usa no primeiro mês.";
    other.argumento = "Pedidos de funcionalidade misturam desejo e uso real; olhar o uso diário mostra o que manter.";
    (other.cenas[0] as { linhas: string[] }).linhas = ["Seu cliente pede", "uma coisa e usa", "outra?"];
    other.marcas = { exemplos: ["planilha de pedidos"], palavras_chave: ["uso real", "pedido do cliente", "retenção"] };
    expect(repetitionHits(other, [fp])).toEqual([]);
    expect(jaccard("Uma hipótese por vez", "uma hipotese de cada vez")).toBeGreaterThan(0.5);
  });

  it("legenda junta abertura, corpo, chamada e hashtags dentro do limite da Meta", () => {
    const c = captionText(SAMPLE_SCRIPT);
    expect(c.startsWith(SAMPLE_SCRIPT.legenda.abertura)).toBe(true);
    expect(c).toContain("#founders");
    expect(c.length).toBeLessThanOrEqual(2200);
  });

  it("chamada: lista, pergunta específica ou vazia; frase solta sem pergunta reprova (plano de 05 a 18/12/2026)", () => {
    const withCta = (chamada: string) => ReelScriptSchema.safeParse({ ...SAMPLE_SCRIPT, legenda: { ...SAMPLE_SCRIPT.legenda, chamada } }).success;
    expect(withCta("Se um cofundador de IA trabalhasse a noite toda por você, qual seria a primeira tarefa? @adremai")).toBe(true);
    expect(withCta("Qual etapa você entregaria primeiro?")).toBe(true);
    expect(withCta("")).toBe(true);
    expect(withCta("Compre agora pelo site.")).toBe(false);
    expect(withCta("Qual etapa? @outraconta")).toBe(false);
  });

  it("instruções do agente carregam a marca versionada, as regras de verdade e as evidências", () => {
    const p = systemPrompt();
    expect(p).toContain(BRAND.positioning.statement);
    expect(p).toContain("Nunca use");
    expect(EVIDENCE.every((e) => e.source && e.verifiedAt)).toBe(true);
  });

  it("pilares: 5 do plano de 05/11, com a distribuição semanal 5/4/3/1/1 de 14 posts", () => {
    expect(PILLARS.map((p) => [p.id, p.perWeek])).toEqual([["empreendedorismo", 5], ["ia_aplicada", 4], ["storytelling", 3], ["comunidade", 1], ["adremai", 1]]);
    expect(PILLARS.reduce((n, p) => n + p.perWeek, 0)).toBe(14);
  });

  it("rodízio de pilares: segue a distribuição semanal e conta os ids antigos", () => {
    expect(nextPillar([])).toBe("empreendedorismo");
    // Simula duas semanas inteiras escolhendo sempre pelo rodízio: cada pilar sai na proporção pedida.
    const h: ReturnType<typeof fingerprintOf>[] = [];
    for (let i = 0; i < 28; i++) {
      const date = new Date(Date.UTC(2026, 10, 10) + i * 43_200_000).toISOString();
      h.unshift({ ...fingerprintOf(SAMPLE_SCRIPT, date), pilar: nextPillar(h) });
    }
    const count = (id: string) => h.filter((x) => x.pilar === id).length;
    expect([count("empreendedorismo"), count("ia_aplicada"), count("storytelling"), count("comunidade"), count("adremai")]).toEqual([10, 8, 6, 2, 2]);
    // Ids antigos contam como os novos: muito "decisoes_do_fundador" recente puxa outro pilar.
    const old = ["decisoes_do_fundador", "decisoes_do_fundador", "decisoes_do_fundador", "decisoes_do_fundador", "decisoes_do_fundador"]
      .map((pilar, i) => ({ ...fingerprintOf(SAMPLE_SCRIPT, `2026-11-0${9 - i}`), pilar }));
    expect(nextPillar(old)).toBe("ia_aplicada");
  });
});

describe("linha do tempo e leitura", () => {
  it("cada cena tem tempo de leitura; total entre 15 e 60 s; assinatura no fim", () => {
    const t = buildTimeline(SAMPLE_SCRIPT);
    expect(t.total).toBeGreaterThan(15);
    expect(t.total).toBeLessThan(60);
    for (const s of t.scenes) expect(s.duration).toBeGreaterThanOrEqual(2.2);
    expect(t.signatureStart).toBeLessThan(t.total);
  });

  it("com voz, a cena dura pelo menos a fala (+ respiro)", () => {
    const voice = SAMPLE_SCRIPT.cenas.map(() => 7);
    const t = buildTimeline(SAMPLE_SCRIPT, voice);
    for (const s of t.scenes) expect(s.duration).toBeGreaterThanOrEqual(7.4);
  });

  it("alinhamento da voz: trecho de cada cena e frases da legenda com tempo", () => {
    const texts = ["Olá founder.", "", "Uma hipótese por vez."];
    const full = texts.join(" ... ");
    const chars = [...full];
    const al = { characters: chars, characterStartTimesSeconds: chars.map((_, i) => i * 0.05), characterEndTimesSeconds: chars.map((_, i) => i * 0.05 + 0.04) };
    const r = alignScenes(texts, al);
    expect(r.segments[1]).toEqual({ start: 0, end: 0 });
    expect(r.segments[0].start).toBe(0);
    expect(r.segments[2].start).toBeCloseTo(full.indexOf("Uma") * 0.05, 5);
    expect(r.cues.map((c) => c.scene)).toEqual([0, 2]);
  });

  it("alinhamento por palavra: início de cada palavra relativo à fala da própria cena", () => {
    const texts = ["Olá founder.", "Uma hipótese por vez."];
    const full = texts.join(" ... ");
    const chars = [...full];
    const al = { characters: chars, characterStartTimesSeconds: chars.map((_, i) => i * 0.05), characterEndTimesSeconds: chars.map((_, i) => i * 0.05 + 0.04) };
    const r = alignScenes(texts, al);
    expect(r.words.filter((w) => w.scene === 1).map((w) => w.text)).toEqual(["Uma", "hipótese", "por", "vez."]);
    expect(r.words.find((w) => w.text === "Uma")!.at).toBe(0);
    expect(r.words.find((w) => w.text === "hipótese")!.at).toBeCloseTo(4 * 0.05, 5);
  });

  it("motion sincronizado com a voz: cada item aparece quando a voz o diz, na ordem", () => {
    const script = { ...SAMPLE_SCRIPT, cenas: [{ tipo: "passos", titulo: "Antes de instalar", passos: ["Veja quem publicou", "Leia o que executa", "Teste fora"], narracao: "x", evidencias: [], fontes: [] }, SAMPLE_SCRIPT.cenas[SAMPLE_SCRIPT.cenas.length - 1]] } as typeof SAMPLE_SCRIPT;
    // Fala: título em 0 s, passos em 2 s, 5 s e 8 s (pausas longas de propósito).
    const said = [["Antes", 0], ["de", 0.2], ["instalar:", 0.4], ["veja", 2], ["quem", 2.2], ["publicou,", 2.4], ["leia", 5], ["o", 5.2], ["que", 5.3], ["executa", 5.4], ["e", 7.8], ["teste", 8], ["fora.", 8.3]] as const;
    const words = said.map(([text, at]) => ({ scene: 0, text, at }));
    const t = buildTimeline(script, [9, 0], "s", words);
    const at = t.scenes[0].at;
    expect(at.passo0).toBeCloseTo(0.15 + 2 - 0.2, 5);
    expect(at.passo1).toBeCloseTo(0.15 + 5 - 0.2, 5);
    expect(at.passo2).toBeCloseTo(0.15 + 8 - 0.2, 5);
    expect(at.panorama).toBeGreaterThan(at.passo2);
    expect(t.scenes[0].duration).toBeGreaterThanOrEqual(9.5);
    // Sem tempo por palavra: comportamento anterior (esticamento proporcional).
    const old = buildTimeline(script, [9, 0], "s");
    expect(old.scenes[0].at.passo2).not.toBeCloseTo(at.passo2, 1);
  });
});

describe("sincronia e grafia da voz (correções de 10/11/2026)", () => {
  it("palavra única e curta ('Não.') entra quando é dita; a agulha do contraste só vira quando a voz chega ao 'depois'", () => {
    const script = clone(SAMPLE_SCRIPT);
    script.cenas = [
      { tipo: "gancho", linhas: ["Mais um chat de IA?", "Não."], enfase: "Não.", narracao: "Mais um chat de IA? Não." },
      { tipo: "contraste", titulo: "Qual é a diferença", antes: { rotulo: "Chat", texto: "Responde e esquece." }, depois: { rotulo: "Cofundador", texto: "Guarda o contexto do negócio." }, narracao: "Qual é a diferença? Um chat responde e esquece. Um cofundador guarda o contexto do negócio." },
    ] as typeof script.cenas;
    const w = (scene: number, list: [string, number][]) => list.map(([text, at]) => ({ scene, text, at }));
    const words = [
      ...w(0, [["Mais", 0], ["um", 0.32], ["chat", 0.48], ["de", 0.88], ["IA?", 1.04], ["Não.", 1.84]]),
      ...w(1, [["Qual", 0], ["é", 0.13], ["a", 0.19], ["diferença?", 0.25], ["Um", 1.25], ["chat", 1.41], ["responde", 1.81], ["e", 2.53], ["esquece.", 2.61], ["Um", 5.81], ["cofundador", 6.05], ["guarda", 6.85], ["o", 7.15], ["contexto", 7.25], ["do", 7.73], ["negócio.", 7.89]]),
    ];
    const t = buildTimeline(script, [2.3, 8.6], "s", words);
    // "Não." é dito em 0,15 + 1,84 s; o beat chega até 0,25 s antes, nunca um segundo antes.
    expect(t.scenes[0].at.linha1).toBeGreaterThan(1.7);
    expect(t.scenes[0].at.linha1).toBeLessThanOrEqual(1.99);
    // "cofundador" é dito em 0,15 + 6,05 s.
    expect(t.scenes[1].at.descarta).toBeGreaterThan(5.9);
    expect(t.scenes[1].at.descarta).toBeLessThanOrEqual(6.2);
    expect(t.scenes[1].at.depois).toBeGreaterThan(t.scenes[1].at.descarta);
  });

  it("'IA' vai para a voz como 'í-á' (e Nuvio como 'Núvio') e os tempos voltam para o texto original", async () => {
    const { spokenText, synthesize, narrationConfig } = await import("@/lib/content/narration");
    const sp = spokenText("Chat de IA? IAgo e CIA não. IA.");
    expect(sp.text).toBe("Chat de í-á? IAgo e CIA não. í-á.");
    expect(spokenText("A Nuvio e a nuvio.").text).toBe("A Núvio e a Núvio.");
    expect([sp.first[8], sp.last[8], sp.first[9], sp.last[9], sp.first[10]]).toEqual([8, 10, 8, 10, 11]);
    const script = clone(SAMPLE_SCRIPT);
    script.cenas = script.cenas.map((c, i) => ({ ...c, narracao: i === 0 ? "Chat de IA? Não." : "" }));
    let sent = "";
    const tts = { convertWithTimestamps: async (_v: string, req: { text: string }) => {
      sent = req.text;
      return { audioBase64: "", alignment: { characters: [...req.text], characterStartTimesSeconds: [...req.text].map((_, k) => k), characterEndTimesSeconds: [...req.text].map((_, k) => k + 1) } };
    } };
    const track = await synthesize(narrationConfig({ ELEVENLABS_API_KEY: "k" } as unknown as NodeJS.ProcessEnv)!, script, join(tmpdir(), `voz-ia-${Date.now()}.mp3`), tts as never);
    expect(sent.startsWith("Chat de í-á? Não.")).toBe(true);
    // No texto falado "Não." começa uma posição depois (í-á tem 3 letras, IA tem 2).
    expect(track!.words.filter((x) => x.scene === 0).map((x) => [x.text, x.at])).toEqual([["Chat", 0], ["de", 5], ["IA?", 8], ["Não.", 13]]);
    expect(track!.segments[0]).toEqual({ start: 0, end: 17 });
  });
});

describe("cortes da narração entre cenas", () => {
  it("nenhum trecho toca duas vezes e a fala pode começar antes do tempo informado, nunca antes do fim da cena anterior", async () => {
    const { voiceCuts } = await import("@/lib/content/timeline");
    // Tempos reais do Reel "O que é o Adremai" (10/11/2026): cenas a menos de 0,1 s uma da outra.
    const segs = [{ start: 0, end: 2.267 }, { start: 2.56, end: 9.16 }, { start: 9.467, end: 19.2 }, { start: 19.68, end: 33.04 }, { start: 33.1, end: 40.88 }, { start: 40.96, end: 46.16 }, { start: 46.34, end: 48.72 }];
    const cuts = voiceCuts(segs, 30).map((c) => c!);
    cuts.forEach((c, i) => {
      expect(c.to).toBeGreaterThan(c.from);
      expect(c.lead).toBe(Math.floor(segs[i].start * 30) - c.from);
      if (i > 0) {
        expect(c.from).toBeGreaterThanOrEqual(cuts[i - 1].to);
        expect(c.from).toBeGreaterThanOrEqual(Math.floor(segs[i - 1].end * 30));
      }
    });
    // "Empreender": o som começa em 46,22 s, antes dos 46,34 s do alinhamento; o corte tem de vir antes.
    expect(cuts[6].from / 30).toBeLessThanOrEqual(46.2);
    // A cena 5 não toca o começo de "Você" (40,92 s) da cena seguinte.
    expect(cuts[4].to / 30).toBeLessThanOrEqual(40.92);
    expect(cuts[0]).toMatchObject({ from: 0, lead: 0 });
    // Segunda gravação (10/11): "Você" soa em 42,17 s e o alinhamento informa 42,43 s; a cena anterior acaba em 41,78 s.
    const late = voiceCuts([{ start: 34.13, end: 41.76 }, { start: 42.43, end: 47.36 }], 30).map((c) => c!);
    expect(late[1].from / 30).toBeLessThanOrEqual(42.15);
    expect(late[1].from / 30).toBeGreaterThanOrEqual(41.78);
    expect(late[0].to).toBe(late[1].from);
    // Cena sem fala fica sem corte e não quebra a vizinhança.
    expect(voiceCuts([{ start: 0, end: 1 }, { start: 0, end: 0 }, { start: 1.05, end: 2 }], 30)).toEqual([{ from: 0, to: 30, lead: 0 }, null, { from: 30, to: 65, lead: 1 }]);
  });
});

describe("agenda em America/Sao_Paulo, sem fila atrasada", () => {
  const S: ScheduleSettings = { publishTime: "12:00", timezone: "America/Sao_Paulo", startDate: "2026-11-05", leadHours: 6, graceMinutes: 45 };

  it("12:00 em São Paulo é 15:00 UTC (fuso -03, sem horário de verão)", () => {
    expect(zonedToUtc("2026-11-05", "12:00", "America/Sao_Paulo").toISOString()).toBe("2026-11-05T15:00:00.000Z");
  });

  it("antes do início, o próximo horário é o do primeiro dia", () => {
    const slot = currentSlot(new Date("2026-11-04T18:30:00Z"), S);
    expect(slot.date).toBe("2026-11-05");
    expect(slot.generateFrom.toISOString()).toBe("2026-11-05T09:00:00.000Z");
  });

  it("dentro da janela gera; no horário publica; depois do prazo pula para o dia seguinte", () => {
    expect(decide(new Date("2026-11-05T08:59:00Z"), S).generate).toBe(false);
    expect(decide(new Date("2026-11-05T09:00:00Z"), S).generate).toBe(true);
    const at = decide(new Date("2026-11-05T15:10:00Z"), S);
    expect(at.publishWindow).toBe(true);
    expect(at.slot.date).toBe("2026-11-05");
    const late = decide(new Date("2026-11-05T15:46:00Z"), S);
    expect(late.slot.date).toBe("2026-11-06");
    expect(late.publishWindow).toBe(false);
  });
});

describe("arquivo final e especificação da Meta", () => {
  const box = (type: string, size = 16) => {
    const b = Buffer.alloc(size);
    b.writeUInt32BE(size, 0);
    b.write(type, 4, "latin1");
    return b;
  };
  it("moov antes de mdat (faststart)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mp4-"));
    writeFileSync(join(dir, "ok.mp4"), Buffer.concat([box("ftyp"), box("moov", 64), box("mdat", 128)]));
    writeFileSync(join(dir, "ruim.mp4"), Buffer.concat([box("ftyp"), box("mdat", 128), box("moov", 64)]));
    expect(await moovBeforeMdat(join(dir, "ok.mp4"))).toBe(true);
    expect(await moovBeforeMdat(join(dir, "ruim.mp4"))).toBe(false);
  });

  it("confere formato, codecs, fps, tamanho e duração esperada", () => {
    const f: VideoFacts = { width: 1080, height: 1920, fps: 30, durationInSeconds: 35.7, codec: "h264", audioCodec: "aac", pixelFormat: "yuv420p", bytes: 9e6, moovFirst: true, sha256: "x" };
    expect(checkVideo(f, 35.7).passed).toBe(true);
    const bad = checkVideo({ ...f, height: 1080, audioCodec: null, durationInSeconds: 20 }, 35.7);
    expect(bad.gates.filter((g) => !g.passed).map((g) => g.id)).toEqual(["formato_9x16", "audio_aac", "duracao_da_linha_do_tempo"]);
  });
});

describe("narração (ElevenLabs)", () => {
  it("usa a voz da marca e o Eleven v4 em pt; grava o áudio e mede cada cena; chave nunca vai na mensagem de erro", async () => {
    const { synthesize, narrationConfig, DEFAULT_VOICE_ID } = await import("@/lib/content/narration");
    const cfg = narrationConfig({ ELEVENLABS_API_KEY: "sk_segredo123" } as unknown as NodeJS.ProcessEnv)!;
    expect(cfg).toEqual({ apiKey: "sk_segredo123", voiceId: DEFAULT_VOICE_ID, modelId: "eleven_v4" });
    expect(narrationConfig({} as unknown as NodeJS.ProcessEnv)).toBeNull();
    const script = clone(SAMPLE_SCRIPT);
    script.cenas = script.cenas.map((c, i) => ({ ...c, narracao: i < 2 ? `Fala ${i + 1}.` : "" }));
    const text = script.cenas.map((c) => c.narracao).join(" ... ");
    let sent: { voice: string; req: Record<string, unknown> } | null = null;
    const tts = { convertWithTimestamps: async (voice: string, req: Record<string, unknown>) => {
      sent = { voice, req };
      return { audioBase64: Buffer.from("mp3").toString("base64"), alignment: { characters: [...text], characterStartTimesSeconds: [...text].map((_, k) => k * 0.05), characterEndTimesSeconds: [...text].map((_, k) => k * 0.05 + 0.05) } };
    } };
    const out = join(tmpdir(), `voz-${Date.now()}.mp3`);
    const track = await synthesize(cfg, script, out, tts as never);
    expect(sent!.voice).toBe(DEFAULT_VOICE_ID);
    expect(sent!.req).toMatchObject({ modelId: "eleven_v4", languageCode: "pt", text });
    expect(track!.sceneSeconds[0]).toBeGreaterThan(0);
    expect(track!.sceneSeconds[2]).toBe(0);
    const failing = { convertWithTimestamps: async () => { throw new Error("401 invalid key sk_segredo123"); } };
    await expect(synthesize(cfg, script, out, failing as never)).rejects.toThrow(/\[chave\]/);
  });
});

describe("pesquisa: trecho das páginas lidas", () => {
  it("frases com número da página lida viram evidência da própria fonte, mesmo sem citação na resposta", async () => {
    const { numericExcerpts } = await import("@/lib/ai/anthropic-provider");
    const { buildRegistry, unsupportedAnyNumbers } = await import("@/lib/agents/creation/sources");
    const page = "Introdução sem dado. A GLN registrou o maior crescimento: de 20% para 30% de 2024 para 2025. Texto curto. Fim.";
    const ex = numericExcerpts(page);
    expect(ex).toEqual(["A GLN registrou o maior crescimento: de 20% para 30% de 2024 para 2025."]);
    const reg = buildRegistry("F", [{ paused: false, assistantContent: [], queries: [], fetchedUrls: ["https://cetic.br/x"], toolErrors: [], webSearchRequests: 0, webFetchRequests: 1, segments: [],
      hits: [{ url: "https://cetic.br/x", title: "Cetic", pageAge: null, retrievedAt: null, via: "leitura", excerpts: ex }] }]);
    expect(reg[0].evidence).toEqual(ex);
    expect(unsupportedAnyNumbers("de 20% para 30% entre 2024 e 2025", ["F1"], reg)).toEqual([]);
    expect(unsupportedAnyNumbers("chegou a 45%", ["F1"], reg)).toEqual(["45"]);
  });
});

describe("Instagram (login do Facebook): adaptador e token", () => {
  const TOKEN = "EAAGpaginasegredo123";
  const APP = "1234567890|segredodoapp987";
  const respond = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
  /** O erro que a promessa rejeita (falha o teste se ela resolver). */
  const failure = (p: Promise<unknown>) => p.then(() => { throw new Error("esperava erro"); }, (x: unknown) => x as IgError);

  it("classifica erros e nunca devolve token da Página nem segredo do app na mensagem", async () => {
    const auth = new MetaGraph(TOKEN, "17841400000000", { fetch: respond(400, { error: { message: `Invalid token ${TOKEN}`, type: "OAuthException", code: 190 } }) as typeof fetch });
    const e = await failure(auth.me());
    expect(e).toBeInstanceOf(IgError);
    expect(e.kind).toBe("auth");
    expect(e.message).not.toContain(TOKEN);
    const perm = new MetaGraph(TOKEN, "1784", { fetch: respond(403, { error: { message: "(#10) Application does not have permission", code: 10 } }) as typeof fetch });
    expect((await failure(perm.publish("c1"))).kind).toBe("auth");
    const down = new MetaGraph(TOKEN, "1784", { fetch: respond(503, { error: { message: "down" } }) as typeof fetch });
    expect((await failure(down.publish("c1"))).kind).toBe("unknown_effect");
    expect((await failure(down.containerStatus("c1"))).kind).toBe("transient");
    const net = new MetaGraph(TOKEN, "1784", { fetch: (async () => { throw new Error(`socket hang up ${TOKEN}`); }) as typeof fetch });
    const n = await failure(net.publish("c1"));
    expect(n.kind).toBe("unknown_effect");
    expect(n.message).not.toContain(TOKEN);
    const dbg = new MetaGraph(TOKEN, "1784", { appToken: APP, fetch: respond(400, { error: { message: `bad app ${APP}`, code: 100 } }) as typeof fetch });
    const d = await failure(dbg.checkToken());
    expect(d.message).not.toContain("segredodoapp987");
  });

  it("publica no id da conta profissional pelo graph.facebook.com, com REELS, capa, legenda, share_to_feed e selo de IA", async () => {
    let sent: URLSearchParams | null = null;
    let url = "";
    const ig = new MetaGraph(TOKEN, "17841400000000", { fetch: (async (u: URL, init: RequestInit) => { url = String(u); sent = init.body as URLSearchParams; return new Response(JSON.stringify({ id: "999" })); }) as unknown as typeof fetch });
    const r = await ig.createReelContainer({ videoUrl: "https://x/v.mp4", coverUrl: "https://x/c.jpg", caption: "oi", shareToFeed: true, aiGenerated: true });
    expect(r.containerId).toBe("999");
    expect(url).toBe("https://graph.facebook.com/v26.0/17841400000000/media");
    expect(Object.fromEntries(sent!)).toMatchObject({ media_type: "REELS", video_url: "https://x/v.mp4", cover_url: "https://x/c.jpg", caption: "oi", share_to_feed: "true", is_ai_generated: "true", access_token: TOKEN });
  });

  it("carrossel: selo de IA só no contêiner pai, nunca nos filhos; sem aiGenerated nem chega à Meta", async () => {
    const sent: Record<string, string>[] = [];
    const ig = new MetaGraph(TOKEN, "1784", { timeoutMs: 1, fetch: (async (_u: URL, init: RequestInit) => {
      if (init.method === "GET") return new Response(JSON.stringify({ status_code: "FINISHED" }));
      sent.push(Object.fromEntries(init.body as URLSearchParams));
      return new Response(JSON.stringify({ id: String(sent.length) }));
    }) as unknown as typeof fetch });
    const r = await ig.createCarouselContainer({ imageUrls: ["https://x/1.jpg", "https://x/2.jpg"], caption: "oi", aiGenerated: true });
    expect(r.containerId).toBe("3");
    expect(sent.slice(0, 2).every((p) => p.is_carousel_item === "true" && !("is_ai_generated" in p))).toBe(true);
    expect(sent[2]).toMatchObject({ media_type: "CAROUSEL", children: "1,2", caption: "oi", is_ai_generated: "true" });
    const before = sent.length;
    const bad = { imageUrls: ["https://x/1.jpg", "https://x/2.jpg"], caption: "oi" } as unknown as Parameters<typeof ig.createCarouselContainer>[0];
    await expect(ig.createCarouselContainer(bad)).rejects.toMatchObject({ kind: "rejected" });
    expect(sent.length).toBe(before);
  });

  it("selo de IA obrigatório: Reel sem aiGenerated nem chega à Meta", async () => {
    let calls = 0;
    const ig = new MetaGraph(TOKEN, "1784", { fetch: (async () => { calls++; return new Response(JSON.stringify({ id: "1" })); }) as unknown as typeof fetch });
    const bad = { videoUrl: "https://x/v.mp4", caption: "oi", shareToFeed: true } as unknown as Parameters<typeof ig.createReelContainer>[0];
    await expect(ig.createReelContainer(bad)).rejects.toMatchObject({ kind: "rejected" });
    expect(calls).toBe(0);
  });

  it("story: STORIES com image_url e selo de IA; sem aiGenerated nem chega à Meta", async () => {
    const sent: Record<string, string>[] = [];
    const ig = new MetaGraph(TOKEN, "1784", { fetch: (async (_u: URL, init: RequestInit) => { sent.push(Object.fromEntries(init.body as URLSearchParams)); return new Response(JSON.stringify({ id: "7" })); }) as unknown as typeof fetch });
    expect((await ig.createStoryContainer({ imageUrl: "https://x/s.jpg", aiGenerated: true })).containerId).toBe("7");
    expect(sent[0]).toMatchObject({ media_type: "STORIES", image_url: "https://x/s.jpg", is_ai_generated: "true" });
    expect("caption" in sent[0]).toBe(false);
    const bad = { imageUrl: "https://x/s.jpg" } as unknown as Parameters<typeof ig.createStoryContainer>[0];
    await expect(ig.createStoryContainer(bad)).rejects.toMatchObject({ kind: "rejected" });
    expect(sent.length).toBe(1);
  });

  it("debug_token: usa o token do app e entende 'sem expiração' (0)", async () => {
    let url = "";
    const ig = new MetaGraph(TOKEN, "1784", { appToken: APP, fetch: (async (u: URL) => { url = String(u); return new Response(JSON.stringify({ data: { is_valid: true, expires_at: 0, data_access_expires_at: 1801000000, scopes: ["instagram_basic", "instagram_content_publish"], type: "PAGE" } })); }) as unknown as typeof fetch });
    const info = await ig.checkToken();
    expect(url).toContain("/debug_token?");
    expect(new URL(url).searchParams.get("access_token")).toBe(APP);
    expect(new URL(url).searchParams.get("input_token")).toBe(TOKEN);
    expect(info).toMatchObject({ valid: true, expiresAt: null, type: "PAGE" });
    expect(info.dataAccessExpiresAt?.getTime()).toBe(1801000000 * 1000);
    expect(debugTokenInfo(undefined).valid).toBe(false);
    await expect(new MetaGraph(TOKEN, "1784").checkToken()).rejects.toThrow(/META_APP_ID/);
  });

  it("login do Instagram: graph.instagram.com, conta pelo user_id e renovação sem vazar tokens", async () => {
    const IGT = "IGAAtokendoinstagram456";
    const urls: string[] = [];
    const ig = new MetaGraph(IGT, "17841400000000", { login: "instagram", fetch: (async (u: URL) => {
      urls.push(String(u));
      const path = new URL(String(u)).pathname;
      if (path.endsWith("/me")) return new Response(JSON.stringify({ id: "appscoped1", user_id: 17841400000000, username: "adremai" }));
      if (path === "/refresh_access_token") return new Response(JSON.stringify({ access_token: "IGAAnovotoken789", token_type: "bearer", expires_in: 5184000 }));
      return new Response(JSON.stringify({ error: { message: `bad ${IGT} IGAAnovotoken789`, code: 100 } }), { status: 400 });
    }) as unknown as typeof fetch });
    expect(await ig.me()).toEqual({ userId: "17841400000000", username: "adremai" });
    expect(urls[0]).toMatch(/^https:\/\/graph\.instagram\.com\/v26\.0\/me\?fields=user_id%2Cusername/);
    expect(await ig.checkToken()).toMatchObject({ valid: true, type: "INSTAGRAM", scopes: [] });
    const fresh = await ig.refreshToken();
    expect(fresh.token).toBe("IGAAnovotoken789");
    expect(fresh.expiresAt.getTime() - Date.now()).toBeGreaterThan(59 * 86_400_000);
    const ref = new URL(urls[urls.length - 1]);
    expect(ref.origin + ref.pathname).toBe("https://graph.instagram.com/refresh_access_token");
    expect(ref.searchParams.get("grant_type")).toBe("ig_refresh_token");
    expect(ref.searchParams.get("access_token")).toBe(IGT);
    // Depois da renovação, usa o token novo e limpa os dois das mensagens de erro.
    const e = await failure(ig.media("1"));
    expect(new URL(urls[urls.length - 1]).searchParams.get("access_token")).toBe("IGAAnovotoken789");
    expect(e.message).not.toContain("IGAA");
    // Token de outra conta não vale para esta.
    const other = new MetaGraph(IGT, "999999", { login: "instagram", fetch: (async () => new Response(JSON.stringify({ user_id: 17841400000000, username: "x" }))) as unknown as typeof fetch });
    expect((await failure(other.checkToken())).kind).toBe("auth");
    await expect(new MetaGraph(TOKEN, "1784").refreshToken()).rejects.toThrow(/login do Instagram/);
  });

  it("token cifrado (AES-256-GCM): volta igual com a chave certa e falha com outra", () => {
    const key = Buffer.alloc(32, 7);
    const sealed = encryptToken(TOKEN, key);
    expect(sealed.cipher).not.toContain("segredo");
    expect(decryptToken(sealed, key)).toBe(TOKEN);
    expect(() => decryptToken(sealed, Buffer.alloc(32, 8))).toThrow();
  });
});

describe("reparo pontual de textos acima do limite (12/11/2026)", () => {
  const overlong = () => {
    const s = clone(SAMPLE_SCRIPT);
    s.cenas[0] = { ...s.cenas[0], linhas: ["Dia cheio. Cabeça cansada."] } as typeof s.cenas[0];
    return s;
  };

  it("identifica o texto, o caminho e o limite quando esse é o único defeito", () => {
    const items = overlongOf(overlong());
    expect(items).toHaveLength(1);
    expect(items![0].path).toEqual(["cenas", 0, "linhas", 0]);
    expect(items![0].max).toBe(24);
    expect(items![0].value).toBe("Dia cheio. Cabeça cansada.");
  });

  it("roteiro válido ou com outro defeito (campo faltando) não tem reparo pontual", () => {
    expect(overlongOf(SAMPLE_SCRIPT)).toBeNull();
    const broken = clone(SAMPLE_SCRIPT) as Record<string, unknown>;
    delete broken.cenas;
    expect(overlongOf(broken)).toBeNull();
    const mixed = overlong() as Record<string, unknown>;
    delete mixed.pilar;
    expect(overlongOf(mixed)).toBeNull();
  });

  it("aplica a reescrita no lugar certo e o roteiro passa a validar", () => {
    const s = overlong();
    const items = overlongOf(s)!;
    const fixed = applyRewrites(s, items, ["Dia cheio. Cansaço."]);
    expect(ReelScriptSchema.safeParse(fixed).success).toBe(true);
    expect((s.cenas[0] as { linhas: string[] }).linhas[0]).toBe("Dia cheio. Cabeça cansada."); // original intacto
  });

  it("recusa reescrita que ainda passa do limite, vazia, de tipo errado ou de tamanho errado", () => {
    const s = overlong();
    const items = overlongOf(s)!;
    expect(applyRewrites(s, items, ["Dia cheio. Cabeça muito cansada."])).toBeNull();
    expect(applyRewrites(s, items, ["   "])).toBeNull();
    expect(applyRewrites(s, items, [42])).toBeNull();
    expect(applyRewrites(s, items, [])).toBeNull();
    expect(applyRewrites(s, items, "texto")).toBeNull();
  });

  it("reparo em rodadas: aplica o que coube e mantém o resto para a próxima (16/11/2026)", () => {
    const s = overlong();
    (s.cenas[s.cenas.length - 1] as { linha: string }).linha = "Você dorme tranquilo enquanto o Adremai trabalha a noite inteira por você.";
    const items = overlongOf(s)!;
    expect(items).toHaveLength(2);
    const partial = applyFittingRewrites(s, items, ["Dia cheio. Cansaço.", "Ainda longo demais: você dorme tranquilo enquanto o Adremai trabalha a noite toda."]);
    expect(ReelScriptSchema.safeParse(partial).success).toBe(false);
    const left = overlongOf(partial)!;
    expect(left).toHaveLength(1);
    expect(left[0].path[0]).toBe("cenas");
    const done = applyFittingRewrites(partial, left, ["Você dorme. O Adremai trabalha."]);
    expect(ReelScriptSchema.safeParse(done).success).toBe(true);
    expect(applyFittingRewrites(s, items, ["só um"])).toBeNull();
  });
});
