"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { ErrorWithPlans } from "@/components/plans/paywall-note";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CompanyState } from "@/lib/app/state";
import { suggestTasks, type Suggestion } from "@/lib/app/suggestions";
import { docKindLabel } from "@/lib/documents/views";
import { TOPIC_LABEL } from "@/lib/ui/labels";
import { ActivityTerminal, terminalText } from "../activity-terminal";
import { ambientLine } from "./terminal-ambient";
import { AppMenu } from "../app-menu";
import { Button, Chip } from "../ui";
import { AgentsPanel } from "./agents-panel";
import { SettingsDialog } from "./company-settings";
import { api } from "./api";
import { Conversation, MandateCard } from "./conversation";
import {
  docKey, DocRow, DocumentsLibrary, DocumentViewer, documentItems, latestDocumentItems, when, type DocRef, type Entrega,
} from "./details";
import { Overlay } from "./overlay";
import { DecisionsPanel, ProgressPanel } from "./panels";
import { ProductPanel } from "./product-panel";
import { Studio } from "./studio";
import { destinations, type Destination, WorkspaceNav } from "../workspace-nav";
import { RoutinesCard } from "./routines-card";
import { MetaAdsCard } from "./coming-cards";
import { Icon, ErrorNote, LinkBtn, Loading, Muted, Section, StatusText, ToolBtn } from "./kit";
import { XCard } from "./x-card";
import { PanelDnd, usePanelLayout, type PanelId } from "./layout";
import { AllTasks, DeliveryView, TaskModal, TaskTile, type ClientTask, type TaskOverride } from "./task-card";
import { SiteCard } from "./site-card";
import { statusOf } from "./status";
import { useWorkspaceData, type WorkspaceData } from "./workspace-data";

// Painel da empresa (D29, ADR 0011; D30, ADR 0012; D37; D38). O Adremai não é um chatbot. Sem módulo
// "Decisões": decisões aparecem nos documentos e nas tarefas que dependem delas.
// D38: terminal de atividade no topo (o "criando…" sai da conversa); tudo aparece pronto, sem pedir
// aprovação entrega por entrega: discordou, diz na conversa e o cofundador refaz. Colunas: Seu
// cofundador, O negócio e Site | Tarefas (fila sempre abastecida), Documentos e Rotinas; conversa lateral.
// Diagnóstico de agentes e avaliações ficam na área interna, nunca aqui.


type Open =
  | { t: "task"; id: string } | { t: "tasks" }
  | { t: "doc"; ref: DocRef } | { t: "docs" }
  | { t: "product" } | { t: "agents" } | { t: "decisions"; topic?: string } | { t: "work" } | { t: "confirmAgent" };

type RunState = { id: string; phase: "iniciando" | "iniciada" | "falhou"; text: string };

const AGENT_OBJECTIVE = "Analise o posicionamento desta empresa e proponha uma estratégia inicial de crescimento, deixando claro o que é fato do contexto, o que é hipótese e o que falta saber.";

