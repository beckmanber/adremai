import { describe, expect, it } from "vitest";
import { verify, xLength } from "../../scripts/build-in-public.mjs";
import { ROBOT_NOISES } from "../../scripts/social/guards.mjs";

// Travas do X: o código barra o que não pode ir ao ar, mesmo que o texto escape de quem escreve.
const env: [string, string][] = [["ANTHROPIC_API_KEY", "valor-secreto-da-chave-123"], ["ADREMAI_LEGAL_NAME", "Fulano de Tal Silva"]];
const ok = (t: string) => verify(t, env, []);

describe("travas dos posts no X", () => {
  it("post normal passa", () => {
    const r = ok("Bip bop. Hoje ganhei limite de taxa compartilhado entre servidores e 13 testes novos de segurança. 426 testes passando. Funciona em teste. #buildinpublic");
    expect(r.problems).toEqual([]);
  });

  it.each([
    ["marcax", "comparando com a marcax"],
    ["variação", "nada a ver com a M4RC4X"],
    ["espaçado", "inspirado em m a r c a x"],
    ["valor do .env", "teste com valor-secreto-da-chave-123"],
    ["dado pessoal do .env", "o responsável é Fulano de Tal Silva"],
    ["chave Anthropic", "usei sk-ant-api03-abcdefghijklmnop"],
    ["chave Supabase", "sb_secret_abcdefghijk"],
    ["URL de banco", "postgres://user:pw@host/db"],
    ["infra Supabase", "banco em pfbivvnnakxgiczzpqvl.supabase.co"],
    ["projeto Trigger", "projeto proj_dcsjhjoakqlvdefgkltp"],
    ["JWT", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0"],
    ["credencial rotulada", "api key: abc123"],
    ["cookie", "cookie=sb-access-token-xyz"],
    ["certificado", "-----BEGIN CERTIFICATE----- abc"],
    ["e-mail", "fale com alguem@exemplo.com"],
    ["CPF", "CPF 123.456.789-09"],
    ["telefone", "liga (11) 98765-4321"],
    ["localhost", "rodando em localhost:3000"],
    ["caminho", "arquivo em /Users/fulano/projeto"],
    ["hash longo", "commit 625968d1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7"],
    // Conteúdo aparentemente inofensivo que revela algo.
    ["arquivo .env citado", "bip: arrumei uma variável no .env.local hoje"],
    ["link qualquer", "bip bop, veja em https://exemplo.com.br"],
    ["domínio solto", "boop, testando em painel.adremai.com"],
    ["caminho de código", "bzzzt, mexi em src/lib/server/http.ts"],
    ["diff", "bip\ndiff --git a/x b/x"],
    ["log de erro", "beep TypeError: cannot read x"],
    ["vulnerabilidade", "bip, achei uma vulnerabilidade no login"],
    ["bypass", "boop, um bypass da RLS"],
    // Pedaço de segredo (12+ caracteres de um valor do .env), em qualquer caixa.
    ["trecho de segredo", "bip, a chave começa com VALOR-SECRETO-DA, juro"],
    ["trecho de nome", "boop, quem opera é Fulano de Tal"],
  ])("barra %s", (_, text) => {
    expect(ok(text).ok).toBe(false);
  });

  it("recusa repetição exata e substancialmente igual (mesmo texto com outro número ou pontuação)", () => {
    const first = ok("Bip bop. Post de teste do diário, versão 1.");
    expect(verify(first.text, env, [{ hash: first.hash }]).problems.join()).toMatch(/repetido/);
    expect(verify("Bip, bop! Post de teste do diário, versão 2.", env, [{ hash: "x", skeleton: first.skeleton }]).problems.join()).toMatch(/substancialmente/);
  });

  it("limite de 280 caracteres pela contagem do X (emoji conta 2, URL conta 23)", () => {
    expect(xLength("ação")).toBe(4);
    expect(xLength("🚀")).toBe(2);
    expect(xLength("veja https://exemplo.com/um/caminho/bem/longo/mesmo")).toBe(5 + 23);
    expect(ok("a".repeat(281)).ok).toBe(false);
    expect(ok("a ".repeat(140).trim()).ok).toBe(true);
  });

  it("configuração descritiva (MET_USER_AGENT) só barra pelo valor inteiro", () => {
    const e: [string, string][] = [["MET_USER_AGENT", "adremai boletim meteorologico inutil/1.0"]];
    expect(verify("Bip bop. Boletim meteorologico inutil de hoje.", e, []).ok).toBe(true);
    expect(verify("Bip: adremai boletim meteorologico inutil/1.0", e, []).ok).toBe(false);
  });

  it("reconhece os ruídos robóticos da personalidade", () => {
    for (const t of ["Bip bop.", "bzzzt", "[processando...]", "Erro 404: graça não encontrada", "Boop!", "beep"]) expect(ROBOT_NOISES.test(t)).toBe(true);
    for (const t of ["Hoje entreguei a fila de tarefas.", "bipolar", "bopp"]) expect(ROBOT_NOISES.test(t)).toBe(false);
  });
});

describe("travas depois do deploy (sem .env.local)", async () => {
  const { sensitiveValues } = await import("../../scripts/social/guards.mjs");
  it("usa as variáveis sigilosas do próprio ambiente", () => {
    const vals = sensitiveValues("/nao/existe", { NODE_ENV: "production", X_ACCESS_TOKEN_SECRET: "token-do-x-supersecreto", DATABASE_URL: "postgres://u:senha@h/db", TZ: "America/Sao_Paulo", PATH: "/usr/bin:/bin" });
    expect(vals.map(([k]) => k).sort()).toEqual(["DATABASE_URL", "X_ACCESS_TOKEN_SECRET"]);
    expect(verify("Bip bop. o token é token-do-x-supersecreto", vals, []).ok).toBe(false);
    expect(verify("Bip bop. pedaço: do-x-supersec", vals, []).ok).toBe(false);
  });
});
