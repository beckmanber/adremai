import type { CompanyState } from "@/lib/app/state";
import { PHASE_DOING, PHASE_LABEL, TOPIC_LABEL } from "@/lib/ui/labels";

export type Status = { tone: "ember" | "sage" | "ochre" | "slate" | "danger" | "neutral"; text: string; busy: boolean; stalled?: boolean };

/** Estado compreensível do trabalho (§5), derivado do mesmo cálculo do servidor. */
export function statusOf(s: CompanyState): Status {
  const n = s.next;
  switch (n.kind) {
    case "em_espera":
      return { tone: "ochre", text: "Pausado por você", busy: false };
    case "sem_mandato":
      return { tone: "slate", text: "Aguardando sua autorização para começar", busy: false };
    case "aguardando_decisao":
      return { tone: "ochre", text: `Aguardando sua decisão: ${TOPIC_LABEL[n.topic].toLowerCase()}`, busy: false };
    case "fora_do_mandato":
      return { tone: "ochre", text: `${PHASE_LABEL[n.phase]} está fora da autorização atual`, busy: false };
    case "concluido":
      // D38: pronto é pronto; mudanças vêm pela conversa, não por uma etapa de "revisão".
      return { tone: "sage", text: s.messages.some((m) => m.simulated) ? "Empresa pronta (simulação)" : "Empresa pronta", busy: false };
    case "execucao_ativa":
      if (n.state === "running") return { tone: "ember", text: `Trabalhando: ${PHASE_DOING[n.phase] ?? n.phase}`, busy: true };
      if (n.state === "queued") return { tone: "ember", text: `Na fila: ${PHASE_LABEL[n.phase] ?? n.phase}`, busy: true };
      if (n.state === "paused") return { tone: "ochre", text: `Pausado em ${PHASE_LABEL[n.phase] ?? n.phase}`, busy: false };
      if (n.state === "cancel_requested") return { tone: "ochre", text: "Cancelando a tarefa atual", busy: true };
      if (n.state === "budget_blocked") return { tone: "danger", text: "Parado por falta de saldo", busy: false };
      return { tone: "ochre", text: "Aguardando sua decisão", busy: false };
    case "executar": {
      const last = s.runs[0];
      if (last && ["failed", "cancelled"].includes(last.state)) {
        return { tone: "danger", text: last.state === "failed" ? "Parado: a última tarefa falhou" : "Parado: tarefa cancelada", busy: false, stalled: true };
      }
      return { tone: "ember", text: `Preparando: ${PHASE_LABEL[n.phase] ?? n.phase}`, busy: true };
    }
  }
}