export function CompanyWorkspace({ initial, operator = false, email = null, openDoc }: { initial: CompanyState; operator?: boolean; email?: string | null; openDoc?: string }) {
  const [state, setState] = useState(initial);
  const [open, setOpen] = useState<Open | null>(openDoc ? { t: "doc", ref: { type: "artefato", id: openDoc } } : null);
  const [settings, setSettings] = useState(false);
  const requested = useSearchParams().get("aba");
  const section = destinations.find(([key]) => key === requested)?.[0] ?? "overview";
  const [taskId,setTaskId] = useState<string | null>(null);
  function select(key: Destination) {
    const url = new URL(window.location.href);
    if (key === "overview") url.searchParams.delete("aba"); else url.searchParams.set("aba",key);
    window.history.pushState(null,"",url);
  }
  const [offline, setOffline] = useState(false);
  const [running, setRunning] = useState<RunState | null>(null);
  const inFlight = useRef(false);
  const again = useRef(false);
  const router = useRouter();
  const cid = initial.company.id;
  const synthetic = state.company.dataClass === "sintetica";
  const panel = usePanelLayout();

  const refresh = useCallback(async (): Promise<void> => {
    if (inFlight.current) { again.current = true; return; }
    inFlight.current = true;
    do {
      again.current = false;
      const r = await api<CompanyState>(`/api/companies/${cid}/state`);
      if (!r.ok && r.status === 401) { inFlight.current = false; return router.replace("/entrar"); }
      setOffline(!r.ok && r.status === 0);
      if (r.ok) setState(r.data);
    } while (again.current);
    inFlight.current = false;
  }, [cid, router]);

  const status = statusOf(state);
  // Troca a frase de espera a cada 7 s, só enquanto há trabalho (sem timer parado consumindo nada).
  const [ambientClock, setAmbientClock] = useState({ tick: 0, now: 0 });
  useEffect(() => {
    if (!status.busy) return;
    const id = setInterval(() => setAmbientClock((c) => ({ tick: c.tick + 1, now: Date.now() })), 7_000);
    return () => clearInterval(id);
  }, [status.busy]);
  const { data, reload } = useWorkspaceData(cid, status.busy);
  const refreshAll = useCallback(() => { void refresh(); void reload(); }, [refresh, reload]);
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, status.busy ? 1500 : 8000);
    return () => clearInterval(id);
  }, [status.busy, refresh]);

  const close = useCallback(() => { setOpen(null); refreshAll(); }, [refreshAll]);

  const suggestions = useMemo(() => suggestTasks({
    synthetic, role: state.role, nextKind: state.next.kind, nextTopic: state.next.kind === "aguardando_decisao" ? state.next.topic : undefined,
    specStatus: data.build.data?.specs[0]?.status,
    agentAvailable: synthetic || !!data.agents.data?.agents?.some((a) => a.id === "analista_contexto" && a.releasedForReal),
    agentBusy: !!data.agents.data?.runs.some((r) => ["enfileirada", "executando"].includes(r.status)),
  }), [state, data, synthetic]);

  /** Abre a ação REAL correspondente à sugestão; o que exige consentimento abre a confirmação. */
  function start(s: Suggestion) {
    switch (s.start.kind) {
      case "authorize": return setOpen({ t: "work" });
      case "decide": return setOpen({ t: "decisions", topic: s.start.topic });
      case "openProduct": return setOpen({ t: "product" });
      case "agentAnalysis": return setOpen({ t: "confirmAgent" });
    }
  }

  async function startAgent() {
    setRunning({ id: "analise", phase: "iniciando", text: "Iniciando…" });
    const r = await api(`/api/companies/${cid}/agents`, { agentId: "analista_contexto", objective: AGENT_OBJECTIVE, clientId: crypto.randomUUID() });
    if (!r.ok) { setRunning({ id: "analise", phase: "falhou", text: r.message }); return setOpen(null); }
    setRunning({ id: "analise", phase: "iniciada", text: "Análise em andamento (cerca de 30 s). Ela aparece em Documentos." });
    refreshAll();
    setOpen(null);
  }

  const tasks = data.tasks.data?.tasks ?? [];
  // Mudanças otimistas do pop-up da tarefa: valem até a lista do servidor refletir a mudança, por no máximo 2 min
  // (uma tarefa que falhou e voltou para a fila aparece de novo como "a fazer").
  const [overrides, setOverrides] = useState<Record<string, { o: TaskOverride; at: number }>>({});
  const [taskError, setTaskError] = useState<string | null>(null);
  const optimistic = useCallback((id: string, o: TaskOverride | null, error?: string) => {
    setOverrides((cur) => { const n = { ...cur }; if (o) n[id] = { o, at: Date.now() }; else delete n[id]; return n; });
    setTaskError(error ?? null);
  }, []);
  // Relógio só enquanto há mudança otimista pendente (sem timer parado).
  const [clock, setClock] = useState(0);
  const pending = Object.keys(overrides).length > 0;
  useEffect(() => {
    if (!pending) return;
    const id = setInterval(() => {
      const now = Date.now();
      setClock(now);
      // Descarta as mudanças vencidas: sem isso `pending` nunca volta a falso e o relógio roda para sempre.
      setOverrides((cur) => {
        const expired = Object.keys(cur).filter((k) => now - cur[k].at >= 120_000);
        if (!expired.length) return cur;
        const n = { ...cur };
        for (const k of expired) delete n[k];
        return n;
      });
    }, 10_000);
    return () => clearInterval(id);
  }, [pending]);
  const overrideOf = (t: ClientTask) => {
    const x = overrides[t.id];
    return x && (clock === 0 || clock - x.at < 120_000) && (x.o === "removida" || t.state === "a_fazer") ? x.o : null;
  };
  // Analista de contexto: real só com a versão liberada (D32); em empresa fictícia de avaliação, o
  // laboratório é ferramenta interna e só aparece para operadores.
  const analysisOffer = suggestions.find((x) => x.start.kind === "agentAnalysis" && (!synthetic || state.demo));
  const lab = synthetic && !state.demo && operator;
  // D38: no topo da fila só o que REALMENTE trava o trabalho (suggestions.ts).
  const actions = suggestions.filter((x) => x.start.kind !== "agentAnalysis");
  // D44: fila só com o que o Adremai faz sozinho; fazendo agora primeiro, depois a fila, depois o resto.
  const ORDER = { em_andamento: 0, na_fila: 1, a_fazer: 2, feita: 3 } as const;
  const queue = tasks.map((t) => { const o = overrideOf(t); return o && o !== "removida" ? { ...t, state: o as ClientTask["state"] } : t; })
    .filter((t) => t.state !== "feita" && overrideOf(t) !== "removida").sort((x, y) => ORDER[x.state] - ORDER[y.state]);
  const [proposing, setProposing] = useState<string | null>(null);
  async function proposeMore() {
    setProposing("…");
    const r = await api<{ added: number }>(`/api/companies/${cid}/tasks`, { propose: true });
    await reload();
    setProposing(!r.ok ? r.message : r.data.added ? null : "Sem novas propostas agora: escolha, conclua ou descarte uma da fila.");
  }

  const chat = state.messages.filter((m) => m.feed === "chat");
  const activity = state.messages.filter((m) => m.feed === "atividade").map((m) => ({ id: m.id, text: terminalText(m.body).text }));
  const terminal = status.busy && activity.length === 0 ? [{ id: "now", text: `${status.text}…` }] : activity;
  // Frase de espera enquanto uma etapa roda: o que ela faz, avisos verdadeiros e o tempo real da etapa.
  const activeRun = state.runs.find((r) => r.state === "running" || r.state === "queued");
  const ambient = status.busy ? ambientLine({ phase: state.next.kind === "execucao_ativa" ? state.next.phase : activeRun?.phase ?? null, tick: ambientClock.tick,
    simulated: state.messages.some((m) => m.simulated), startedAt: ambientClock.now ? activeRun?.createdAt ?? null : null, now: ambientClock.now }) : undefined;
  const ready = !status.busy && state.next.kind === "concluido" && !!state.site.preview;
  const SHOWN = 4;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-paper">
      <WorkspaceNav company={state.company.displayName} email={email} active={section} onSelect={select} />
      <header className="brand-nav company-nav">
        <Link href="/" aria-label="Portfólio Adremai" className="word-logo" />
        <h1>{state.company.displayName}</h1>
        {offline && <StatusText tone="danger">Sem conexão</StatusText>}
        <select className="mobile-section" aria-label="Área da empresa" value={section} onChange={e => select(e.target.value as Destination)}>{destinations.map(([key,label]) => <option value={key} key={key}>{label}</option>)}</select>
        <AppMenu operator={operator} email={email} onSettings={() => setSettings(true)} />
      </header>
      {settings && <SettingsDialog company={{ state, onChange: refreshAll }} onClose={() => { setSettings(false); refreshAll(); }} />}
      {/* Desktop: painel da empresa em duas colunas | conversa lateral. Celular: uma coluna e a conversa em tela própria. */}
      <div className="flex min-h-0 flex-1">
        <main aria-label="Painel da empresa" className={`company-main min-h-0 flex-1 overflow-y-auto ${section === "conversa" ? "hidden" : ""}`}>
          {section === "overview" && <div className="briefing" id="overview">
            <div className="brief-inner">
              <h2>Visão geral</h2>
              <p className="workspace-status">{synthetic && "Demonstração · "}{ready ? "Site disponível em prévia privada" : status.text}</p>
              <details className="brief-activity"><summary>Atividade do cofundador</summary>
                <ActivityTerminal lines={terminal} busy={status.busy} simulated={state.messages.some((m) => m.simulated)} ambient={ambient} />
              </details>
            </div>
          </div>
          }
          {/* Painel personalizável (10/11/2026): "Seu cofundador" fixo no topo; as demais seções trocam de lugar arrastando. */}
          <PanelDnd layout={panel.layout} onChange={panel.save}>{(wrap) => {
            const node: Record<PanelId, ReactNode> = {
              negocio: <>
              <BusinessCard state={state} analysis={analysisOffer ? () => setOpen({ t: "confirmAgent" }) : undefined}
                running={running?.id === "analise" ? running : null} />
              </>,
              site: <>
              <Section title="Site" id="site">
                <SiteCard state={state} onOpenDetails={() => setOpen({ t: "product" })} onChanged={refreshAll} />
              </Section>
              </>,
              midia: <Section title="Estúdio" id="midia"><ToolBtn onClick={() => select("estudio")}>Abrir estúdio</ToolBtn></Section>,
              tarefas: <>
              <Section title="Tarefas" id="tarefas">
                {data.tasks.error && <ErrorNote e={data.tasks.error} />}
                {actions.length > 0 && <ul className="-mx-2 mb-2">{actions.map((x) => <SuggestionRow key={x.id} s={x} onStart={start} />)}</ul>}
                {!data.tasks.data && !data.tasks.error ? <Loading /> : queue.length === 0 ? <Muted>Preparando as próximas tarefas…</Muted> : (
                  <ul className="space-y-2">{queue.slice(0, SHOWN).map((t) => <TaskTile key={t.id} t={t} onOpen={() => setOpen({ t: "task", id: t.id })} />)}</ul>
                )}
                {queue.length > SHOWN && <p className="mt-2 font-mono text-sm">+ {queue.length - SHOWN} {queue.length - SHOWN === 1 ? "tarefa" : "tarefas"}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {state.role !== "viewer" && <ToolBtn onClick={proposeMore} disabled={proposing === "…"}>{proposing === "…" ? "Pensando…" : "＋ Novas tarefas"}</ToolBtn>}
                  <button onClick={() => setOpen({ t: "tasks" })} aria-label="Ver todas as tarefas" className="ml-auto min-h-9 font-mono text-xs tracking-widest uppercase underline-offset-4 hover:underline">Ver todas</button>
                </div>
                {proposing && proposing !== "…" && <p role="status" className="mt-2 text-xs text-ink-soft">{proposing}</p>}
                {taskError && <ErrorWithPlans message={taskError} className="mt-2 text-xs text-danger" />}
              </Section>
              </>,
              docs: <DocumentsCard state={state} data={data} entregas={entregasOf(tasks)} onOpen={setOpen} />,
              rotinas: <RoutinesCard companyId={cid} role={state.role} data={data} onChanged={refreshAll} />,
              x: <XCard companyId={cid} role={state.role} />,
              meta: <MetaAdsCard />,
            };
            if (section !== "overview") {
              const selected = tasks.find(t => t.id === taskId);
              const title = destinations.find(([key]) => key === section)?.[1];
              return section === "conversa" ? null : <div className="section-page" key={section}><h2>{title}</h2>
                {section === "site" && <Section title="Visão do site" id="site"><SiteCard embedded state={state} onOpenDetails={() => setOpen({t:"product"})} onChanged={refreshAll}/></Section>}
                {section === "tarefas" && <><Section title="Tarefas da empresa" id="tarefas" action={state.role !== "viewer" && <ToolBtn onClick={proposeMore} disabled={proposing === "…"}>Novas tarefas</ToolBtn>}>
                  {data.tasks.error ? <ErrorNote e={data.tasks.error}/> : !data.tasks.data ? <Loading/> : <AllTasks tasks={[...queue,...tasks.filter(t => t.state === "feita")]} onOpen={setTaskId}/>}
                  {(taskError || proposing) && <p role="status">{taskError || proposing}</p>}</Section>
                  <Section title="Detalhes da tarefa" id="detalhes">{selected ? <TaskModal inline t={selected} companyId={cid} owner={state.role === "owner"} canDiscard={state.role !== "viewer"} onClose={() => setTaskId(null)} onChanged={refreshAll} onOptimistic={optimistic} onOpenResult={() => setOpen({t:"doc",ref:selected.entrega ? {type:"entrega",id:selected.id} : {type:"analise",id:selected.analysisRunId!}})}/> : <Muted>Selecione uma tarefa acima para ver os detalhes e as ações.</Muted>}</Section></>}
                {section === "docs" && <div className="workspace-card"><DocumentsLibrary items={documentItems(state,data.agents.data?.runs ?? [],entregasOf(tasks))} onOpen={ref => setOpen({t:"doc",ref})}/></div>}
                {section === "rotinas" && node.rotinas}
                {section === "redes" && <div className="network-grid">{node.x}{["Instagram","LinkedIn"].map(name => <Section key={name} title={name} id={name}><Muted>Em breve</Muted></Section>)}{node.meta}</div>}
                {section === "estudio" && <Studio key={cid} companyId={cid} name={state.company.displayName} subject={state.decisions.find(d => d.topic === "ideia" && d.status === "vigente")?.value ?? state.company.displayName} owner={state.role === "owner"}/>}
              </div>;
            }
            return (
              <div className="panel-grid">
                <div className="min-w-0 space-y-2">
                  {panel.layout.left.map((id) => wrap(id, node[id]))}
              {lab && (
                <Section title="Laboratório de agentes" id="lab" action={<LinkBtn onClick={() => setOpen({ t: "agents" })} label="Abrir agentes">Abrir</LinkBtn>}>
                  <Muted>Ferramenta interna (só operadores): execuções de avaliação em empresa fictícia.</Muted>
                </Section>
              )}
                </div>
                <div className="min-w-0 space-y-2">
                  {panel.layout.right.map((id) => wrap(id, node[id]))}
              <Section title="Seu cofundador" id="cofundador">
                <StatusText tone={status.tone}>{status.text}</StatusText>
                {!synthetic && state.role === "owner" && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ToolBtn onClick={() => setOpen({ t: "work" })} label="Abrir trabalho do seu cofundador">{status.tone === "danger" || status.stalled ? "Ver o que parou" : state.mandate ? "Pausar ou retomar" : "Autorizar o trabalho"}</ToolBtn>
                    {state.mandate && <span className="self-center text-xs text-muted">autorizado até {when(state.mandate.validUntil)}</span>}
                  </div>
                )}
              </Section>

                </div>
                {panel.custom && (
                  <p className="text-xs text-muted xl:col-span-2">
                    <button type="button" onClick={panel.reset} className="underline-offset-2 hover:text-ink hover:underline">Voltar à ordem original do painel</button>
                  </p>
                )}
              </div>
            );
          }}</PanelDnd>
        </main>
        <aside aria-label="Conversa com seu cofundador"
          className={`conversation-view min-h-0 min-w-0 flex-col ${section === "conversa" ? "flex w-full" : "hidden"}`}>
          {/* Remonta ao abrir no celular: a conversa abre na mensagem mais recente. */}
          <div className="chat-heading"><p className="eyebrow">{state.company.displayName}</p><h2>Seu <em>cofundador.</em></h2></div>
          <Conversation state={{ ...state, messages: chat }} onChange={refreshAll} showMandate={false}
            onOpenArtifact={(id) => setOpen({ t: "doc", ref: { type: "artefato", id } })} onOpenSite={() => select("site")} />
        </aside>
      </div>
      {section === "overview" && <button className="chat-entry" onClick={() => select("conversa")}>
        <b>Seu cofundador</b><span>{chat.filter(m => m.role !== "fundador").at(-1)?.body.split("\n")[0] || "Abrir conversa"}</span><i aria-hidden="true">↗</i>
      </button>}
      {open && <OverlayFor open={open} state={state} data={data} setOpen={setOpen} close={close} onChanged={refreshAll} onConfirmAgent={startAgent} onOptimistic={optimistic} />}
    </div>
  );
}

