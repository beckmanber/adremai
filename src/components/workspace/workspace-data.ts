"use client";

import { useCallback, useRef, useState } from "react";
import { usePolling } from "../hooks";
import { api } from "./api";
import type { ClientTask } from "./task-card";

// Dados dos módulos do workspace, lidos das APIs que já existem (RLS do usuário no servidor).
// Cada fonte falha de forma independente: um módulo com erro não derruba os outros.

export type Routine = { id: string; kind: string; name: string; status: string; next_run_at: string | null; timezone: string; tools?: string[];
  schedule?: { frequency: string; time?: string } };
export type Occurrence = { id: string; routine_id: string; status: string; scheduled_for: string; summary: string | null; cost_micros: string };
export type AgentRun = { id: string; agent_id: string; model: string; objective: string; trigger: string; status: string; skip_reason: string | null; simulated: boolean | null;
  cost_micros: string; cap_micros: string; result: Record<string, unknown> | null; quality: { passed: boolean; gates: { id: string; hard: boolean; passed: boolean; detail?: string }[] } | null;
  usage: Record<string, unknown> | null; error: string | null; created_at: string; finished_at: string | null; context_version: number | null; model_calls: number; max_model_calls: number };
export type BuildSummary = {
  specs: { id: string; version: number; status: string }[];
  builds: { id: string; version: number; status: string; execution: string }[];
  releases: { id: string; status: string }[];
  previews: { id: string; status: string; expires_at: string }[];
  deployments: { id: string; status: string; simulated: boolean; url: string | null; kind: string }[];
  runs: { id: string; phase: string; state: string }[];
};

type Source<T> = { data: T | null; error: string | null };
export type WorkspaceData = {
  tasks: Source<{ tasks: ClientTask[] }>;
  routines: Source<{ routines: Routine[]; occurrences: Occurrence[] }>;
  agents: Source<{ dataClass: string | null; runs: AgentRun[]; provider: { mode: string }; agents: { id: string; releasedForReal: boolean }[] }>;
  build: Source<BuildSummary>;
};

const empty = <T,>(): Source<T> => ({ data: null, error: null });

export function useWorkspaceData(companyId: string, busy: boolean) {
  const base = `/api/companies/${companyId}`;
  const [d, setD] = useState<WorkspaceData>({ tasks: empty(), routines: empty(), agents: empty(), build: empty() });
  const inFlight = useRef(false);
  const again = useRef(false);
  const load = useCallback(async (): Promise<void> => {
    // Pedido durante uma leitura em andamento não é descartado: a leitura repete logo depois (ex.: tarefa recém-criada).
    if (inFlight.current) { again.current = true; return; }
    inFlight.current = true;
    do {
      again.current = false;
      const [tasks, routines, agents, build] = await Promise.all([
        api<{ tasks: ClientTask[] }>(`${base}/tasks`), api<{ routines: Routine[]; occurrences: Occurrence[] }>(`${base}/routines`),
        api<{ dataClass: string | null; runs: AgentRun[]; provider: { mode: string }; agents: { id: string; releasedForReal: boolean }[] }>(`${base}/agents`), api<BuildSummary>(`${base}/build/state`),
      ]);
      const src = <T,>(r: Awaited<ReturnType<typeof api<T>>>, prev: Source<T>): Source<T> => (r.ok ? { data: r.data, error: null } : { data: prev.data, error: r.message });
      setD((p) => ({ tasks: src(tasks, p.tasks), routines: src(routines, p.routines), agents: src(agents, p.agents), build: src(build, p.build) }));
    } while (again.current);
    inFlight.current = false;
  }, [base]);

  const working = busy || !!d.agents.data?.runs.some((r) => ["enfileirada", "executando"].includes(r.status))
    || !!d.routines.data?.occurrences.some((o) => ["enfileirada", "executando"].includes(o.status));
  usePolling(load, working ? 2500 : 10000);
  return { data: d, reload: load };
}
