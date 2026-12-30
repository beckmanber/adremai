"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { CompanyState } from "@/lib/app/state";
import { artifactModel, type Block, type DecisionRef } from "@/lib/documents/model";
import { BRAND_VIEWS, docKindLabel, docOrder, relTime, shortDate, type BrandRelated, type BrandView } from "@/lib/documents/views";
import { roadmapStatus, type Live, type Roadmap } from "@/lib/agents/creation/roadmap";
import { Icon } from "./kit";
import { Chip, SimulatedTag } from "../ui";
import { dateTime, usd } from "@/lib/ui/format";
import type { AgentRun } from "./workspace-data";

// Conteúdo dos modais e gavetas do workspace (D29). Leitura formatada, ações reais quando
// existem e explicação objetiva quando não existem.

export const when = (iso: string | null) => dateTime(iso);

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-xs font-medium text-muted">{label}</dt><dd className="mt-0.5 text-sm">{children}</dd></div>;
}

// --- Documentos ---------------------------------------------------------------

export type DocRef = { type: "artefato"; id: string; view?: BrandView } | { type: "analise"; id: string } | { type: "entrega"; id: string };
export type DocItem = { ref: DocRef; kind: string; title: string; group: "documento" | "relatorio"; obsolete: boolean; simulated: boolean; at: string; progress?: string };

/** Para o cartão: só a versão mais recente de cada tipo de documento (as anteriores ficam na biblioteca). */
export function latestDocumentItems(state: CompanyState, runs: AgentRun[], entregas: Entrega[] = []): DocItem[] {
  const seen = new Set<string>();
  const latest = [...state.artifacts].sort((a, b) => b.version - a.version).filter((a) => (seen.has(a.kind) ? false : (seen.add(a.kind), true)));
  return documentItems({ ...state, artifacts: latest }, runs, entregas);
}

/** Entrega escrita de uma tarefa feita pelo Adremai (D44). */
/** Chave estável de um documento na lista: a marca vira dois itens (identidade e manual) com o mesmo id. */
export const docKey = (r: DocRef) => `${r.type}:${r.id}${r.type === "artefato" && r.view ? `:${r.view}` : ""}`;

export type Entrega = { taskId: string; titulo: string; at: string; simulated: boolean };

/** Roadmap primeiro, depois o que explica a empresa; versões antigas e relatórios por data. */
export function documentItems(state: CompanyState, runs: AgentRun[], entregas: Entrega[] = []): DocItem[] {
  // D47: a entrega "marca" vira dois documentos para o cliente — Identidade de marca e Manual da marca.
  const arts: DocItem[] = state.artifacts.flatMap((a) => (a.kind === "marca" ? BRAND_VIEWS.map((v) => ({ a, view: v as BrandView | undefined, kind: v as string })) : [{ a, view: undefined, kind: a.kind }]))
    .map(({ a, view, kind }) => ({
      ref: { type: "artefato" as const, id: a.id, ...(view ? { view } : {}) }, kind, title: `${docKindLabel(kind)}${a.version > 1 ? ` · versão ${a.version}` : ""}`, group: "documento" as const,
      obsolete: a.status === "obsoleto", simulated: a.simulated, at: a.createdAt,
      ...(a.kind === "roadmap" && a.status !== "obsoleto" && state.roadmap ? { progress: `${state.roadmap.done} de ${state.roadmap.total} resultados concluídos` } : {}),
    }));
  const analyses: DocItem[] = runs.filter((r) => r.result && (r.status === "concluida" || r.status === "reprovada")).map((r) => ({
    ref: { type: "analise", id: r.id }, kind: "analise", title: `Análise de contexto${r.status === "concluida" ? "" : " (reprovada nos critérios)"}`, group: "relatorio",
    obsolete: false, simulated: !!r.simulated, at: r.created_at,
  }));
  const delivered: DocItem[] = entregas.map((e) => ({ ref: { type: "entrega", id: e.taskId }, kind: "entrega", title: e.titulo, group: "relatorio",
    obsolete: false, simulated: e.simulated, at: e.at }));
  const rank = (d: DocItem) => (d.obsolete ? 100 : d.group === "relatorio" ? 50 : docOrder(d.kind));
  return [...arts, ...analyses, ...delivered].sort((a, b) => rank(a) - rank(b) || b.at.localeCompare(a.at));
}