// Linguagem visual (D37/D38): peças em ./kit.
const Card = Section;

function SuggestionRow({ s, onStart }: { s: Suggestion; onStart: (s: Suggestion) => void }) {
  return (
    <li>
      <button onClick={() => onStart(s)}
        className="group flex w-full items-start gap-3 rounded-lg px-2 py-2 text-left hover:bg-paper-sunken">
        <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-ember" />
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{s.title}</span></span>
        <span aria-hidden className="mt-0.5 shrink-0 text-xs font-medium text-muted group-hover:text-ember-strong">{s.immediate ? "Abrir →" : "Revisar →"}</span>
      </button>
    </li>
  );
}

/** O negócio criado: símbolo da marca, nome, ideia e a apresentação. */
function BusinessCard({ state, analysis, running }: { state: CompanyState; analysis?: () => void; running: RunState | null }) {
  const ideia = state.decisions.find((d) => d.topic === "ideia" && d.status === "vigente");
  return (
    <Card title="O negócio" id="negocio">
      <div className="flex items-start gap-3">
        <span className="business-glyph"><Icon name="business" /></span>
        <div className="min-w-0">
          {ideia ? <p className="line-clamp-3 text-[15px] leading-snug text-ink-soft">{ideia.value.replace(/^\[Simulação\]\s*/, "")}</p> : <p className="text-sm text-muted">Ideia em definição.</p>}
        </div>
      </div>
      {/* Sem site publicado, visitas, usuários e lucro são zero por construção; publicado e sem medição, "—". */}
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 font-mono text-sm tracking-wide uppercase">
        {([["Visitas", state.company.published ? "—" : "0"],
          ["Lucro", state.company.published ? "—" : "R$ 0"], ["Dias", String(state.company.days)]] as const).map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-ink-soft">{k}:</dt><dd className="font-semibold tabular-nums">{v}</dd></div>
        ))}
      </dl>
      {state.artifacts.some((a) => a.status === "valido" && a.simulated) && <p className="mt-2 text-xs text-ochre">Contém conteúdo simulado.</p>}
      {analysis && (
        <div className="mt-3 border-t border-line/70 pt-2">
          <button onClick={analysis} className="min-h-8 text-xs font-medium text-ink-soft underline-offset-2 hover:text-ember-strong hover:underline">Pedir uma análise de contexto</button>
          {running && <p role="status" className={`text-xs ${running.phase === "falhou" ? "text-danger" : "text-sage"}`}>{running.text}</p>}
        </div>
      )}
    </Card>
  );
}

