"use client";

import { useCallback, useState } from "react";
import { usePolling } from "../hooks";
import { Button, Chip, SimulatedTag } from "../ui";
import { api } from "./api";

// Aba "Produto" (F1): pedido → escopo → construção → prévia → compliance → aprovação →
// publicação → rollback. Funcional, sem redesenho (decisão do fundador).

type Req = { id: string; title: string; capability: string; essential: boolean };
type Gap = { capability: string; label: string; proposal: string };
type Pending = { id: string; reason: string; owner: string };
type Spec = { id: string; version: number; status: string; description: string; simulated: boolean; assessment_id: string; acknowledged: boolean;
  spec: { summary: string; requirements: Req[] }; gaps: Gap[]; blockers: { id: string; reason: string }[]; pending: Pending[]; requirements: { id: string; status: string }[] };
type Iteration = { n: number; passed: boolean; failure: string | null; tests: { passed: number; failed: number } | null; verifyFailed: string[] | null; sandboxKind: string; seconds: number };
type Build = { id: string; version: number; status: string; execution: string; simulated_content: boolean; commit_sha: string | null; artifact_hash: string | null;
  iterations: Iteration[]; failure: string | null; release_id: string | null; verify: { passed: boolean; checks: { id: string; ok: boolean }[] } | null };
type Release = { id: string; build_id: string; commit_sha: string; status: string; created_at: string };
type Approval = { id: string; status: string; release_id: string; expires_at: string };
type Deployment = { id: string; release_id: string; kind: string; status: string; simulated: boolean; url: string | null; retired_reason?: string | null };
type Gate = { passed: boolean; blockers: { id: string; reason: string }[] };
type State = { specs: Spec[]; builds: Build[]; releases: Release[]; approvals: Approval[]; previews: { id: string; build_id: string; status: string; execution: string; expires_at: string }[];
  deployments: Deployment[]; runs: { id: string; phase: string; state: string }[]; gates: Record<string, Gate> };

const BUILD_LABEL: Record<string, string> = { executando: "em execução", aprovado_nos_testes: "aprovado nos testes", falhou: "falhou", cancelado: "cancelado" };
const short = (h: string | null) => (h ? h.slice(0, 12) : "—");
const RELEASE_LABEL: Record<string, string> = { built: "pronta para publicar", authorized: "autorizada", deploying: "publicando", published: "publicada", rolled_back: "substituída", withdrawn: "retirada do ar", failed: "falhou" };
const DEPLOY_KIND: Record<string, string> = { publicacao: "publicação", rollback: "retorno de versão" };

