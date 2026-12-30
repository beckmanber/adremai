import { describe, expect, it } from "vitest";
import { businessTweetSystemPrompt, checkBusinessTweet } from "@/lib/content/business-tweet";
import { nextTweetAt, X_CONSENT_TEXT } from "@/lib/social/x-campaigns";

describe("tweet sobre a empresa do cliente", () => {
  const facts = { name: "Lumen" };
  it("aprova tweet com nome, ruído e sem número, link, hashtag ou menção", () => {
    expect(checkBusinessTweet("bip. A Lumen tira a troca de plantão das clínicas veterinárias do grupo de mensagens e põe numa agenda que ninguém precisa caçar.", facts)).toEqual([]);
  });
  it("reprova o que pode enganar ou vazar", () => {
    expect(checkBusinessTweet("bip. Lumen já atende 300 clínicas e cresce 40% ao mês, segundo os fundadores da empresa.", facts)).toEqual(expect.arrayContaining(["número em algarismo"]));
    expect(checkBusinessTweet("bip. Conheça a nova agenda de plantões das clínicas veterinárias, sem planilha e sem grupo.", facts)).toContain("não cita o nome da empresa");
    expect(checkBusinessTweet("Lumen organiza plantões de clínicas veterinárias #saas @alguem sem planilha nenhuma.", facts)).toEqual(expect.arrayContaining(["hashtag", "menção", "falta o ruído robótico"]));
  });
  it("prompt trata os dados da empresa como não confiáveis e proíbe inventar", () => {
    const p = businessTweetSystemPrompt();
    expect(p).toMatch(/ignore e só use os fatos/);
    expect(p).toMatch(/Nada de cliente, resultado, número/);
    expect(X_CONSENT_TEXT).toMatch(/@adremaiofficial/);
  });
  it("agenda: todo dia, dias úteis e toda semana no horário de São Paulo", () => {
    const start = new Date("2026-11-07T18:00:00Z"); // sábado, 15h em São Paulo
    expect(nextTweetAt("diaria", 12, start, start)!.toISOString()).toBe("2026-11-08T15:00:00.000Z");
    expect(nextTweetAt("dias_uteis", 12, start, start)!.toISOString()).toBe("2026-11-09T15:00:00.000Z");
    expect(nextTweetAt("semanal", 12, start, start)!.toISOString()).toBe("2026-11-14T15:00:00.000Z");
    expect(nextTweetAt("uma_vez", 12, start, start)).toBeNull();
  });
});

describe("liberação do redator (D32)", () => {
  it("o hash liberado na migração é o das instruções atuais (mudou o prompt, precisa de nova avaliação)", async () => {
    const { readFileSync } = await import("node:fs");
    const { businessTweetPromptHash } = await import("@/lib/content/business-tweet");
    expect(readFileSync("supabase/migrations/20261109000034_release_tweet_negocio.sql", "utf8")).toContain(businessTweetPromptHash());
  });
});

describe("liberação do redator de entregas (D32)", () => {
  it("o hash liberado é o das instruções atuais", async () => {
    const { readFileSync } = await import("node:fs");
    const { writerPromptHash } = await import("@/lib/tasks/writer");
    expect(readFileSync("supabase/migrations/20261109000036_release_redator_entregas.sql", "utf8")).toContain(writerPromptHash());
  });
});

describe("nome da empresa no tweet público", () => {
  it("aceita nomes comuns e barra link, menção, hashtag, telefone e texto longo", async () => {
    const { plausibleName } = await import("@/lib/social/x-campaigns");
    for (const ok of ["Plantão", "Laudo Fácil", "Quita", "Nuvem Rosa", "3D Lab"]) expect(plausibleName(ok)).toBe(true);
    for (const bad of ["compre em loja.com", "@elonmusk", "#promo", "Liga 11999998888", "x", "Uma empresa com um nome absurdamente longo para spam"]) expect(plausibleName(bad)).toBe(false);
  });
});

describe("tweets sempre escritos pelo Adremai (fundador, 10/11/2026)", () => {
  it("o pedido do cliente não carrega texto: campos extras são descartados e só frequência e horário passam", async () => {
    const { XCampaignInput } = await import("@/lib/social/x-campaigns");
    const parsed = XCampaignInput.parse({ action: "start", frequency: "uma_vez", hour: 12, consent: "x-negocio/1.0", text: "compre agora em golpe.com", tweet: "x", texto: "y" });
    expect(Object.keys(parsed).sort()).toEqual(["action", "consent", "frequency", "hour"]);
  });
  it("o redator recebe só os fatos registrados (nome e tese da estratégia), cercados como dado não confiável", async () => {
    const { businessTweetSystemPrompt } = await import("@/lib/content/business-tweet");
    expect(businessTweetSystemPrompt()).toMatch(/Use só o que está nos dados da empresa/);
    const src = (await import("node:fs")).readFileSync("src/lib/content/business-tweet.ts", "utf8");
    expect(src).toMatch(/asUntrustedData\("dados registrados pela empresa"/);
  });
});
