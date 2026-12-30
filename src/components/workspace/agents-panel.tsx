"use client";

import { useCallback, useState } from "react";
import { usePolling } from "../hooks";
import { Button, Chip } from "../ui";
import { dateTime as when, usd } from "@/lib/ui/format";
import { api } from "./api";

// Aba "Agentes" (A1, D32): em empresa fictícia, laboratório com todos os agentes; em empresa real,
// só os agentes avaliados e liberados nesta versão. Cada execução é pedida pelo
// titular, tem teto de verba, uma chamada de modelo, critérios de qualidade e histórico. O agente
// só analisa o contexto, registra conclusões e propõe tarefas internas.

type Gate = { id: string; hard: boolean; passed: boolean; detail?: string };
type Output = {
  resumo: string; limites: string;
  leitura: { afirmacao: string; classificacao: string; campos: string[] }[];
  lacunas: { campo: string; descricao: string; pergunta: string }[];
  inconsistencias: { descricao: string }[];
  hipoteses: { hipotese: string; como_validar: string; risco: string }[];
  tarefas: { titulo: string; tipo: string }[];
  alertas: { tipo: string; descricao: string }[];
};
type Run = { id: string; agent_id: string; model: string; objective: string; trigger: string; status: string; skip_reason: string | null; context_version: number | null;
  model_calls: number; max_model_calls: number; cap_micros: string; result: (Output & { bruto?: string }) | null; quality: { passed: boolean; gates: Gate[] } | null;
  usage: { inputTokens?: number; cachedInputTokens?: number; outputTokens?: number } | null; simulated: boolean | null; cost_micros: string; error: string | null;
  created_at: string; finished_at: string | null };
type Agent = { id: string; role: string; description: string; model: string; perRunCapMicros: string; defaultObjective: string; releasedForReal: boolean };
type State = { dataClass: "real" | "sintetica" | null; provider: { mode: "mock" | "real"; anthropicConfigured: boolean }; agents: Agent[];
  context: { version: number; content: Record<string, string>; origin: string } | null; runs: Run[];
  tasks: { id: string; title: string; kind: string; status: string }[]; tenantBudget: { cap_micros: string; reserved_micros: string; spent_micros: string } | null };

const STATUS: Record<string, [string, "sage" | "danger" | "ochre" | "neutral"]> = {
  enfileirada: ["na fila", "neutral"], executando: ["executando", "ochre"], concluida: ["aceita nos critérios", "sage"],
  reprovada: ["reprovada nos critérios", "danger"], falhou: ["falhou", "danger"], pulada: ["pulada", "neutral"], cancelada: ["cancelada", "neutral"],
};
const CLASS: Record<string, string> = { fato_do_contexto: "fato do contexto", inferencia: "inferência", hipotese: "hipótese" };
const SKIP: Record<string, string> = { contexto_sem_mudanca: "nada mudou desde a última revisão aceita; nenhuma chamada de modelo" };