function DocIcon({ roadmap }: { roadmap?: boolean }) {
  return <Icon name={roadmap ? "roadmap" : "document"} className={roadmap ? "text-ember-strong" : "text-muted"} />;
}

export function DocRow({ d, onOpen }: { d: DocItem; onOpen: () => void }) {
  // Roadmap com progresso verificado; demais com tempo relativo. "desatualizado" e "simulado" sempre visíveis.
  const tag = d.obsolete ? "desatualizado" : d.simulated ? "simulado" : null;
  return (
    <li>
      <button onClick={onOpen} className="flex w-full items-center gap-3 px-2 py-3 text-left hover:bg-paper focus-visible:bg-paper">
        <DocIcon roadmap={d.kind === "roadmap"} />
        <span className="min-w-0 flex-1">
          <span className={`block truncate font-display ${d.kind === "roadmap" ? "text-lg" : "text-[15px]"}`}>{d.title}</span>
          {d.progress && <span className="block truncate font-mono text-xs tracking-wide text-ink-soft">{d.progress}</span>}
        </span>
        <span className="shrink-0 text-right font-mono text-[11px] tracking-[0.12em] text-muted uppercase">
          {tag && <span className={`block ${d.obsolete ? "text-ochre" : ""}`}>{tag}</span>}
          {d.kind === "roadmap" && !tag ? <span aria-hidden>↗</span> : <span className="block">{relTime(d.at)}</span>}
        </span>
      </button>
    </li>
  );
}

const TABS = [["todos", "Todos"], ["documento", "Documentos"], ["relatorio", "Relatórios"]] as const;

