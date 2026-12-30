import { describe, expect, it } from "vitest";
import { accessFor } from "@/lib/auth/access";
import { PLANS, brlShort, monthlyEquivalent, planFeatures } from "@/lib/billing/catalog";
import { landingHtml } from "@/lib/landing/page";

describe("acesso antecipado", () => {
  const prod = { NODE_ENV: "production" } as NodeJS.ProcessEnv;

  it("produção sem lista nem abertura explícita: ninguém entra (falha fechada)", () => {
    expect(accessFor("fundador@exemplo.com", prod)).toBe("fora_da_lista");
  });

  it("lista: só os e-mails dela, sem diferença de caixa ou espaço", () => {
    const env = { ...prod, ADREMAI_ACCESS_ALLOWLIST: " Fundador@Exemplo.com ,outra@exemplo.com" };
    expect(accessFor("fundador@exemplo.com", env)).toBe("liberado");
    expect(accessFor("  FUNDADOR@exemplo.COM ", env)).toBe("liberado");
    expect(accessFor("intruso@exemplo.com", env)).toBe("fora_da_lista");
    expect(accessFor("fundador@exemplo.com.br", env)).toBe("fora_da_lista");
    expect(accessFor(null, env)).toBe("fora_da_lista");
    expect(accessFor("", env)).toBe("fora_da_lista");
  });

  it("lista vazia ou só vírgulas não libera ninguém em produção", () => {
    expect(accessFor("a@b.com", { ...prod, ADREMAI_ACCESS_ALLOWLIST: " , ," })).toBe("fora_da_lista");
  });

  it("ADREMAI_ACCESS=aberto abre para todos; desenvolvimento sem configuração continua aberto", () => {
    expect(accessFor("qualquer@exemplo.com", { ...prod, ADREMAI_ACCESS: "aberto" })).toBe("liberado");
    expect(accessFor("qualquer@exemplo.com", { NODE_ENV: "development" } as NodeJS.ProcessEnv)).toBe("liberado");
    expect(accessFor("x@exemplo.com", { NODE_ENV: "development", ADREMAI_ACCESS_ALLOWLIST: "y@exemplo.com" } as NodeJS.ProcessEnv)).toBe("fora_da_lista");
  });
});

describe("landing do app", () => {
  const html = landingHtml();

  it("sem lista de pré-lançamento: as chamadas levam a entrar ou criar conta", () => {
    expect(html).not.toMatch(/lista de pré-lançamento|inscricao|\/api\/lista|lista\.js|Pré-lançamento/i);
    expect(html).toContain('href="/entrar?modo=criar"');
    expect(html).toContain('href="/entrar"');
  });

  it("planos com os preços do catálogo e só os benefícios disponíveis (D35)", () => {
    for (const p of PLANS) {
      expect(html).toContain(`>${brlShort(p.monthlyCents)}<`);
      expect(html).toContain(`ou ${brlShort(monthlyEquivalent(p))}/mês no anual`);
      for (const f of planFeatures(p)) expect(html).toContain(f);
    }
    expect(html).not.toMatch(/Domínio próprio|Prioridade (alta|máxima)/);
  });

  it("nada de tokens, modelos ou custo de IA para o cliente; sem indexação enquanto é privada", () => {
    expect(html).not.toMatch(/token|modelo de IA|custo de IA|teto/i);
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
  });

  it("arquivos da landing por caminho absoluto em /lp/ (a página é servida em /)", () => {
    const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1]);
    for (const r of refs) expect(r.startsWith("/")).toBe(true);
    expect(html).toContain('src="/lp/motion.js"');
  });
});
