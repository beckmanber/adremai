"use client";

import type { Block } from "@/lib/documents/model";
import { ErrorWithPlans } from "@/components/plans/paywall-note";
import { DELIVERY, templateOf, type Executor } from "@/lib/tasks/catalog";
import { api } from "./api";
import { DocHeader, ReaderBlocks } from "./details";
import { Overlay } from "./overlay";

// Tarefas que o Adremai faz sozinho (fundador, 09/11/2026, D44). Na fila, só o título e o estado; ao clicar, um
// pop-up pequeno explica a tarefa e oferece Ativar, Ativar depois ou Apagar. O cliente nunca marca como feita:
// "feita" vem da execução no banco.

export type ClientTask = {
  id: string; title: string; description: string; status: string; priority: number; createdAt: string; closedAt: string | null;
  executor: Executor; modelo: string; categoria: string; simulated: boolean;
  state: "a_fazer" | "na_fila" | "em_andamento" | "feita"; lastFailure: string | null;
  analysisRunId: string | null; entrega: { titulo: string; resumo: string; documento: Block[] } | null;
};

const MARK: Record<ClientTask["state"], [string, string]> = {
  a_fazer: ["", ""], na_fila: ["na fila", "text-ember-strong"], em_andamento: ["fazendo…", "text-ink"], feita: ["feita", "text-sage"],
};

export function TaskTile({ t, onOpen }: { t: ClientTask; onOpen: () => void }) {
  const [label, tone] = MARK[t.state] ?? ["", ""];
  return (
    <li>
      <button onClick={onOpen} className="flex w-full items-center gap-3 rounded-lg border border-line-strong bg-paper-raised px-3 py-2.5 text-left shadow-[0_1px_0_var(--color-line-strong)] transition-colors hover:border-ink focus-visible:border-ink">
        <span className="line-clamp-1 min-w-0 flex-1 text-[15px] font-semibold leading-snug">{t.title}</span>
        {t.state === "em_andamento" && <span aria-hidden className="size-2 shrink-0 animate-pulse rounded-full bg-ink" />}
        {label && <span className={`shrink-0 font-mono text-[11px] font-semibold tracking-wide uppercase ${tone}`}>{label}</span>}
      </button>
    </li>
  );
}

/** Mudança otimista na fila enquanto o servidor confirma (o banco de produção é remoto e pode demorar). */
export type TaskOverride = "removida" | "em_andamento" | "na_fila";