export function ProductPanel({ companyId, role }: { companyId: string; role: string }) {
  const base = `/api/companies/${companyId}/build`;
  const [s, setS] = useState<State | null>(null);
  const [desc, setDesc] = useState("");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "danger" | "sage"; text: string } | null>(null);
  const [takeDown, setTakeDown] = useState(false);
  const owner = role === "owner";

  const load = useCallback(async () => {
    const r = await api<State>(`${base}/state`);
    if (r.ok) setS(r.data);
  }, [base]);
  const working = !!s?.runs.some((r) => ["queued", "running"].includes(r.state));
  usePolling(load, working ? 1500 : 6000);

  async function act(key: string, path: string, body: unknown, ok?: (d: unknown) => string | void) {
    setBusy(key);
    setMsg(null);
    const r = await api(path, body);
    setBusy(null);
    if (!r.ok) return setMsg({ tone: "danger", text: r.message });
    const text = ok?.(r.data);
    if (text) setMsg({ tone: "sage", text });
    void load();
  }

  async function openPreview(previewId: string) {
    const r = await api<{ url: string }>(`${base}/previews/${previewId}/ticket`);
    if (!r.ok) return setMsg({ tone: "danger", text: r.message });
    window.open(r.data.url, "_blank", "noopener,noreferrer");
  }

  if (!s) return <p className="text-sm text-muted">Carregando…</p>;
  const spec = s.specs[0];
  const accepted = s.specs.find((x) => x.status === "aceito");
  const live = s.deployments.find((d) => d.status === "publicado");
  const retiring = s.deployments.find((d) => d.status === "retirando");
  // Desativado por falta de uso (plano gratuito) e nada no ar ou a caminho: oferecer a volta em um clique.
  const inFlight = s.deployments.some((d) => ["publicando", "desconhecido"].includes(d.status));
  const idleOff = !live && !retiring && !inFlight ? s.deployments.find((d) => d.status === "retirado" && d.retired_reason === "inatividade") : undefined;

  return (
    <div className="space-y-5 text-sm">
      <p className="text-ink-soft">{spec || s.builds.length > 0
        ? "O site da empresa: o que entra nele, cada versão construída e testada, a prévia privada e a publicação."
        : "Descreva o site. Hoje o Adremai constrói site de negócio com formulário de contato, painel para você acompanhar os contatos, direitos dos titulares e políticas geradas do funcionamento real. O que estiver fora disso aparece como lacuna."}</p>
      {working && <Chip tone="ember">trabalhando…</Chip>}
      {msg && <p role={msg.tone === "danger" ? "alert" : "status"} className={`rounded-lg px-3 py-2 ${msg.tone === "danger" ? "bg-danger-tint text-danger" : "bg-sage-tint text-sage"}`}>{msg.text}</p>}

      {role !== "viewer" && !spec && s.builds.length === 0 && (
        <form onSubmit={(e) => { e.preventDefault(); void act("interpret", `${base}/interpret`, { description: desc }, () => { setDesc(""); return "Pedido enviado para interpretação."; }); }}
          className="space-y-2 rounded-xl border border-line bg-paper-raised p-3">
          <label htmlFor="pedido" className="block font-medium">O que devemos construir?</label>
          <textarea id="pedido" required minLength={20} maxLength={4000} rows={4} value={desc} onChange={(e) => setDesc(e.target.value)}
            placeholder="Ex.: site da minha floricultura para receber pedidos de buquês e acompanhar o atendimento"
            className="block w-full rounded-lg border border-line-strong bg-paper-raised p-2 text-base" />
          <Button type="submit" disabled={!!busy || desc.trim().length < 20}>{busy === "interpret" ? "Enviando…" : "Interpretar pedido"}</Button>
        </form>
      )}

      {spec && (
        <section className="space-y-2 rounded-xl border border-line bg-paper-raised p-3" aria-label="Escopo">
          <div className="flex flex-wrap items-center gap-2"><strong>Escopo v{spec.version}</strong><Chip>{spec.status}</Chip>{spec.simulated && <SimulatedTag />}</div>
          <p className="text-ink-soft">{spec.spec.summary}</p>
          <details><summary className="cursor-pointer">Requisitos ({spec.spec.requirements.length})</summary>
            <ul className="mt-1 list-disc pl-5">{spec.spec.requirements.map((r) => <li key={r.id}>{r.id} · {r.title}{r.essential ? "" : " (opcional)"}</li>)}</ul></details>
          {spec.gaps.length > 0 && (
            <div className="rounded-lg bg-ochre-tint p-2 text-ochre"><strong>Fora do que construímos hoje:</strong>
              <ul className="list-disc pl-5">{spec.gaps.map((g) => <li key={g.capability}>{g.label}: {g.proposal}</li>)}</ul></div>
          )}
          <div><strong>Conformidade:</strong> {spec.blockers.length ? <span className="text-danger">{spec.blockers.length} bloqueio(s) crítico(s): {spec.blockers.map((b) => b.reason).join("; ")}</span> : "sem bloqueio crítico"}
            {spec.pending.length > 0 && <details><summary className="cursor-pointer">{spec.pending.length} pendência(s) do titular ou de profissional</summary>
              <ul className="list-disc pl-5">{spec.pending.map((p) => <li key={p.id}>{p.reason} <span className="text-muted">({p.owner})</span></li>)}</ul></details>}</div>
          {owner && spec.status === "proposto" && (
            <div className="space-y-2">
              {spec.gaps.length > 0 && <label className="flex items-start gap-2"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1 accent-ember" />
                Entendo que as funções acima ficam para fases próprias e quero construir o que é possível agora.</label>}
              <Button disabled={!!busy || (spec.gaps.length > 0 && !ack)} onClick={() => act("accept", `${base}/specs/${spec.id}/accept`, { acknowledgeGaps: ack, confirm: true }, () => "Escopo aceito. Construção iniciada.")}>
                {busy === "accept" ? "Registrando…" : "Aceitar escopo e construir"}</Button>
              <p className="text-xs text-muted">Execução padrão: sandbox SIMULADA (sem custo). A execução real na E2B exige autorização e teto.</p>
            </div>
          )}
        </section>
      )}

      {s.builds.length > 0 && (
        <section className="space-y-2" aria-label="Versões construídas">
          <h3 className="font-semibold">Versões</h3>
          {s.builds.map((b) => {
            const rel = s.releases.filter((r) => r.build_id === b.id);
            const prev = s.previews.find((p) => p.build_id === b.id && p.status === "ativa" && Date.parse(p.expires_at) > Date.now());
            return (
              <div key={b.id} className="space-y-1 rounded-xl border border-line bg-paper-raised p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <strong>v{b.version}</strong>
                  <Chip tone={b.status === "aprovado_nos_testes" ? "sage" : b.status === "executando" ? "ember" : "danger"}>{BUILD_LABEL[b.status] ?? b.status}</Chip>
                  {b.execution === "simulado" ? <Chip tone="ochre">construção simulada</Chip> : <Chip tone="slate">sandbox real</Chip>}
                  <span className="text-xs text-muted">commit {short(b.commit_sha)}</span>
                </div>
                <details className="text-xs text-ink-soft"><summary className="cursor-pointer">Tentativas de construção ({b.iterations.length})</summary>
                  <ol className="mt-1 list-decimal pl-5">{b.iterations.map((it) => (
                    <li key={it.n}>{it.passed ? "passou" : `falhou: ${it.failure}`}{it.tests ? ` · testes ${it.tests.passed}/${it.tests.passed + it.tests.failed}` : ""}{it.verifyFailed?.length ? ` · verificações com falha: ${it.verifyFailed.join(", ")}` : ""}</li>))}</ol></details>
                {b.failure && <p className="text-danger">{b.failure}</p>}
                <div className="flex flex-wrap gap-2">
                  {b.status === "aprovado_nos_testes" && owner && !prev && <Button variant="secondary" disabled={!!busy} onClick={() => act(`prev:${b.id}`, `${base}/builds/${b.id}/preview`, { confirm: true }, () => "Prévia sendo preparada.")}>Abrir prévia</Button>}
                  {prev && <Button variant="secondary" onClick={() => openPreview(prev.id)}>Entrar na prévia ({prev.execution === "simulado" ? "simulada" : "real"})</Button>}
                  {b.commit_sha && <a className="inline-flex min-h-9 items-center rounded-lg px-3 underline" href={`${base}/builds/${b.id}/files`}>Exportar código</a>}
                </div>
                {rel.map((r) => <ReleaseRow key={r.id} r={r} gate={s.gates[r.id]} approvals={s.approvals.filter((a) => String(a.release_id) === r.id)}
                  deployment={s.deployments.find((d) => d.release_id === r.id)} owner={owner} busy={busy}
                  ackPath={accepted ? `${base}/assessments/${accepted.assessment_id}/ack` : null} base={base} act={act} />)}
              </div>
            );
          })}
        </section>
      )}

      {live && <p className="rounded-lg bg-sage-tint p-2 text-sage">No ar: {live.url}{live.simulated ? " (publicação SIMULADA: nada foi publicado de verdade)" : ""}</p>}
      {idleOff && (
        <div className="space-y-2 rounded-lg bg-paper-raised p-3">
          <p>O site saiu do ar por falta de uso. No plano gratuito, ele fica no ar enquanto a empresa está sendo usada.</p>
          {owner && <Button disabled={!!busy} onClick={() => act("reactivate", `${base}/reactivate`, { confirm: true }, () => "Site no ar de novo.")}>Reativar o site</Button>}
        </div>
      )}
      {retiring && <p className="rounded-lg bg-paper-raised p-2 text-muted">Tirando o site do ar: {retiring.url}. Enquanto não terminar, ele ainda pode estar acessível.</p>}
      {owner && (live || retiring) && (
        takeDown ? (
          <div className="space-y-2 rounded-lg border border-line p-3">
            <p>O site sai do ar e quem abrir o endereço não verá mais nada. As versões ficam guardadas: dá para publicar de novo depois.</p>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={!!busy} onClick={() => act("down", `${base}/unpublish`, { confirm: true }, () => { setTakeDown(false); return "Site fora do ar."; })}>Tirar do ar</Button>
              <Button variant="ghost" disabled={!!busy} onClick={() => setTakeDown(false)}>Cancelar</Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" disabled={!!busy} onClick={() => setTakeDown(true)}>{retiring ? "Tentar tirar do ar de novo" : "Tirar o site do ar…"}</Button>
        )
      )}
    </div>
  );
}

