import { describe, expect, it } from "vitest";
import { nightSummary } from "@/lib/routines/handlers";

describe("resumo do turno da noite em frases (sem JSON cru)", () => {
  it("sem pendência e sem prévia vencida", () => {
    expect(nightSummary(0, [], [{ acao: "encerrar_previas_expiradas", quantidade: 0 }]))
      .toBe("Nenhuma pendência encontrada. Nenhuma prévia vencida para encerrar.");
  });
  it("pendências do fundador, prévias encerradas e criação avançada", () => {
    const s = nightSummary(2, ["Decidir a aprovação de publicação pendente"], [
      { acao: "encerrar_previas_expiradas", quantidade: 1 }, { acao: "avancar_criacao_interna", fasesExecutadas: 3 }]);
    expect(s).toBe("2 pendências encontradas; dependem de você: Decidir a aprovação de publicação pendente. Encerrei 1 prévia vencida; avancei 3 etapas da criação.");
    expect(s).not.toMatch(/[{}"]/);
  });
  it("ação desconhecida não vaza como JSON", () => {
    expect(nightSummary(1, [], [{ acao: "outra" }])).toBe("1 pendência encontrada.");
  });
});