export function TaskModal({ inline = false, t, companyId, owner, canDiscard, onClose, onChanged, onOpenResult, onOptimistic }: {
  inline?: boolean; t: ClientTask; companyId: string; owner: boolean; canDiscard: boolean; onClose: () => void; onChanged: () => void; onOpenResult: () => void;
  /** Aplica a mudança na hora; `null` desfaz (servidor recusou) com a mensagem. */
  onOptimistic: (id: string, o: TaskOverride | null, error?: string) => void;
}) {
  async function act(action: "ativar" | "depois" | "apagar") {
    if (action === "apagar" && !confirm("Apagar esta tarefa? Ela sai da fila e não volta; outra entra no lugar.")) return;
    // Fecha na hora e mostra o resultado esperado; se o servidor recusar, a fila volta e o motivo aparece.
    onOptimistic(t.id, action === "apagar" ? "removida" : action === "depois" ? "na_fila" : "em_andamento");
    onClose();
    const r = await api<{ started?: string }>(`/api/companies/${companyId}/tasks/${t.id}`, { action });
    if (!r.ok) return onOptimistic(t.id, null, r.message);
    if (r.data?.started === "fila") onOptimistic(t.id, "na_fila");
    onChanged();
  }
  const busy: string | null = null;
  const error: string | null = null;
  const btn = "min-h-10 flex-1 rounded border px-3 font-mono text-[12px] tracking-widest uppercase disabled:opacity-50";
  const content = (
      <div className="space-y-4">
        <p className="text-[15px] leading-relaxed text-ink-soft">{t.description}</p>
        <p className="text-sm"><span className="text-muted">Você recebe: </span>{DELIVERY[t.executor]}</p>
        {t.state !== "feita" && !t.simulated && templateOf(t.modelo) && (() => {
          const n = templateOf(t.modelo)!.creditos;
          return <p className="text-sm"><span className="text-muted">Custo: </span>deve custar {n} {n === 1 ? "crédito" : "créditos"}. Se não ficar pronta, o crédito volta.</p>;
        })()}
        {t.state === "na_fila" && <p className="text-sm text-ember-strong">Na fila: o Adremai começa assim que terminar a tarefa atual.</p>}
        {t.state === "em_andamento" && <p className="text-sm text-ink">O Adremai está fazendo esta tarefa agora. Pode fechar a página; ele avisa quando terminar.</p>}
        {t.state === "feita" && <p className="text-sm text-sage">Feita{t.closedAt ? ` em ${new Date(t.closedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : ""}{t.simulated ? " · simulação" : ""}.</p>}
        {t.lastFailure && t.state !== "feita" && <p className="text-xs text-muted">A última tentativa não passou nos critérios de qualidade, e nada foi entregue. Você pode ativar de novo.</p>}
        {error && <ErrorWithPlans message={error} />}
        {t.state === "feita" ? (
          (t.entrega || t.analysisRunId) && <button onClick={onOpenResult} className={`${btn} w-full border-ink bg-ink text-paper-raised`}>Ver entrega</button>
        ) : t.state !== "em_andamento" && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => act("ativar")} disabled={!owner || busy !== null} className={`${btn} border-ink bg-ink text-paper-raised hover:bg-ink/90`}>
              {busy === "ativar" ? "Ativando…" : t.state === "na_fila" ? "Ativar agora" : "Ativar tarefa"}</button>
            {t.state === "a_fazer" && <button onClick={() => act("depois")} disabled={!owner || busy !== null} className={`${btn} border-ink bg-paper-raised hover:bg-paper-sunken`}>
              {busy === "depois" ? "…" : "Ativar depois"}</button>}
            <button onClick={() => act("apagar")} disabled={!canDiscard || busy !== null} className={`${btn} border-line-strong bg-paper-raised text-ink-soft hover:border-danger hover:text-danger`}>
              {busy === "apagar" ? "Apagando…" : "Apagar tarefa"}</button>
          </div>
        )}
        {!owner && t.state !== "feita" && <p className="text-xs text-muted">Só o titular da conta ativa tarefas.</p>}
      </div>
  );
  return inline ? <><h3 className="mb-3 font-semibold">{t.title}</h3>{content}</> : <Overlay variant="modal" title={t.title} onClose={onClose}>{content}</Overlay>;
}

/** Entrega escrita de uma tarefa, no leitor de documentos. */
export function DeliveryView({ t }: { t: ClientTask }) {
  if (!t.entrega) return <p className="text-sm text-muted">Entrega não encontrada.</p>;
  return (
    <article className="space-y-6" aria-label={t.entrega.titulo}>
      <DocHeader title={t.entrega.titulo} kind={`Entrega · ${t.categoria}`} filedAt={t.closedAt ?? t.createdAt} />
      {t.simulated && <p className="text-xs text-ochre">Entrega simulada: gerada sem modelo de IA, não vale como real.</p>}
      <ReaderBlocks blocks={t.entrega.documento} />
    </article>
  );
}

/** "Ver todas": fila e feitas, sem tarefa do cliente. */
export function AllTasks({ tasks, onOpen }: { tasks: ClientTask[]; onOpen: (id: string) => void }) {
  const open = tasks.filter((t) => t.state !== "feita");
  const done = tasks.filter((t) => t.state === "feita");
  return (
    <div className="space-y-6">
      <section className="space-y-2"><h3 className="text-sm font-semibold">Na fila do Adremai ({open.length})</h3>
        <ul className="space-y-2">{open.map((t) => <TaskTile key={t.id} t={t} onOpen={() => onOpen(t.id)} />)}</ul></section>
      {done.length > 0 && <section className="space-y-2"><h3 className="text-sm font-semibold">Feitas ({done.length})</h3>
        <ul className="space-y-2">{done.map((t) => <TaskTile key={t.id} t={t} onOpen={() => onOpen(t.id)} />)}</ul></section>}
    </div>
  );
}
