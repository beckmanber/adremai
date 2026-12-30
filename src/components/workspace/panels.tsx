"use client";

import { useState, type FormEvent } from "react";
import type { CompanyState } from "@/lib/app/state";
import {
  KIND_LABEL, PHASE_LABEL, PHASES, RUN_STATE_LABEL, TOPIC_HINT, TOPIC_LABEL,
} from "@/lib/ui/labels";
import { Button, Chip, Spinner } from "../ui";
import { api } from "./api";
import { statusOf } from "./status";

type P = { state: CompanyState; onChange: () => void };

const PRODUCES: Record<string, string[]> = {
  discovery: ["estrategia"], research: ["pesquisa"], naming: ["nome"], branding: ["marca"],
  copy: ["voz_textos", "aquisicao"], building: ["produto"], reviewing: [],
};

function useAction(onChange: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run(key: string, path: string, body: unknown) {
    setBusy(key);
    setError(null);
    const r = await api(path, body);
    setBusy(null);
    if (!r.ok) setError(r.message);
    else onChange();
    return r;
  }
  return { busy, error, run };
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">{error}</p> : null;
}

// ---------------------------------------------------------------------------

export function ProgressPanel({ state, onChange }: P) {
  const { busy, error, run } = useAction(onChange);
  const status = statusOf(state);
  const valid = state.artifacts.filter((a) => a.status === "valido");
  const active = state.next.kind === "execucao_ativa" ? state.next : null;
  const base = `/api/companies/${state.company.id}`;
  const owner = state.role === "owner";
  // Controles valem para o trabalho da empresa; o servidor resolve qual tarefa está ativa.
  const canPause = status.busy && !(active && active.state === "cancel_requested");
  const canResume = state.next.kind === "em_espera" || active?.state === "paused";

  function phaseState(phase: string): { label: string; tone: "sage" | "ember" | "ochre" | "danger" | "neutral"; detail?: string } {
    if (active?.phase === phase) {
      return { label: RUN_STATE_LABEL[active.state] ?? active.state, tone: active.state === "running" || active.state === "queued" ? "ember" : "ochre" };
    }
    const outs = PRODUCES[phase];
    if (phase === "reviewing") {
      const ok = state.next.kind === "concluido";
      return ok ? { label: "concluída", tone: "sage" } : { label: "a fazer", tone: "neutral" };
    }
    const done = outs.every((k) => valid.some((a) => a.kind === k));
    const obsolete = outs.some((k) => state.artifacts.some((a) => a.kind === k && a.status === "obsoleto")) && !done;
    if (done) {
      const v = outs.length === 1
        ? `v${valid.find((a) => a.kind === outs[0])!.version}`
        : outs.map((k) => `${KIND_LABEL[k].toLowerCase()} v${valid.find((a) => a.kind === k)!.version}`).join(" · ");
      return { label: "concluída", tone: "sage", detail: v };
    }
    if (obsolete) return { label: "refazer", tone: "ochre", detail: "desatualizada por decisão nova" };
    return { label: "a fazer", tone: "neutral" };
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-line bg-paper-raised p-4">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">Agora</p>
        <p className="mt-1 flex items-center gap-2 font-medium">
          {status.busy && <Spinner label="Trabalhando" />}
          {status.text}
        </p>
        {state.activity && (
          <p className="mt-1 text-sm text-ink-soft">
            {state.activity.calls} de até {state.activity.maxCalls} chamadas · {state.activity.searches} busca(s) na web ·
            há {state.activity.minutes} min.
            A pesquisa é profunda: cada etapa pode levar vários minutos e continua no servidor se você fechar esta aba.
          </p>
        )}
        {owner && (
          <div className="mt-3 flex flex-wrap gap-2">
            {canPause && (
              <Button variant="secondary" disabled={!!busy} onClick={() => run("pause", `${base}/control`, { action: "pause" })}>
                {busy === "pause" ? "Pausando…" : "Pausar"}
              </Button>
            )}
            {canResume && (
              <Button disabled={!!busy} onClick={() => run("resume", `${base}/control`, { action: "resume" })}>
                {busy === "resume" ? "Retomando…" : "Retomar"}
              </Button>
            )}
            {active && active.state !== "cancel_requested" && (
              <Button variant="danger" disabled={!!busy} onClick={() => {
                if (confirm("Cancelar a tarefa atual? O que já foi concluído fica salvo.")) void run("cancel", `${base}/control`, { action: "cancel" });
              }}>
                Cancelar tarefa
              </Button>
            )}
          </div>
        )}
        {owner && status.stalled && (
          <Button className="mt-3" disabled={!!busy} onClick={() => run("retry", `${base}/pipeline`, { retry: true })}>
            {busy === "retry" ? "Retomando…" : "Tentar de novo"}
          </Button>
        )}
        <div className="mt-3"><ErrorLine error={error} /></div>
      </div>

      <ol className="space-y-1" aria-label="Etapas até a prévia">
        {PHASES.map((p, i) => {
          const s = phaseState(p);
          return (
            <li key={p} className="flex min-h-11 items-center gap-3 rounded-lg px-2 py-1.5">
              <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${
                s.tone === "sage" ? "bg-sage text-paper-raised" : s.tone === "ember" ? "bg-ember text-paper-raised" : "bg-paper-sunken text-muted"}`}>
                {s.tone === "sage" ? "✓" : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{PHASE_LABEL[p]}</span>
                {s.detail && <span className="block text-xs text-muted">{s.detail}</span>}
              </span>
              <Chip tone={s.tone}>{s.label}</Chip>
            </li>
          );
        })}
      </ol>
      <p className="text-xs leading-relaxed text-muted">
        Publicação, domínio e anúncios vêm depois da prévia, cada um com autorização própria. O tempo de cada etapa é estimativa, não promessa.
      </p>

      {state.runs.length > 0 && (
        <details className="rounded-xl border border-line bg-paper-raised p-3">
          <summary className="cursor-pointer text-sm font-medium">Histórico de tarefas ({state.runs.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {state.runs.map((r) => (
              <li key={r.id} className="flex justify-between gap-2 text-ink-soft">
                <span>{PHASE_LABEL[r.phase] ?? r.phase}</span>
                <span className="text-muted">{RUN_STATE_LABEL[r.state] ?? r.state} · {new Date(r.updatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

export function DecisionsPanel({ state, onChange, initialTopic }: P & { initialTopic?: string }) {
  const { busy, error, run } = useAction(onChange);
  // Aberto a partir de uma tarefa sugerida ("Definir a oferta"): já começa editando o tema.
  const [editing, setEditing] = useState<string | null>(initialTopic ?? null);
  const [value, setValue] = useState(() => (initialTopic ? state.decisions.find((d) => d.topic === initialTopic && d.status === "vigente")?.value ?? "" : ""));
  const [rationale, setRationale] = useState("");
  const owner = state.role === "owner";
  const current = (t: string) => state.decisions.find((d) => d.topic === t && d.status === "vigente");
  const history = state.decisions.filter((d) => d.status === "substituida");

  async function save(e: FormEvent, topic: string) {
    e.preventDefault();
    const r = await run(`d:${topic}`, `/api/companies/${state.company.id}/decisions`, { topic, value, ...(rationale.trim() ? { rationale } : {}) });
    if (r.ok) {
      setEditing(null);
      setValue("");
      setRationale("");
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">Mudar ideia, público, oferta, nome, direção ou voz revalida as entregas afetadas.</p>
      <ul className="space-y-2">
        {Object.keys(TOPIC_LABEL).map((t) => {
          const d = current(t);
          return (
            <li key={t} className="rounded-xl border border-line bg-paper-raised p-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold tracking-wide text-muted uppercase">{TOPIC_LABEL[t]}</p>
                  <p className={`mt-0.5 text-sm ${d ? "" : "text-muted italic"}`}>{d ? d.value : "Ainda não decidido"}</p>
                  {d && (
                    <p className="mt-1 text-xs text-muted">
                      v{d.version} · {d.by === "fundador" ? "decidido por você" : "escolha interna do seu cofundador"}
                    </p>
                  )}
                </div>
                {owner && editing !== t && (
                  <Button variant="ghost" onClick={() => { setEditing(t); setValue(d?.value ?? ""); setRationale(""); }}>
                    {d ? "Alterar" : "Definir"}
                  </Button>
                )}
              </div>
              {editing === t && (
                <form onSubmit={(e) => save(e, t)} className="mt-3 space-y-2">
                  <label className="block text-sm">
                    <span className="font-medium">{TOPIC_LABEL[t]}</span>
                    <span className="block text-xs text-muted">{TOPIC_HINT[t]}</span>
                    <textarea required maxLength={2000} rows={2} value={value} onChange={(e) => setValue(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-line-strong bg-paper-raised p-2 text-base" />
                  </label>
                  <label className="block text-sm">
                    <span className="font-medium">Motivo <span className="font-normal text-muted">(opcional)</span></span>
                    <input maxLength={4000} value={rationale} onChange={(e) => setRationale(e.target.value)}
                      className="mt-1 block min-h-11 w-full rounded-lg border border-line-strong bg-paper-raised px-2 text-base" />
                  </label>
                  <div className="flex gap-2">
                    <Button type="submit" disabled={!!busy || !value.trim()}>{busy ? "Registrando…" : "Registrar decisão"}</Button>
                    <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
                  </div>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <ErrorLine error={error} />
      {history.length > 0 && (
        <details className="rounded-xl border border-line bg-paper-raised p-3">
          <summary className="cursor-pointer text-sm font-medium">Decisões substituídas ({history.length})</summary>
          <ul className="mt-2 space-y-1 text-sm text-ink-soft">
            {history.map((d) => <li key={d.id}>{TOPIC_LABEL[d.topic]} v{d.version}: <span className="line-through">{d.value}</span></li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