function ReleaseRow({ r, gate, approvals, deployment, owner, busy, ackPath, base, act }: {
  r: Release; gate?: Gate; approvals: Approval[]; deployment?: Deployment; owner: boolean; busy: string | null; ackPath: string | null; base: string;
  act: (key: string, path: string, body: unknown, ok?: (d: unknown) => string | void) => Promise<void>;
}) {
  const approved = approvals.find((a) => a.status === "approved");
  const pend = approvals.find((a) => a.status === "pending");
  return (
    <div className="mt-2 space-y-1 border-t border-line pt-2">
      <p>Versão {short(r.commit_sha)} · <Chip>{RELEASE_LABEL[r.status] ?? r.status}</Chip> {deployment && <Chip tone={deployment.status === "publicado" ? "sage" : "neutral"}>{DEPLOY_KIND[deployment.kind] ?? deployment.kind}: {deployment.status}</Chip>}</p>
      {r.status === "built" && gate && !gate.passed && <ul className="list-disc pl-5 text-danger">{gate.blockers.map((b) => <li key={b.id}>{b.reason}</li>)}</ul>}
      {owner && <div className="flex flex-wrap gap-2">
        {r.status === "built" && gate?.blockers.some((b) => b.id === "CMP-CIENCIA") && ackPath &&
          <Button variant="secondary" disabled={!!busy} onClick={() => act("ack", ackPath, { confirm: true }, () => "Ciência registrada.")}>Registrar ciência das pendências</Button>}
        {r.status === "built" && gate?.passed && !pend && !approved &&
          <Button variant="secondary" disabled={!!busy} onClick={() => act("req", `${base}/releases/${r.id}/request-publish`, { confirm: true }, () => "Aprovação pedida.")}>Pedir aprovação de publicação</Button>}
        {pend && <>
          <Button disabled={!!busy} onClick={() => act("ok", `${base}/approvals/${pend.id}/decide`, { decision: "approved" }, () => "Publicação aprovada.")}>Aprovar publicação</Button>
          <Button variant="ghost" disabled={!!busy} onClick={() => act("no", `${base}/approvals/${pend.id}/decide`, { decision: "rejected" })}>Recusar</Button></>}
        {approved && r.status === "built" &&
          <Button disabled={!!busy} onClick={() => act("pub", `${base}/releases/${r.id}/publish`, { confirm: true }, () => "Publicado (simulado).")}>Publicar (simulado)</Button>}
        {r.status === "rolled_back" &&
          <Button variant="ghost" disabled={!!busy} onClick={() => act("back", `${base}/releases/${r.id}/rollback`, { confirm: true }, () => "Versão de retorno criada: peça aprovação para publicá-la.")}>Voltar para esta versão</Button>}
      </div>}
    </div>
  );
}
