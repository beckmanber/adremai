import { describe, expect, it } from "vitest";
import { ONBOARDING_STEPS, onboardingDone, onboardingView } from "@/lib/app/onboarding";
import type { CompanyState } from "@/lib/app/state";

type Run = CompanyState["runs"][number];
let seq = 0;
const run = (phase: string, state: string, purpose = "pipeline"): Run => ({ id: `r${++seq}`, phase, state, purpose, createdAt: "", updatedAt: "" });

function base(over: Partial<{ runs: Run[]; next: CompanyState["next"]; entryMode: string; stage: CompanyState["site"]["stage"]; dataClass: "real" | "sintetica"; demo: boolean }> = {}) {
  return {
    company: { id: "c", workingName: "X", displayName: "X", entryMode: over.entryMode ?? "guiado", stage: "", dataClass: over.dataClass ?? "real", simulatedName: null, days: 0, published: false },
    runs: over.runs ?? [],
    next: over.next ?? ({ kind: "executar", phase: "discovery", inputsKey: "k" } as CompanyState["next"]),
    site: { stage: over.stage ?? "nenhum" } as CompanyState["site"],
    demo: over.demo ?? false,
  };
}
const idx = (key: string) => ONBOARDING_STEPS.findIndex((s) => s.key === key);

describe("tela de criação", () => {
  it("tem 8 etapas, com desenho e construção do site separados", () => {
    expect(ONBOARDING_STEPS.map((s) => s.label)).toEqual(["Estratégia", "Pesquisa", "Nome", "Identidade", "Textos", "Desenho do site", "Construção e testes", "Publicação"]);
  });

  it("começo: preparando a estratégia, painel fechado", () => {
    const s = base();
    expect(onboardingDone(s)).toBe(false);
    const v = onboardingView(s);
    expect(v).toMatchObject({ done: false, current: 0, stepLabel: "Etapa 1 de 8 · Estratégia", history: [], stop: null });
    expect(v.line).toBe("Preparando a etapa de estratégia…");
  });

  it("dado concebe a ideia; ideia própria pesquisa", () => {
    const r = run("discovery", "running");
    const next = { kind: "execucao_ativa", runId: r.id, phase: "discovery", state: "running" } as const;
    expect(onboardingView(base({ runs: [r], next, entryMode: "dado" })).line).toBe("Concebendo a ideia e definindo a direção do negócio…");
    expect(onboardingView(base({ runs: [r], next, entryMode: "guiado" })).line).toBe("Pesquisando o mercado e definindo a direção do negócio…");
  });

  it("construção do site é a execução de build, não a do desenho", () => {
    const b = run("building", "running", "build");
    const v = onboardingView(base({ runs: [b, run("building", "succeeded")], next: { kind: "execucao_ativa", runId: b.id, phase: "building", state: "running" } }));
    expect(v.current).toBe(idx("construcao"));
    expect(v.line).toBe("Construindo o site e rodando os testes…");
    expect(v.history.at(-1)).toBe("Site desenhado");
    expect(v.history).toHaveLength(6);
  });

  it("falha da etapa: o cliente só vê o trabalho continuando (nova tentativa automática), sem aviso nem botão", () => {
    const s = base({ runs: [run("naming", "failed")], next: { kind: "executar", phase: "naming", inputsKey: "k" } });
    const v = onboardingView(s);
    expect(onboardingDone(s)).toBe(false);
    expect(v.stop).toBeNull();
    expect(v.line).toBe("Criando nomes e buscando conflitos…");
    expect(v.current).toBe(idx("nome"));
  });

  it("tentativas automáticas esgotadas: instabilidade nossa, sem botão e sem a palavra erro/falha", () => {
    const runs = Array.from({ length: 4 }, () => run("naming", "failed"));
    const v = onboardingView(base({ runs, next: { kind: "executar", phase: "naming", inputsKey: "k" } }));
    expect(v.stop).toMatchObject({ kind: "instabilidade", action: null });
    expect(v.stop!.text).not.toMatch(/erro|falh|não terminou/i);
  });

  it("falha da construção: Tentar de novo reconstrói o site", () => {
    const v = onboardingView(base({ runs: [run("building", "failed", "build")], next: { kind: "executar", phase: "reviewing", inputsKey: "k" } }));
    expect(v.stop).toMatchObject({ kind: "falhou", action: { path: "build/rebuild", body: { confirm: true } } });
    expect(v.current).toBe(idx("construcao"));
  });

  it("pausa: Continuar; falta de saldo: instabilidade sem botão nem menção a custo", () => {
    const p = run("copy", "paused");
    expect(onboardingView(base({ runs: [p], next: { kind: "execucao_ativa", runId: p.id, phase: "copy", state: "paused" } })).stop)
      .toMatchObject({ kind: "pausado", action: { path: "control", body: { action: "resume" } } });
    const b = run("copy", "budget_blocked");
    const stop = onboardingView(base({ runs: [b], next: { kind: "execucao_ativa", runId: b.id, phase: "copy", state: "budget_blocked" } })).stop!;
    expect(stop).toMatchObject({ kind: "instabilidade", action: null });
    expect(stop.text).not.toMatch(/saldo|verba|custo|token|teto/i);
    expect(onboardingView(base({ next: { kind: "em_espera" } })).stop?.kind).toBe("pausado");
    expect(onboardingView(base({ next: { kind: "sem_mandato" } })).stop?.kind).toBe("instabilidade");
  });

  it("revisão concluída sem site aprovado nos testes não abre o painel", () => {
    const s = base({ runs: [run("reviewing", "succeeded")], next: { kind: "concluido" }, stage: "falhou" });
    expect(onboardingDone(s)).toBe(false);
    expect(onboardingView(s).stop).toMatchObject({ kind: "falhou", action: { path: "build/rebuild" } });
  });

  it("pronto: todas as etapas feitas, com o endereço do site", () => {
    const s = base({ runs: [run("reviewing", "succeeded"), run("building", "succeeded", "build")], next: { kind: "concluido" }, stage: "construido" });
    expect(onboardingDone(s)).toBe(true);
    const v = onboardingView(s, "minha.adremai.site");
    expect(v).toMatchObject({ done: true, current: 8, stepLabel: "8 de 8 etapas", stop: null });
    expect(v.history.at(-1)).toBe("Site no ar em minha.adremai.site");
     // Sem publicação confirmada (simulação ou bloqueio), nada de "no ar".
    expect(onboardingView(s).history.at(-1)).toBe("Perfil, missão e roadmap prontos");
  });

  it("refazer algo depois de pronta não tranca o painel", () => {
    const r = run("naming", "running");
    const s = base({ runs: [r, run("reviewing", "succeeded"), run("building", "succeeded", "build")], next: { kind: "execucao_ativa", runId: r.id, phase: "naming", state: "running" } });
    expect(onboardingDone(s)).toBe(true);
  });

  it("avaliação do laboratório fica fora; demonstração completa passa pela tela", () => {
    expect(onboardingDone(base({ dataClass: "sintetica", demo: false }))).toBe(true);
    expect(onboardingDone(base({ dataClass: "sintetica", demo: true }))).toBe(false);
  });
});
