"use client";

import { useState } from "react";
import { api } from "./api";
import { Icon, ErrorNote, Loading, Section, StatusText, Switch } from "./kit";
import type { WorkspaceData } from "./workspace-data";

// Rotinas no próprio painel (fundador, 09/11/2026): nada de gaveta lateral; chaves que ligam e desligam, no
// mesmo desenho das tarefas. "Night Shift" passa a se chamar "Turno da noite". Cada chave chama a API real
// (criar, pausar, retomar, mudar ferramentas, renovar); o servidor confere titular, mandato e ferramentas.

type Routine = NonNullable<WorkspaceData["routines"]["data"]>["routines"][number];

const hhmm = (r: Routine) => (r.schedule && "time" in r.schedule ? r.schedule.time : null);
const nextText = (iso: string | null, tz: string) => {
  if (!iso) return null;
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit" }).format(d);
  const today = new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit" }).format(new Date());
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(d);
  return `${day === today ? "hoje" : day} às ${time}`;
};

export function RoutinesCard({ companyId, role, data, onChanged }: { companyId: string; role: string; data: WorkspaceData; onChanged: () => void }) {
  const base = `/api/companies/${companyId}/routines`;
  const owner = role === "owner";
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "danger" | "sage"; text: string } | null>(null);
  const [help, setHelp] = useState(false);
  const routines = data.routines.data?.routines.filter((r) => r.status !== "cancelada") ?? [];
  const night = routines.find((r) => r.kind === "night_shift");
  const running = !!night && !!data.routines.data?.occurrences.some((o) => o.routine_id === night.id && ["enfileirada", "executando"].includes(o.status));
  // Valor pedido pela pessoa, mostrado na hora até a leitura do servidor confirmar (banco remoto pode demorar).
  const [want, setWant] = useState<{ night?: boolean; advance?: boolean }>({});
  const on = want.night ?? night?.status === "ativa";
  const advance = want.advance ?? !!night?.tools?.includes("pipeline.advance");
  const time = night ? hhmm(night) : "00:00";

  async function act(key: string, path: string, body: unknown, method: "POST" | "PATCH" = "POST", okText?: string, wish?: { night?: boolean; advance?: boolean }) {
    setBusy(key);
    setMsg(null);
    if (wish) setWant((w) => ({ ...w, ...wish }));
    const r = await api<{ status?: string }>(path, body, method);
    setBusy(null);
    // Recusado: volta ao estado real. Aceito: o pedido vale até a próxima leitura confirmar.
    if (wish) setTimeout(() => setWant((w) => Object.fromEntries(Object.entries(w).filter(([k]) => !(k in wish)))), r.ok ? 15_000 : 0);
    if (!r.ok) setMsg({ tone: "danger", text: r.message });
    else if (r.data?.status === "pulada") setMsg({ tone: "danger", text: "O ciclo não rodou agora: há algo bloqueando (veja as tarefas)." });
    else if (okText) setMsg({ tone: "sage", text: okText });
    onChanged();
  }

  // Recém-criado e ainda não lido do servidor: a chave espera a rotina aparecer (sem ela, desligar não teria o que pausar).
  function toggleNight(v: boolean) {
    const w = { night: v };
    if (v && !night) return act("night", base, { kind: "night_shift" }, "POST", undefined, w);
    if (!night) return;
    // A ação segue o que a pessoa pediu (pausar e retomar são idempotentes no servidor), não a última leitura,
    // que pode estar atrasada logo depois de outra mudança.
    if (v && night.status === "requer_renovacao") return act("night", `${base}/${night.id}`, {}, "PATCH", undefined, w);
    return act("night", `${base}/${night.id}/control`, { action: v ? "resume" : "pause" }, "POST", undefined, w);
  }

  function toggleAdvance(v: boolean) {
    if (!night) return;
    const tools = v ? [...new Set([...(night.tools ?? []), "pipeline.advance"])] : (night.tools ?? []).filter((t) => t !== "pipeline.advance");
    return act("advance", `${base}/${night.id}`, { tools }, "PATCH", undefined, { advance: v });
  }

  const status = !night && !on ? ["Desativado", "neutral"] as const
    : on ? ["Ativado", "sage"] as const
    : !night ? ["Desativado", "neutral"] as const
    : night.status === "requer_renovacao" ? ["Autorização vencida", "danger"] as const : ["Pausado", "ochre"] as const;

  return (
    <Section title="Rotinas" id="rotinas">
      {data.routines.error && <ErrorNote e={data.routines.error} />}
      {!data.routines.data && !data.routines.error ? <Loading /> : (
        <ul className="space-y-2">
          <li className="rounded-lg border border-line-strong bg-paper-raised px-3 py-2.5 shadow-[0_1px_0_var(--color-line-strong)]">
            <div className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <Icon name="moon" className="text-ember-strong" /><span className="text-[15px] font-semibold leading-snug">Turno da noite</span>

                </span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <StatusText tone={status[1]}>{running ? "Rodando agora" : status[0]}</StatusText>
                  {on && night && <span className="text-xs text-muted">próximo ciclo: {nextText(night.next_run_at, night.timezone) ?? "—"}</span>}
                </span>
              </span>
              <Switch on={on} disabled={!owner || busy !== null || running || (!night && want.night === true)} label="Turno da noite" onChange={toggleNight} />
            </div>
            <button className="routine-help" type="button" aria-expanded={help} aria-controls="turno-ajuda" onClick={()=>setHelp(!help)}>
              Como funciona <Icon name="chevron" />
            </button>
            {help && (
              <p id="turno-ajuda" className="mt-2 border-t border-line pt-2 text-sm leading-relaxed text-ink-soft">
                Uma vez por dia, {time === "00:00" ? "por volta da meia-noite" : `por volta das ${time}`} no horário da sua empresa, o Adremai faz o trabalho recorrente previsto para o dia: revisa as pendências,
                prepara as próximas tarefas e encerra prévias vencidas. Se a tarefa da noite estiver ligada, ele também continua a criação da empresa de onde parou.
                Quando o ciclo termina, o Adremai manda um resumo na conversa.
              </p>
            )}
            {running && <p className="mt-1 text-xs text-muted">Ciclo em andamento: as chaves voltam quando ele terminar (mudar agora interromperia o ciclo).</p>}
            {night && (
              <div className="mt-2 flex items-center gap-3 border-t border-line pt-2">
                <span className="min-w-0 flex-1 text-sm">Tarefa da noite <span className="text-muted">· continuar a criação</span></span>
                <Switch on={advance} disabled={!owner || busy !== null || !on || running} label="Tarefa da noite" onChange={toggleAdvance} />
              </div>
            )}
          </li>
        </ul>
      )}
      {owner && on && night && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="routine-run" disabled={busy !== null || running} onClick={() => act("run", `${base}/${night.id}/run`, { confirm: true }, "POST", "Ciclo iniciado. O resumo chega na conversa.")}>
            <Icon name="play" />{running ? "Em execução" : busy === "run" ? "Iniciando…" : "Executar agora"}
          </button>
        </div>
      )}
      {!owner && <p className="mt-2 text-xs text-muted">Só o titular da conta liga ou desliga rotinas.</p>}
      {msg && <p role={msg.tone === "danger" ? "alert" : "status"} className={`mt-2 text-xs ${msg.tone === "danger" ? "text-danger" : "text-sage"}`}>{msg.text}</p>}
    </Section>
  );
}
