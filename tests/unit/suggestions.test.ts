import { describe, expect, it } from "vitest";
import { suggestTasks, type SuggestionInput } from "@/lib/app/suggestions";

// Ações que destravam o trabalho (D29/D38): derivadas do momento real do negócio; cada uma aponta para uma
// ação que existe. O que exige consentimento ou consome verba não inicia sem confirmação.

const base: SuggestionInput = { synthetic: false, role: "owner", nextKind: "sem_mandato", agentAvailable: false, agentBusy: false };
const ids = (i: Partial<SuggestionInput>) => suggestTasks({ ...base, ...i }).map((s) => s.id);

describe("ações que destravam o trabalho", () => {
  it("empresa nova: começar a criação pede autorização", () => {
    expect(suggestTasks(base)).toEqual([{ id: "autorizar", title: "Começar a criação do negócio", immediate: false, start: { kind: "authorize" } }]);
  });

  it("criação parada numa decisão: sugere decidir aquele tema", () => {
    expect(suggestTasks({ ...base, nextKind: "aguardando_decisao", nextTopic: "nome" })[0]).toMatchObject({ title: "Decidir o nome", immediate: true, start: { kind: "decide", topic: "nome" } });
  });

  it("escopo proposto: aceitar o escopo; criação concluída sem pendência: nada no topo", () => {
    expect(ids({ nextKind: "concluido", specStatus: "proposto" })).toEqual(["escopo"]);
    expect(ids({ nextKind: "concluido", specStatus: "aceito" })).toEqual([]);
  });

  it("análise de contexto: pede confirmação; só com o agente disponível, só o titular, some enquanto uma análise roda", () => {
    expect(suggestTasks({ ...base, synthetic: true, agentAvailable: true })).toEqual([
      { id: "analise", title: "Pedir uma análise de posicionamento", immediate: false, start: { kind: "agentAnalysis" } }]);
    expect(ids({ synthetic: true, agentAvailable: true, agentBusy: true })).not.toContain("analise");
    // Empresa real (D32): só com o agente liberado nesta versão; membro não pede análise paga.
    expect(ids({})).not.toContain("analise");
    expect(ids({ agentAvailable: true })).toContain("analise");
    expect(ids({ agentAvailable: true, role: "member" })).not.toContain("analise");
    expect(ids({ synthetic: true })).not.toContain("autorizar");
  });

  it("permissões: leitor não recebe sugestões; membro só revisa o escopo", () => {
    expect(suggestTasks({ ...base, role: "viewer" })).toEqual([]);
    expect(ids({ role: "member", nextKind: "aguardando_decisao", nextTopic: "nome", specStatus: "proposto" })).toEqual(["escopo"]);
  });
});