const entregasOf = (tasks: ClientTask[]): Entrega[] => tasks.filter((t) => t.state === "feita" && t.entrega)
  .map((t) => ({ taskId: t.id, titulo: t.entrega!.titulo, at: t.closedAt ?? t.createdAt, simulated: t.simulated }));

function DocumentsCard({ state, data, entregas, onOpen }: { state: CompanyState; data: WorkspaceData; entregas: Entrega[]; onOpen: (o: Open) => void }) {
  const runs = data.agents.data?.runs ?? [];
  const all = documentItems(state, runs, entregas).length;
  const docs = latestDocumentItems(state, runs, entregas);
  return (
    <Card title="Documentos" id="docs" action={all > 0 ? <LinkBtn onClick={() => onOpen({ t: "docs" })} label="Ver todos os documentos">Ver todos ({all})</LinkBtn> : undefined}>
      {docs.length === 0 ? <Muted>Os documentos aparecem aqui à medida que ficam prontos.</Muted>
        : <ul className="-mx-2 divide-y divide-line/70">{docs.slice(0, 6).map((d) => <DocRow key={docKey(d.ref)} d={d} onOpen={() => onOpen({ t: "doc", ref: d.ref })} />)}</ul>}
    </Card>
  );
}

// --- Modais e gavetas ---------------------------------------------------------