export function AgentsPanel({ companyId, role }: { companyId: string; role: string }) {
  const base = `/api/companies/${companyId}/agents`;
  const [s, setS] = useState<State | null>(null);
  const [agentId, setAgentId] = useState("analista_contexto");
  const [objective, setObjective] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "danger" | "sage"; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await api<State>(base);
    if (r.ok) setS(r.data);
  }, [base]);
  const working = !!s?.runs.some((r) => ["enfileirada", "executando"].includes(r.status));
  usePolling(load, working ? 2000 : 10000);

  if (!s) return <p className="text-sm text-muted">Carregando…</p>;
  const synthetic = s.dataClass === "sintetica";
  // Empresa real: só agentes avaliados e liberados nesta versão (D32).
  const agents = synthetic ? s.agents : s.agents.filter((a) => a.releasedForReal);
  if (agents.length === 0) {
    return <p className="text-sm text-ink-soft">Nenhum agente foi liberado ainda para empresas reais. Eles são avaliados antes em empresas <strong>fictícias de teste</strong> (qualidade, segurança e custo).</p>;
  }
  const agent = agents.find((a) => a.id === agentId) ?? agents[0];
  const real = s.provider.mode === "real" && s.provider.anthropicConfigured;

  async function run() {
    setBusy(true);
    setMsg(null);
    const r = await api(base, { agentId: agent.id, objective: objective.trim() || agent.defaultObjective, clientId: crypto.randomUUID() });
    setBusy(false);
    if (!r.ok) return setMsg({ tone: "danger", text: r.message });
    setMsg({ tone: "sage", text: "Execução iniciada. O resultado aparece aqui e na conversa." });
    void load();
  }

  return (
    <div className="space-y-5 text-sm">
      <div className="space-y-1 rounded-xl border border-ochre/40 bg-paper-raised p-3">
        <div className="flex flex-wrap items-center gap-2"><strong>{synthetic ? "Laboratório de agentes" : "Agentes de IA"}</strong>{synthetic ? <Chip tone="ochre">empresa fictícia</Chip> : <Chip tone="sage">avaliado e liberado</Chip>}
          <Chip tone={real ? "ember" : "neutral"}>{real ? "IA real (consome verba)" : "modo simulado (sem custo)"}</Chip></div>
        <p className="text-ink-soft">O agente lê só o contexto desta empresa, registra a análise e propõe tarefas para você decidir. Ele não pesquisa na internet, não mexe em código, contas ou limites e não executa nada fora daqui. O que não está no contexto aparece como hipótese ou como lacuna.</p>
        {s.tenantBudget && <p className="text-xs text-muted">Verba de IA desta conta: {usd(s.tenantBudget.spent_micros)} gastos de {usd(s.tenantBudget.cap_micros)}{Number(s.tenantBudget.reserved_micros) > 0 && ` (${usd(s.tenantBudget.reserved_micros)} reservados)`}.</p>}
      </div>
      {msg && <p role={msg.tone === "danger" ? "alert" : "status"} className={`rounded-lg px-3 py-2 ${msg.tone === "danger" ? "bg-danger-tint text-danger" : "bg-sage-tint text-sage"}`}>{msg.text}</p>}

      {role === "owner" && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run(); }}>
          <label className="block font-medium">Agente
            <select value={agent.id} onChange={(e) => setAgentId(e.target.value)} className="mt-1 block w-full rounded-lg border border-line-strong bg-paper-raised p-2">
              {agents.map((a) => <option key={a.id} value={a.id}>{a.role}</option>)}
            </select>
          </label>
          <p className="text-xs text-muted">{agent.description} Modelo: {agent.model}. Até {usd(agent.perRunCapMicros)} por execução, uma chamada de modelo.</p>
          <label className="block font-medium">Pedido
            <textarea rows={3} maxLength={2000} value={objective} placeholder={agent.defaultObjective} onChange={(e) => setObjective(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-line-strong bg-paper-raised p-2" />
          </label>
          <Button type="submit" disabled={busy || working}>{working ? "Executando…" : real ? `Executar (até ${usd(agent.perRunCapMicros)})` : "Executar (simulado, sem custo)"}</Button>
        </form>
      )}

      {s.context && (
        <details className="rounded-xl border border-line p-3">
          <summary className="cursor-pointer font-medium">Contexto da empresa (v{s.context.version}, {s.context.origin === "sintetico" ? "sintético" : "do fundador"})</summary>
          <dl className="mt-2 space-y-1 text-xs">{Object.entries(s.context.content).map(([k, v]) => <div key={k}><dt className="inline font-medium">{k}: </dt><dd className="inline text-ink-soft">{v}</dd></div>)}</dl>
        </details>
      )}

      <section aria-label="Execuções" className="space-y-2">
        <h3 className="font-semibold">Execuções ({s.runs.length})</h3>
        {s.runs.length === 0 && <p className="text-muted">Nenhuma execução ainda.</p>}
        {s.runs.map((r) => <RunCard key={r.id} r={r} />)}
      </section>

      {s.tasks.length > 0 && (
        <section aria-label="Tarefas propostas" className="space-y-1">
          <h3 className="font-semibold">Tarefas propostas pelos agentes</h3>
          <p className="text-xs text-muted">Propostas para você decidir (na aba Rotinas). Nenhuma é executada automaticamente.</p>
          <ul className="list-disc pl-5">{s.tasks.map((t) => <li key={t.id}>{t.title} <span className="text-xs text-muted">· {t.kind} · {t.status}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

function RunCard({ r }: { r: Run }) {
  const [label, tone] = STATUS[r.status] ?? [r.status, "neutral"];
  const o = r.result && !r.result.bruto ? r.result : null;
  const failed = (r.quality?.gates ?? []).filter((g) => g.hard && !g.passed);
  return (
    <article className="space-y-2 rounded-xl border border-line bg-paper-raised p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={tone}>{label}</Chip>
        {r.simulated && <Chip>simulação</Chip>}
        <span className="text-xs text-muted">{when(r.created_at)} · {r.trigger === "rotina" ? "Turno da noite" : "pedido seu"} · {r.agent_id}</span>
      </div>
      <p className="text-xs text-muted">
        {r.simulated
          ? `Nenhum modelo chamado (simulação; modelo previsto: ${r.model}) · custo ${usd(r.cost_micros)}`
          : <>Modelo {r.model} · {r.model_calls}/{r.max_model_calls} chamada · {r.usage ? `${r.usage.inputTokens ?? 0} tokens de entrada${r.usage.cachedInputTokens ? ` (${r.usage.cachedInputTokens} em cache)` : ""}, ${r.usage.outputTokens ?? 0} de saída · ` : ""}
            custo {usd(r.cost_micros)} de até {usd(r.cap_micros)}</>}
        {r.context_version ? ` · contexto v${r.context_version}` : ""}
      </p>
      {r.skip_reason && <p className="text-ink-soft">{SKIP[r.skip_reason] ?? r.skip_reason}</p>}
      {r.error && <p className="text-danger">{r.error}</p>}
      {failed.length > 0 && <p className="text-danger">Não aceito: {failed.map((g) => `${g.id}${g.detail ? ` (${g.detail})` : ""}`).join("; ")}.</p>}
      {o && (
        <div className="space-y-2">
          <p>{o.resumo}</p>
          {o.lacunas.length > 0 && <div><h4 className="font-medium">O que falta saber</h4><ul className="list-disc pl-5">{o.lacunas.map((l, i) => <li key={i}>{l.pergunta || l.descricao} <span className="text-xs text-muted">({l.campo})</span></li>)}</ul></div>}
          <details><summary className="cursor-pointer">Leitura do contexto ({o.leitura.length})</summary>
            <ul className="list-disc pl-5">{o.leitura.map((l, i) => <li key={i}>{l.afirmacao} <span className="text-xs text-muted">· {CLASS[l.classificacao] ?? l.classificacao}{l.campos.length ? ` · ${l.campos.join(", ")}` : ""}</span></li>)}</ul></details>
          {o.inconsistencias.length > 0 && <div><h4 className="font-medium">Inconsistências</h4><ul className="list-disc pl-5">{o.inconsistencias.map((x, i) => <li key={i}>{x.descricao}</li>)}</ul></div>}
          {o.hipoteses.length > 0 && <details><summary className="cursor-pointer">Hipóteses para validar ({o.hipoteses.length}): não são fatos nem pesquisa</summary>
            <ul className="list-disc pl-5">{o.hipoteses.map((h, i) => <li key={i}>{h.hipotese} <span className="text-xs text-muted">· validar: {h.como_validar} · risco: {h.risco}</span></li>)}</ul></details>}
          {o.alertas.length > 0 && <p className="text-ochre">Alertas: {o.alertas.map((a) => a.descricao).join(" · ")}</p>}
          <p className="text-xs text-muted">Limites: {o.limites}</p>
        </div>
      )}
      {r.result?.bruto && <details><summary className="cursor-pointer text-xs">Resposta fora do formato (guardada para diagnóstico)</summary><pre className="whitespace-pre-wrap text-xs">{r.result.bruto}</pre></details>}
      <details><summary className="cursor-pointer text-xs">Pedido e critérios</summary>
        <p className="text-xs text-ink-soft">{r.objective}</p>
        <ul className="text-xs">{(r.quality?.gates ?? []).map((g) => <li key={g.id}>{g.passed ? "✓" : "✗"} {g.id}{g.hard ? "" : " (orientativo)"}{g.detail ? `: ${g.detail}` : ""}</li>)}</ul>
      </details>
    </article>
  );
}