export function DocumentsLibrary({ items, onOpen }: { items: DocItem[]; onOpen: (r: DocRef) => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("todos");
  const shown = items.filter((i) => tab === "todos" || i.group === tab);
  return (
    <div className="space-y-5">
      <h2 className="pr-10 font-display text-3xl font-semibold tracking-tight">Documentos</h2>
      <div role="tablist" aria-label="Tipo de documento" className="flex gap-1 border-b border-line">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px min-h-10 border border-b-0 px-4 font-mono text-xs tracking-[0.14em] uppercase ${tab === k ? "border-line bg-paper-raised text-ink" : "border-transparent text-muted hover:text-ink"}`}>{label}</button>
        ))}
      </div>
      {shown.length === 0 ? <p className="text-sm text-muted">Nenhum documento aqui ainda.</p>
        : <ul className="divide-y divide-line">{shown.map((d) => <DocRow key={docKey(d.ref)} d={d} onOpen={() => onOpen(d.ref)} />)}</ul>}
      <p className="font-mono text-[11px] tracking-[0.14em] text-muted uppercase">{shown.length} de {items.length}</p>
    </div>
  );
}

/** Blocos do documento. Sempre texto: nada do conteúdo vira HTML; cor e link já chegam validados (views.ts). */
function DocBlocks({ blocks }: { blocks: Block[] }) {
  return (
    <div className="space-y-4 font-display text-[18px] leading-[1.6] text-ink">
      {blocks.map((b, i) => {
        if (b.t === "h") return <h3 key={i} className="pt-5 font-display text-2xl leading-tight font-medium tracking-tight">{b.text}</h3>;
        if (b.t === "p") return <p key={i} className="whitespace-pre-wrap">{b.text}</p>;
        if (b.t === "list") return <ul key={i} className="list-disc space-y-1.5 pl-6 marker:text-ink-soft">{b.items.map((x, j) => <li key={j}>{x}</li>)}</ul>;
        if (b.t === "fields") return (
          <dl key={i} className="space-y-3">{b.items.map((f, j) => <div key={j}><dt className="font-mono text-[11px] tracking-[0.14em] text-muted uppercase">{f.label}</dt><dd className="mt-0.5">{f.value}</dd></div>)}</dl>
        );
        if (b.t === "swatches") return <Swatches key={i} title={b.title} items={b.items} />;
        if (b.t === "links") return (
          <ul key={i} className="list-disc space-y-1.5 pl-6 text-[16px] marker:text-ink-soft">{b.items.map((l, j) => (
            <li key={j} className="break-words">{l.url
              ? <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-ember-strong underline underline-offset-2">{l.label}</a>
              : <span>{l.label} <span className="text-xs text-muted">(endereço não aberto por segurança)</span></span>}</li>
          ))}</ul>
        );
        return <p key={i} className={`border-l-2 px-3 py-2 font-sans text-sm ${b.tone === "warn" ? "border-ochre bg-ochre-tint text-ochre" : "border-line bg-paper-raised text-ink-soft"}`}>{b.text}</p>;
      })}
    </div>
  );
}

/** Cartões de cor com o hex para copiar (o hex vem validado como #rrggbb). */
function Swatches({ title, items }: { title?: string; items: { label: string; hex: string; note?: string }[] }) {
  return (
    <section aria-label={title ?? "Paleta"} className="space-y-3">
      {title && <h4 className="font-display text-xl font-medium">{title}</h4>}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((c) => (
          <li key={`${c.label}-${c.hex}`} className="overflow-hidden rounded-md border border-line bg-paper-raised">
            <div aria-hidden className="h-24 border-b border-line" style={{ backgroundColor: c.hex }} />
            <div className="space-y-1.5 px-4 py-3">
              <p className="font-display text-lg leading-tight font-semibold">{c.label}{c.note && c.note !== c.label ? <span className="ml-1.5 font-sans text-xs font-normal text-muted">{c.note}</span> : null}</p>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[15px]">{c.hex}</span>
                <CopyButton value={c.hex} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CopyButton({ value }: { value: string }) {
  const [state, setState] = useState<"idle" | "ok" | "fail">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(t);
  }, [state]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setState("ok"); } catch { setState("fail"); }
  };
  return (
    <button type="button" onClick={copy} aria-label={`Copiar ${value}`} className="min-h-8 font-mono text-xs tracking-[0.14em] uppercase underline underline-offset-4 hover:text-ember-strong">
      <span aria-live="polite">{state === "ok" ? "Copiado" : state === "fail" ? "Não copiou" : "Copiar"}</span>
    </button>
  );
}

/** Seções de apoio (fontes, método, decisões) recolhidas no fim da leitura. */
const COLLAPSED = new Set(["Fontes consultadas", "Como foi feito", "Decisões que embasam este documento"]);

export function ReaderBlocks({ blocks }: { blocks: Block[] }) {
  const main: Block[] = [];
  const extra: { title: string; blocks: Block[] }[] = [];
  let cur: { title: string; blocks: Block[] } | null = null;
  for (const b of blocks) {
    if (b.t === "h") cur = COLLAPSED.has(b.text) ? (extra.push({ title: b.text, blocks: [] }), extra[extra.length - 1]) : null;
    if (cur && b.t === "h") continue;
    (cur ? cur.blocks : main).push(b);
  }
  return (
    <>
      <DocBlocks blocks={main} />
      {extra.length > 0 && (
        <div className="space-y-2 border-t border-line pt-4">
          {extra.map((x) => (
            <details key={x.title} className="group">
              <summary className="cursor-pointer font-mono text-[11px] tracking-[0.14em] text-muted uppercase hover:text-ink">{x.title}</summary>
              <div className="mt-3 pb-2"><DocBlocks blocks={x.blocks} /></div>
            </details>
          ))}
        </div>
      )}
    </>
  );
}

/** Cabeçalho editorial: título grande e a linha de registro em monoespaçada. */
export function DocHeader({ title, kind, filedAt, version }: { title: string; kind: string; filedAt: string; version?: number }) {
  return (
    <header className="space-y-5">
      <h2 className="pr-10 font-display text-3xl leading-[1.1] font-semibold tracking-tight sm:text-4xl">{title}</h2>
      <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-3 font-mono text-[11px] tracking-[0.18em] text-ink-soft uppercase">
        <span>{kind}{version && version > 1 ? ` · versão ${version}` : ""}</span>
        <span>Registrado em {shortDate(filedAt)}</span>
      </p>
    </header>
  );
}

type ArtifactDoc = { id: string; kind: string; version: number; title: string; summary: string; content: unknown; status: string; simulated: boolean;
  createdAt: string; obsoleteReason: unknown; companyName: string; decisions: DecisionRef[]; live?: Live; related?: BrandRelated };

export function DocumentViewer({ companyId, docRef, runs, onChangeDecision, onAll }: {
  companyId: string; docRef: DocRef; runs: AgentRun[]; onChangeDecision?: (topic: string) => void; onAll?: () => void;
}) {
  const all = onAll && <p className="border-t border-line pt-4"><button onClick={onAll} className="font-mono text-[11px] tracking-[0.14em] text-muted uppercase underline underline-offset-4 hover:text-ink">Todos os documentos</button></p>;
  if (docRef.type === "analise") {
    const r = runs.find((x) => x.id === docRef.id);
    return r ? <div className="space-y-6"><DocHeader title="Análise de contexto" kind="Relatório" filedAt={r.created_at} /><AnalysisView r={r} />{all}</div>
      : <p className="text-sm text-muted">Análise não encontrada nesta empresa.</p>;
  }
  return <ArtifactView companyId={companyId} id={docRef.id} view={docRef.type === "artefato" ? docRef.view : undefined} onChangeDecision={onChangeDecision} footer={all} />;
}

const TOPIC_NAME: Record<string, string> = { ideia: "ideia", publico: "público", oferta: "oferta", nome: "nome", direcao_visual: "direção visual", voz: "voz" };

function ArtifactView({ companyId, id, view, onChangeDecision, footer }: { companyId: string; id: string; view?: BrandView; onChangeDecision?: (topic: string) => void; footer?: ReactNode }) {
  const [doc, setDoc] = useState<ArtifactDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`/api/companies/${companyId}/documents/${id}`, { cache: "no-store" });
        if (!res.ok) throw new Error(res.status === 404 ? "Documento não encontrado nesta empresa." : "Não foi possível abrir o documento.");
        const d = (await res.json()) as ArtifactDoc;
        if (alive) setDoc(d);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "Não foi possível abrir o documento.");
      }
    })();
    return () => { alive = false; };
  }, [companyId, id]);
  if (error) return <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">{error}</p>;
  if (!doc) return <p className="text-sm text-muted">Abrindo…</p>;
  const m = artifactModel({ ...doc, view: doc.kind === "marca" ? view ?? "identidade" : undefined, related: doc.related }, doc.companyName, doc.decisions ?? []);
  const base = `/api/companies/${companyId}/documents/${doc.id}`;
  return (
    <article className="space-y-6" aria-label={m.title}>
      <DocHeader title={m.title} kind={m.kindLabel ?? "Documento"} filedAt={doc.createdAt} version={doc.version} />
      {doc.kind === "roadmap" ? (
        <><DocBlocks blocks={m.blocks.filter((b) => b.t === "note" && b.tone === "warn")} /><RoadmapView content={doc.content} live={doc.live} /></>
      ) : (
        <>{doc.kind === "marca" && (view ?? "identidade") === "identidade" && <BrandFiles base={base} content={doc.content} />}<ReaderBlocks blocks={m.blocks} /></>
      )}
      {onChangeDecision && doc.status !== "obsoleto" && (doc.decisions ?? []).some((d) => d.status === "vigente") && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">Alterar:
          {doc.decisions.filter((d) => d.status === "vigente").map((d) => (
            <button key={d.topic} onClick={() => onChangeDecision(d.topic)} className="min-h-8 font-medium text-ink-soft underline underline-offset-2 hover:text-ember-strong">{TOPIC_NAME[d.topic] ?? d.topic}</button>
          ))}
        </p>
      )}
      {footer}
    </article>
  );
}

/** Símbolo (como imagem: SVG em <img> não executa nada) e os arquivos para aplicar a marca. */
function BrandFiles({ base, content }: { base: string; content: unknown }) {
  const saida = (content as { saida?: { simbolo?: { svg?: string } } } | null)?.saida;
  if (!saida) return null;
  return (
    <section aria-label="Símbolo e arquivos da marca" className="flex flex-wrap items-center gap-5">
      {saida.simbolo?.svg && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`${base}/files/simbolo.svg`} alt="Símbolo da marca" width={72} height={72} className="h-18 w-18 rounded-md border border-line bg-white p-2" />
      )}
      <p className="flex flex-col gap-1 text-sm">
        {saida.simbolo?.svg && <a className="underline underline-offset-2" href={`${base}/files/simbolo.svg`} download>Baixar símbolo (SVG)</a>}
        <a className="underline underline-offset-2" href={`${base}/files/tokens.css`} download>Baixar cores e fontes para o site (CSS)</a>
        <a className="underline underline-offset-2" href={`${base}/files/marca.json`} download>Baixar dados da marca (JSON)</a>
      </p>
    </section>
  );
}

/** Roadmap por resultados: feito só com evidência do banco (`live`); sem evidência, a fazer. */
function roadmapProgress(content: unknown, live?: Live) {
  const rm = (content as { saida?: Roadmap } | null)?.saida;
  if (!rm || !Array.isArray(rm.resultados)) return null;
  const items = roadmapStatus(rm, live ?? { buildApproved: false, previewActive: false, published: false });
  return { items, done: items.filter((x) => x.feito).length, total: items.length };
}

/** O aviso de simulação fica no topo do documento; a marcação não se repete no meio das frases. */
const plain = (v: string) => v.replace(/\[Simulação\]\s*/g, "");

function RoadmapView({ content, live }: { content: unknown; live?: Live }) {
  const p = roadmapProgress(content, live);
  if (!p) return null;
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const todo = p.items.filter((x) => !x.feito);
  const done = p.items.filter((x) => x.feito);
  const group = (label: string, list: typeof p.items, tone: string) => list.length > 0 && (
    <section className="space-y-0">
      <p className={`border-b pb-2 font-mono text-[12px] tracking-[0.18em] uppercase ${tone}`}>{label} <span className="text-ink-soft">{list.length}</span></p>
      <ul className="divide-y divide-line">
        {list.map((r) => {
          const f = r.tarefas.filter((t) => t.feito).length;
          return (
            <li key={r.id}>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-baseline gap-4 py-4 hover:bg-paper-raised [&::-webkit-details-marker]:hidden">
                  <span aria-hidden className="w-4 shrink-0 text-ink-soft">{r.feito ? "●" : "○"}</span>
                  <span className="min-w-0 flex-1 font-display text-xl leading-snug">{plain(r.resultado)}</span>
                  {r.tarefas.length > 0 && <span className="shrink-0 font-mono text-sm text-ink-soft">{f} / {r.tarefas.length} tarefas</span>}
                </summary>
                <div className="space-y-3 pb-5 pl-8 font-display text-[16px] leading-relaxed">
                  {r.por_que && <p className="text-ink-soft">{plain(r.por_que)}</p>}
                  <p><span className="font-mono text-[11px] tracking-[0.14em] text-muted uppercase">Pronto quando</span><br />{plain(r.criterio)}</p>
                  {r.tarefas.length > 0 && (
                    <ul className="space-y-1.5">{r.tarefas.map((t) => (
                      <li key={t.id} className="flex gap-2"><span aria-hidden className="text-ink-soft">{t.feito ? "●" : "○"}</span>
                        <span>{plain(t.titulo)}{t.autorizacao ? <span className="text-muted"> · pede sua autorização</span> : null}<span className="sr-only">{t.feito ? " (feita)" : " (a fazer)"}</span></span></li>
                    ))}</ul>
                  )}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <p className="font-mono text-[11px] tracking-[0.18em] text-ink-soft uppercase">Do primeiro passo ao negócio no ar</p>
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-display text-2xl">{p.done} de {p.total} resultados concluídos</p>
          <span className="font-mono text-sm">{pct}%</span>
        </div>
        <div role="progressbar" aria-label="Resultados concluídos" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1 bg-line">
          <div className="h-1 bg-ember" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-sm text-ink-soft">Abra um resultado para ver as tarefas. Para mudar algo, fale comigo na conversa.</p>
      </div>
      {group("A fazer", todo, "border-ember text-ember-strong")}
      {group("Concluído", done, "border-line text-ink-soft")}
    </div>
  );
}

const CLASS: Record<string, string> = { fato_do_contexto: "fato do contexto", inferencia: "inferência", hipotese: "hipótese" };
type Analysis = { resumo: string; limites: string; leitura: { afirmacao: string; classificacao: string; campos: string[] }[];
  lacunas: { campo: string; descricao: string; pergunta: string; por_que_importa?: string }[]; inconsistencias: { descricao: string }[];
  hipoteses: { hipotese: string; como_validar: string; risco: string }[]; tarefas: { titulo: string; tipo: string; descricao: string }[]; alertas: { descricao: string }[] };

function AnalysisView({ r }: { r: AgentRun }) {
  // Só resultado no formato do analista: qualquer outro formato aparece como "fora do formato", nunca quebra a tela.
  const raw = r.result as unknown as Partial<Analysis> | null;
  const o = raw && !("bruto" in raw) && Array.isArray(raw.lacunas) && Array.isArray(raw.leitura) && Array.isArray(raw.tarefas) ? (raw as Analysis) : null;
  const failed = (r.quality?.gates ?? []).filter((g) => g.hard && !g.passed);
  const u = (r.usage ?? {}) as { inputTokens?: number; outputTokens?: number; model?: string };
  return (
    <article className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Chip tone={r.status === "concluida" ? "sage" : "danger"}>{r.status === "concluida" ? "aceita nos critérios de qualidade" : "reprovada nos critérios de qualidade"}</Chip>
        {r.simulated && <SimulatedTag />}
        <Chip>{r.trigger === "rotina" ? "Turno da noite" : "pedido seu"}</Chip>
      </div>
      {failed.length > 0 && <p className="rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">Não aceita: {failed.map((g) => `${g.id}${g.detail ? ` (${g.detail})` : ""}`).join("; ")}.</p>}
      <p className="text-sm text-muted">Pedido: {r.objective}</p>
      {o ? (
        <>
          <p className="text-[15px] leading-relaxed">{o.resumo}</p>
          {o.lacunas.length > 0 && <Section title="O que falta saber"><ul className="list-disc space-y-1 pl-5">{o.lacunas.map((l, i) => <li key={i}>{l.pergunta || l.descricao}</li>)}</ul></Section>}
          <Section title="Leitura do contexto"><ul className="space-y-1">{o.leitura.map((l, i) => <li key={i}>{l.afirmacao} <Chip className="ml-1">{CLASS[l.classificacao] ?? l.classificacao}</Chip></li>)}</ul></Section>
          {o.inconsistencias.length > 0 && <Section title="Inconsistências"><ul className="list-disc pl-5">{o.inconsistencias.map((x, i) => <li key={i}>{x.descricao}</li>)}</ul></Section>}
          {o.hipoteses.length > 0 && <Section title="Hipóteses para validar (não são fatos nem pesquisa)"><ul className="space-y-2">{o.hipoteses.map((h, i) => <li key={i}><p>{h.hipotese}</p><p className="text-xs text-muted">Como validar: {h.como_validar} · Risco: {h.risco}</p></li>)}</ul></Section>}
          {o.tarefas.length > 0 && <Section title="Tarefas propostas"><ul className="list-disc pl-5">{o.tarefas.map((t, i) => <li key={i}>{t.titulo}</li>)}</ul></Section>}
          {o.alertas.length > 0 && <Section title="Alertas"><ul className="list-disc pl-5 text-ochre">{o.alertas.map((a, i) => <li key={i}>{a.descricao}</li>)}</ul></Section>}
          <p className="text-sm text-muted">Limites: {o.limites}</p>
        </>
      ) : <p className="text-sm text-muted">{r.error ?? "Resposta fora do formato; detalhes técnicos abaixo."}</p>}
      <details className="rounded-xl border border-line p-3 text-sm">
        <summary className="cursor-pointer font-medium">Detalhes técnicos</summary>
        <dl className="mt-2 grid gap-2 sm:grid-cols-2">
          <Field label="Modelo">{r.simulated ? `nenhum chamado (simulação; previsto ${r.model})` : r.model}</Field>
          <Field label="Custo">{usd(r.cost_micros)} de até {usd(r.cap_micros)}</Field>
          {!r.simulated && <Field label="Tokens">{u.inputTokens ?? 0} entrada · {u.outputTokens ?? 0} saída</Field>}
          <Field label="Chamadas de modelo">{r.model_calls}/{r.max_model_calls}</Field>
        </dl>
        <ul className="mt-2 text-xs">{(r.quality?.gates ?? []).map((g) => <li key={g.id}>{g.passed ? "✓" : "✗"} {g.id}{g.hard ? "" : " (orientativo)"}{g.detail ? `: ${g.detail}` : ""}</li>)}</ul>
      </details>
    </article>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-1"><h3 className="text-sm font-semibold">{title}</h3><div className="text-sm text-ink-soft">{children}</div></section>;
}