function OverlayFor({ open, state, data, setOpen, close, onChanged, onConfirmAgent, onOptimistic }: {
  open: Open; state: CompanyState; data: WorkspaceData; setOpen: (o: Open) => void; close: () => void; onChanged: () => void; onConfirmAgent: () => void;
  onOptimistic: (id: string, o: TaskOverride | null, error?: string) => void;
}) {
  const cid = state.company.id;
  const tasks = data.tasks.data?.tasks ?? [];
  const runs = data.agents.data?.runs ?? [];
  switch (open.t) {
    case "task": {
      const task = tasks.find((x) => x.id === open.id);
      if (!task) return null;
      return <TaskModal t={task} companyId={cid} owner={state.role === "owner"} canDiscard={state.role !== "viewer"} onClose={close} onChanged={onChanged} onOptimistic={onOptimistic}
        onOpenResult={() => setOpen(task.entrega ? { t: "doc", ref: { type: "entrega", id: task.id } } : { t: "doc", ref: { type: "analise", id: task.analysisRunId! } })} />;
    }
    case "tasks":
      return <Overlay variant="modal" wide title="Tarefas" onClose={close}><AllTasks tasks={tasks} onOpen={(id) => setOpen({ t: "task", id })} /></Overlay>;
    case "doc": {
      const a = open.ref.type === "artefato" ? state.artifacts.find((x) => x.id === open.ref.id) : undefined;
      const entrega = open.ref.type === "entrega" ? tasks.find((x) => x.id === open.ref.id) : undefined;
      const title = open.ref.type === "analise" ? "Análise de contexto" : entrega?.entrega ? entrega.entrega.titulo : a ? docKindLabel(a.kind === "marca" && open.ref.type === "artefato" ? open.ref.view ?? "identidade" : a.kind) : "Documento";
      if (entrega) return <Overlay variant="modal" wide headless title={title} onClose={close}><DeliveryView t={entrega} /></Overlay>;
      return <Overlay variant="modal" wide headless title={title} onClose={close}>
        <DocumentViewer companyId={cid} docRef={open.ref as Exclude<DocRef, { type: "entrega" }>} runs={runs} onAll={() => setOpen({ t: "docs" })}
          onChangeDecision={state.role === "viewer" ? undefined : (topic) => setOpen({ t: "decisions", topic })} /></Overlay>;
    }
    case "docs":
      return <Overlay variant="modal" headless title="Documentos" onClose={close}><DocumentsLibrary items={documentItems(state, runs, entregasOf(tasks))} onOpen={(ref) => setOpen({ t: "doc", ref })} /></Overlay>;
    case "product":
      return <Overlay wide title="Produto" subtitle="Escopo, construção, prévia, conformidade, aprovação, versões e retorno de versão." onClose={close}><ProductPanel companyId={cid} role={state.role} /></Overlay>;
    case "agents":
      return <Overlay wide title="Agentes de IA" onClose={close}><AgentsPanel companyId={cid} role={state.role} /></Overlay>;
    case "confirmAgent": {
      const real = data.agents.data?.provider.mode === "real";
      return (
        <Overlay variant="modal" title="Pedir uma análise de contexto" onClose={close}>
          <div className="space-y-4 text-sm">
            <p className="text-ink-soft">O analista de contexto lê o contexto desta empresa, separa fatos de hipóteses, aponta o que falta saber e propõe uma estratégia inicial e tarefas para você decidir.</p>
            <dl className="grid gap-2 rounded-xl border border-line bg-paper-raised p-3 sm:grid-cols-2">
              <div><dt className="text-xs text-muted">Custo</dt><dd>{real ? "IA real: até US$ 0,05 (uma chamada)" : "sem custo (simulação)"}</dd></div>
              <div><dt className="text-xs text-muted">Duração</dt><dd>cerca de 30 segundos</dd></div>
            </dl>
            <div className="flex gap-2"><Button onClick={onConfirmAgent}>Iniciar análise</Button><Button variant="ghost" onClick={close}>Cancelar</Button></div>
          </div>
        </Overlay>
      );
    }
    case "decisions":
      // Aberto só em contexto (tarefa "Decidir…" ou "Alterar" dentro de um documento), nunca como módulo.
      return <Overlay title={open.topic ? `Decidir ${(TOPIC_LABEL[open.topic] ?? open.topic).toLowerCase()}` : "Ajustar decisões"}
        subtitle="Mudar uma decisão marca como desatualizados os documentos que dependem dela." onClose={close}>
        <DecisionsPanel state={state} onChange={onChanged} initialTopic={open.topic} /></Overlay>;
    case "work":
      return (
        <Overlay title="Trabalho do seu cofundador" subtitle="Autorização, andamento das etapas e controles." onClose={close}>
          <div className="space-y-4">
            {state.next.kind === "sem_mandato" && state.role === "owner" && state.company.dataClass !== "sintetica" && (
              <MandateCard entryMode={state.company.entryMode} companyId={cid} onDone={onChanged} />
            )}
            <ProgressPanel state={state} onChange={onChanged} />
            <p className="text-xs text-muted"><Chip tone="slate">em desenvolvimento</Chip> Auto Mode completo (autonomia contínua por mandato).</p>
          </div>
        </Overlay>
      );
  }
}
