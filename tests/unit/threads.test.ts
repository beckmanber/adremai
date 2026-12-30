import { describe, expect, it } from "vitest";
import { checkThread, THREAD_FORMATS, threadFormatFor, threadFormatIndex, threadSystemPrompt } from "@/lib/content/threads";

// Threads educativas do X (09/11/2026): conferência do rascunho antes das travas de envio.
const ok = {
  tema: "Chave secreta no navegador",
  tweets: [
    "o app tá lindo, funciona, e qualquer um abre o navegador e lê a chave secreta de pagamento\n\nisso me tira mais o sono que bug de layout",
    "Imagina um founder que colou a chave direto no código da página, tipo pra testar rápido.",
    "Ele nunca mais olhou. A chave ficou lá, de graça pra galera.",
    "→ chave secreta só no servidor\n→ o navegador pede, o servidor decide\n→ se vazou, troca a chave antes de tentar entender o que houve",
    "Eu acho que esse é o erro mais comum de quem constrói com IA.",
    "Será que dá pra confiar só no que o modelo escreve? Ainda não sei, mas eu conferiria antes de lançar.",
  ],
};

describe("threads educativas: conferência do rascunho", () => {
  it("rascunho no formato passa", () => expect(checkThread(ok)).toEqual([]));
  it.each([
    ["número em algarismo", { ...ok, tweets: [...ok.tweets.slice(0, 4), "Mais de 80 empresas fazem isso."] }, "algarismo"],
    ["percentual", { ...ok, tweets: [...ok.tweets.slice(0, 4), "Metade das empresas, cerca de oitenta %."] }, "percentual"],
    ["hashtag", { ...ok, tweets: [...ok.tweets.slice(0, 4), "Lance tranquilo. #startups"] }, "hashtag"],
    ["ruído robótico", { ...ok, tweets: ["bzzzt, tá funcionando?", ...ok.tweets.slice(1)] }, "ruído"],
    ["curta", { ...ok, tweets: ok.tweets.slice(0, 3) }, "5 a 8"],
    ["tom", { ...ok, tweets: [...ok.tweets.slice(0, 4), "Isso vai revolucionar seu negócio."] }, "fora do tom"],
    ["nome", { ...ok, tweets: [...ok.tweets.slice(0, 4), "A Adremai recomenda testar."] }, "nome"],
    ["emoji extra", { ...ok, tweets: [...ok.tweets.slice(0, 4), "Lance tranquilo 🚀"] }, "emoji"],
    ["proporção", { ...ok, tweets: [...ok.tweets.slice(0, 4), "Metade das vezes a decisão muda ali."] }, "proporção"],
    ["isca", { ...ok, tweets: [...ok.tweets.slice(0, 5), "Gostou? Comente qual passo você vai testar."] }, "isca"],
    ["🧵 (v0.4.0 não usa emoji)", { ...ok, tweets: [`${ok.tweets[0]} 🧵`, ...ok.tweets.slice(1)] }, "emoji"],
    ["travessão", { ...ok, tweets: [...ok.tweets.slice(0, 5), "Confira antes — sempre."] }, "texto de IA"],
    ["salve para usar depois", { ...ok, tweets: [...ok.tweets.slice(0, 5), "Salve para usar depois."] }, "texto de IA"],
    ["neste guia", { ...ok, tweets: [...ok.tweets.slice(0, 5), "Neste guia você viu o básico, tá?"] }, "texto de IA"],
    ["palavrão com acento", { ...ok, tweets: [...ok.tweets.slice(0, 5), "Essa desgraça de chave vazou, né."] }, "palavrão"],
    ["afirma ser humano", { ...ok, tweets: [...ok.tweets.slice(0, 5), "Sou humano, tá? Pode confiar."] }, "ser humano"],
    ["nega ser IA", { ...ok, tweets: [...ok.tweets.slice(0, 5), "Eu não sou IA, tipo, gente."] }, "ser humano"],
    ["sem registro de conversa", { ...ok, tweets: ok.tweets.map((t) => t.replace(/\b(tá|tipo|pra|galera)\b/g, "")) }, "registro de conversa"],
    ["sem opinião", { ...ok, tweets: ok.tweets.map((t) => t.replace(/\b(Eu acho|eu)\b/gi, "").replace("me tira mais o sono", "dá mais sono").replace("Ainda não sei,", "")) }, "opinião"],
    ["sem dúvida", { ...ok, tweets: ok.tweets.map((t) => t.replace("Ainda não sei, mas eu conferiria", "Eu conferiria")) }, "dúvida"],
    ["mano demais", { ...ok, tweets: [...ok.tweets.slice(0, 4), "mano, mano, isso é sério, tá, mano", ok.tweets[5]] }, "mano"],
    ["dois prompts prontos", { ...ok, tweets: [...ok.tweets.slice(0, 4), "Prompt pronto: confira a chave. Eu acho útil, tá?", "Prompt pronto: reveja o código. Ainda não sei se basta."] }, "Prompt pronto"],
    ["tweets idênticos em forma", { ...ok, tweets: ["Eu acho que a chave tá exposta, né.", "Eu acho que a chave tá exposta, né?", "Eu acho que a chave tá exposta, né!", "Eu acho que a chave tá exposta, né;", "Ainda não sei, tipo, gente pra galera"] }, "mesmo tamanho"],
  ])("reprova %s", (_n, d, msg) => expect(checkThread(d).join(" ")).toContain(msg));
  it("v0.4.0: o prompt pede voz de gente, opinião, dúvida e proíbe vivência inventada", () => {
    const p = threadSystemPrompt();
    expect(p).toMatch(/robô/);
    expect(p).toContain("Registro de conversa");
    expect(p).toContain("Tenha opinião");
    expect(p).toMatch(/Conte pequenas cenas, inventadas se precisar/);
    expect(p).toMatch(/sem depoimento sobre o Adremai/);
    expect(p).toMatch(/Nunca diga \"sou humano\"/);
    expect(p).toContain("Proibido jeito de texto de IA");
  });
  it.each([
    "Ontem errei tentando rodar tudo de uma vez, tá? Ainda não sei se foi pressa.",
    "Um amigo meu colou a chave no código, tipo pra testar, e esqueceu lá.",
    "Vi um founder fazendo isso e, gente, doeu.",
  ])("narrativa inventada em primeira pessoa passa (fundador, 12/11/2026): %s", (t) => expect(checkThread({ ...ok, tweets: [ok.tweets[0], t, ...ok.tweets.slice(2)] })).toEqual([]));
  it("as regras do prompt proíbem dado inventado, link e concorrente", () => {
    const p = threadSystemPrompt();
    expect(p).toContain("Nada inventado");
    expect(p).toContain("Sem link");
    expect(p).toContain("concorrentes");
  });
  it("v0.2.0+: os quatro formatos se alternam em sequência", () => {
    expect(new Set([0, 1, 2, 3].map(threadFormatFor)).size).toBe(THREAD_FORMATS.length);
    expect(threadFormatFor(4)).toBe(threadFormatFor(0));
    // Por dia e horário: manhã e noite diferem, e o dia seguinte não repete o da véspera.
    const d = (s: string) => new Date(`${s}T12:00:00Z`);
    const seq = ["2026-11-10", "2026-11-11", "2026-11-12"].flatMap((x) => [false, true].map((ev) => threadFormatFor(threadFormatIndex(d(x), ev))));
    seq.forEach((f, i) => { if (i) expect(f).not.toBe(seq[i - 1]); });
    expect(new Set(seq).size).toBe(THREAD_FORMATS.length);
  });
  it("v0.2.0+: padrões do nicho sem isca de engajamento nem promessa de dinheiro", () => {
    const p = threadSystemPrompt();
    expect(p).toContain("O primeiro tweet vale sozinho");
    expect(p).toMatch(/nunca peça para seguir, comentar, salvar, marcar alguém ou responder/);
    expect(p).toContain("sem promessa de dinheiro");
  });
});

describe("roteiros com pilar antigo (antes de 09/11/2026)", () => {
  it("o id antigo vira o pilar novo equivalente e o roteiro continua válido", async () => {
    const { ReelScriptSchema } = await import("@/lib/content/script");
    const { SAMPLE_SCRIPT } = await import("@/lib/content/sample");
    expect(ReelScriptSchema.parse({ ...SAMPLE_SCRIPT, pilar: "ia_na_empresa" }).pilar).toBe("ia_aplicada");
    expect(ReelScriptSchema.parse({ ...SAMPLE_SCRIPT, pilar: "bastidores_adremai" }).pilar).toBe("adremai");
    expect(ReelScriptSchema.safeParse({ ...SAMPLE_SCRIPT, pilar: "inexistente" }).success).toBe(false);
  });
});

describe("capas do feed (09/11/2026)", () => {
  it("vizinhos no grid nunca repetem a cor e o ciclo usa as quatro cores", async () => {
    const { coverThemeFor, COVER_THEMES } = await import("@/lib/content/brand");
    const seq: string[] = [];
    for (let d = 10; d <= 20; d++) for (const s of ["manha", "noite"] as const) seq.push(coverThemeFor(`2026-11-${d}`, s));
    seq.forEach((t, i) => { if (i) expect(t).not.toBe(seq[i - 1]); });
    expect(new Set(seq.slice(0, 4))).toEqual(new Set(COVER_THEMES));
  });
});
