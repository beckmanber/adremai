// Ações que destravam o trabalho (D29/D38). Função pura, derivada do estado REAL da empresa: cada sugestão
// aponta para uma ação que existe no sistema. No topo da fila só o que REALMENTE trava (autorizar o início,
// uma decisão que o fluxo espera, um escopo à espera de aceite); nada de "revise e aprove as entregas".
// A análise de contexto aparece em "O negócio" e pede confirmação antes de iniciar (pode ter custo).

export type SuggestionStart = { kind: "authorize" } | { kind: "decide"; topic: string } | { kind: "openProduct" } | { kind: "agentAnalysis" };

export type Suggestion = {
  id: string;
  title: string;
  /** true = abre direto (interno, sem custo); false = pede confirmação antes. */
  immediate: boolean;
  start: SuggestionStart;
};

export type SuggestionInput = {
  synthetic: boolean;
  role: string;
  nextKind: string;
  nextTopic?: string;
  /** Estado do escopo do site mais recente. */
  specStatus?: string;
  /** Analista de contexto disponível nesta empresa (fictícia, ou real com a versão liberada, D32). */
  agentAvailable: boolean;
  agentBusy: boolean;
};

const TOPIC: Record<string, string> = { ideia: "a ideia", publico: "o público", oferta: "a oferta", nome: "o nome", direcao_visual: "a direção visual", voz: "a voz da marca" };

export function suggestTasks(i: SuggestionInput): Suggestion[] {
  if (i.role === "viewer") return [];
  // Só o titular autoriza, decide e pede análise; membros podem revisar o escopo.
  const owner = i.role === "owner";
  const out: Suggestion[] = [];
  if (!i.synthetic) {
    if (owner && i.nextKind === "sem_mandato") {
      out.push({ id: "autorizar", title: "Começar a criação do negócio", immediate: false, start: { kind: "authorize" } });
    }
    if (owner && i.nextKind === "aguardando_decisao" && i.nextTopic) {
      out.push({ id: `decidir:${i.nextTopic}`, title: `Decidir ${TOPIC[i.nextTopic] ?? i.nextTopic}`, immediate: true, start: { kind: "decide", topic: i.nextTopic } });
    }
    if (i.specStatus === "proposto") {
      out.push({ id: "escopo", title: "Revisar e aceitar o escopo do produto", immediate: true, start: { kind: "openProduct" } });
    }
  }
  if (owner && i.agentAvailable && !i.agentBusy) {
    out.push({ id: "analise", title: "Pedir uma análise de posicionamento", immediate: false, start: { kind: "agentAnalysis" } });
  }
  return out;
}
