"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CompanyState } from "@/lib/app/state";
import { Button } from "../ui";
import { api } from "./api";
import { Overlay } from "./overlay";
import { statusOf } from "./status";

// Configurações. Só abas que funcionam de verdade (D35): "Empresa" (dentro de uma empresa) e "Perfil";
// E-mails e Cobrança entram quando houver envio (marco C) e pagamento (marco D).
// Trocar o nome é decisão do fundador (D38): o servidor versiona e o fluxo refaz o que depende dele.

type Tab = "empresa" | "perfil";
const label = "font-mono text-xs tracking-wide text-ink-soft uppercase";
const input = "block w-full border border-ink bg-paper-raised px-4 py-3 font-display text-xl outline-none focus-visible:ring-2 focus-visible:ring-ink disabled:border-line disabled:bg-paper-sunken disabled:text-ink-soft";
const hint = "font-mono text-[11px] tracking-wide text-muted uppercase";

export function SettingsDialog({ company, onClose, onProfileSaved }: {
  company?: { state: CompanyState; onChange: () => void }; onClose: () => void; onProfileSaved?: (name: string | null) => void;
}) {
  const tabs: [Tab, string][] = company ? [["empresa", "Empresa"], ["perfil", "Perfil"]] : [["perfil", "Perfil"]];
  const [tab, setTab] = useState<Tab>(tabs[0][0]);
  return (
    <Overlay title="Configurações" variant="modal" onClose={onClose}>
      <div role="tablist" aria-label="Seções" className="mb-5 flex gap-6 border-b border-line">
        {tabs.map(([k, name]) => (
          <button key={k} role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`} onClick={() => setTab(k)}
            className={`${label} -mb-px border-b-2 pb-2 ${tab === k ? "border-ink text-ink" : "border-transparent hover:text-ink"}`}>{name}</button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "empresa" && company ? <CompanyTab state={company.state} onChange={company.onChange} /> : <ProfileTab onSaved={onProfileSaved} />}
      </div>
    </Overlay>
  );
}

function CompanyTab({ state, onChange }: { state: CompanyState; onChange: () => void }) {
  const owner = state.role === "owner";
  const base = `/api/companies/${state.company.id}`;
  const current = state.decisions.find((d) => d.topic === "nome" && d.status === "vigente")?.value ?? state.company.displayName;
  const [name, setName] = useState(current);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const status = statusOf(state);
  const active = state.next.kind === "execucao_ativa" ? state.next : null;
  const canPause = status.busy && !(active && active.state === "cancel_requested");
  const canResume = state.next.kind === "em_espera" || active?.state === "paused";

  const clean = name.trim();
  const same = clean === current.trim();
  const invalid = clean.length < 2 || clean.length > 120;

  async function run(key: string, path: string, body: unknown, ok: string) {
    setBusy(key);
    setError(null);
    setDone(null);
    const r = await api(path, body);
    setBusy(null);
    if (!r.ok) return setError(r.message);
    setDone(ok);
    onChange();
  }

  async function confirmRename() {
    await run("rename", `${base}/decisions`, { topic: "nome", value: clean, rationale: "Alterado nas configurações." },
      "Nome alterado. Vou refazer o que depende dele; o andamento aparece no terminal.");
    setReview(false);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!same && !invalid) setReview(true);
  }

  return (
    <>
      <form onSubmit={submit} className="space-y-2">
        <label htmlFor="company-name" className={label}>Nome da empresa</label>
        <input id="company-name" value={name} maxLength={120} disabled={!owner || !!busy}
          onChange={(e) => { setName(e.target.value); setReview(false); setDone(null); }}
          className={input} />
        <p className={hint}>
          {!owner ? "Só quem é dono da empresa pode trocar o nome."
            : same ? "Este é o nome atual. Escreva outro para renomear."
            : invalid ? "Use de 2 a 120 caracteres." : "Revise antes de aplicar."}
        </p>
        {owner && !review && (
          <Button type="submit" className="w-full" disabled={same || invalid || !!busy}>Revisar mudança</Button>
        )}
        {owner && review && (
          <div role="group" aria-label="Confirmar novo nome" className="space-y-3 border border-line bg-paper-sunken p-4">
            <p className="text-sm">
              <b>{current}</b> → <b>{clean}</b>. Identidade, textos, site e documentos que usam o nome serão refeitos.
              A versão anterior fica no histórico.
            </p>
            <div className="flex gap-2">
              <Button type="button" disabled={!!busy} onClick={confirmRename}>{busy === "rename" ? "Aplicando…" : "Confirmar novo nome"}</Button>
              <Button type="button" variant="secondary" disabled={!!busy} onClick={() => setReview(false)}>Voltar</Button>
            </div>
          </div>
        )}
      </form>

      {owner && (
        <div className="mt-6 flex items-center justify-between gap-4 border-t border-line pt-5">
          <div>
            <p className="font-display text-lg">{canResume ? "Retomar o trabalho" : "Pausar a empresa"}</p>
            <p className="font-mono text-[11px] tracking-wide text-muted uppercase">
              {canResume ? "O trabalho está pausado" : canPause ? "Para o trabalho em andamento até você retomar" : "Nada em andamento agora"}
            </p>
          </div>
          {canResume
            ? <Button disabled={!!busy} onClick={() => run("resume", `${base}/control`, { action: "resume" }, "Trabalho retomado.")}>{busy === "resume" ? "Retomando…" : "Retomar"}</Button>
            : <Button variant="secondary" disabled={!canPause || !!busy} onClick={() => run("pause", `${base}/control`, { action: "pause" }, "Trabalho pausado.")}>{busy === "pause" ? "Pausando…" : "Pausar"}</Button>}
        </div>
      )}

      {error && <p role="alert" className="mt-4 rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">{error}</p>}
      {done && <p role="status" className="mt-4 text-sm text-sage">{done}</p>}
    </>
  );
}

function ProfileTab({ onSaved }: { onSaved?: (name: string | null) => void }) {
  const [loaded, setLoaded] = useState<{ fullName: string | null; email: string | null } | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let live = true;
    void api<{ fullName: string | null; email: string | null }>("/api/me/profile").then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.message);
      setLoaded(r.data);
      setName(r.data.fullName ?? "");
    });
    return () => { live = false; };
  }, []);

  const clean = name.trim().replace(/\s+/g, " ");
  const same = clean === (loaded?.fullName ?? "");

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(false);
    const r = await api<{ fullName: string | null }>("/api/me/profile", { fullName: clean });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setLoaded((l) => ({ email: l?.email ?? null, fullName: r.data.fullName }));
    setName(r.data.fullName ?? "");
    setDone(true);
    onSaved?.(r.data.fullName);
  }

  if (!loaded) return error ? <p role="alert" className="text-sm text-danger">{error}</p> : <p role="status" className="text-sm text-muted">Carregando…</p>;
  return (
    <>
    <form onSubmit={save} className="space-y-2">
      <p className="mb-4 font-display text-lg">Seus dados pessoais.</p>
      <label htmlFor="profile-name" className={label}>Nome completo</label>
      <input id="profile-name" value={name} maxLength={120} autoComplete="name" placeholder="Seu nome completo" disabled={busy}
        onChange={(e) => { setName(e.target.value); setDone(false); }} className={input} />
      <p className={hint}>Aparece no seu menu. Deixe em branco para não guardar.</p>
      <label htmlFor="profile-email" className={`${label} block pt-3`}>E-mail</label>
      <input id="profile-email" value={loaded.email ?? ""} disabled readOnly className={input} />
      <p className={hint}>É o e-mail do seu login e não muda por aqui.</p>
      <div className="flex items-center justify-end gap-3 pt-3">
        {done && <p role="status" className="text-sm text-sage">Salvo.</p>}
        <Button type="submit" disabled={same || busy}>{busy ? "Salvando…" : "Salvar"}</Button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">{error}</p>}
    </form>
    {loaded.email && <DeleteAccount email={loaded.email} />}
    </>
  );
}

// Exclusão da conta (R16, ADR 0027; barreiras pedidas pelo fundador em 18/11/2026). Imediata e sem volta, por etapas:
// 1) "Excluir conta…"; 2) digitar o e-mail da conta; 3) marcar que entende que não há como recuperar; 4) confirmar no
// pop-up final. O servidor também exige o e-mail e a ciência marcada.
function DeleteAccount({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [aware, setAware] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const matches = typed.trim().toLowerCase() === email.trim().toLowerCase();

  function reset() {
    setOpen(false);
    setTyped("");
    setAware(false);
    setConfirming(false);
    setError(null);
  }

  function next(e: FormEvent) {
    e.preventDefault();
    if (matches && aware) setConfirming(true);
  }

  async function erase() {
    if (!matches || !aware) return;
    setBusy(true);
    setError(null);
    const r = await api("/api/me/erase", { confirm: typed, ciente: true });
    if (!r.ok) {
      setBusy(false);
      setConfirming(false);
      return setError(r.message);
    }
    router.replace("/entrar?conta=excluida");
    router.refresh();
  }

  return (
    <section aria-labelledby="delete-account" className="mt-8 border-t border-line pt-5">
      <p id="delete-account" className="font-display text-lg">Excluir sua conta</p>
      {!open ? (
        <div className="mt-2 flex items-center justify-between gap-4">
          <p className="text-sm text-ink-soft">Apaga sua conta e todas as suas empresas. Não dá para desfazer.</p>
          <Button variant="secondary" onClick={() => setOpen(true)}>Excluir conta…</Button>
        </div>
      ) : (
        <form onSubmit={next} className="mt-3 space-y-3 border border-danger bg-danger-tint/40 p-4">
          <p className="text-sm">O acesso acaba na hora, em todos os dispositivos. Em seguida apagamos:</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-soft">
            <li>suas empresas, conversas, documentos, sites em prévia, tarefas e rotinas;</li>
            <li>os tweets sobre as suas empresas na conta do Adremai no X;</li>
            <li>seu login e seu perfil.</li>
          </ul>
          <p className="text-sm text-ink-soft">
            Ficam os registros de acesso (data, hora e IP) por 6 meses, como prevê o Marco Civil da Internet, e, só com
            identificadores internos, os registros de custo, de auditoria e o aceite dos termos. Tudo termina em até 30 dias.
          </p>
          <label htmlFor="confirm-email" className={label}>Digite {email} para continuar</label>
          <input id="confirm-email" value={typed} autoComplete="off" spellCheck={false} disabled={busy}
            onChange={(e) => { setTyped(e.target.value); setAware(false); setError(null); }} className={input} />
          {matches && (
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" checked={aware} disabled={busy} onChange={(e) => setAware(e.target.checked)}
                className="mt-0.5 size-5 shrink-0 accent-[var(--danger)]" />
              <span>Entendo que minha conta e todas as minhas empresas serão excluídas e que <b>não há como recuperar</b> nada depois.</span>
            </label>
          )}
          <div className="flex gap-2">
            <Button type="submit" variant="danger" disabled={!matches || !aware || busy}>Continuar</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={reset}>Cancelar</Button>
          </div>
          {error && <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">{error}</p>}
        </form>
      )}
      {confirming && <FinalConfirm busy={busy} onCancel={() => setConfirming(false)} onConfirm={erase} />}
    </section>
  );
}

// Pop-up final: por cima das Configurações. Esc e Tab são tratados aqui (captura), sem fechar o diálogo de trás.
// Foco começa em "Cancelar": Enter por engano não exclui.
function FinalConfirm({ busy, onCancel, onConfirm }: { busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const close = useRef(onCancel);
  useEffect(() => { close.current = onCancel; }, [onCancel]);
  useEffect(() => {
    cancel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close.current(); }
      if (e.key === "Tab" && box.current) {
        e.stopPropagation();
        const f = [...box.current.querySelectorAll<HTMLElement>("button:not([disabled])")];
        if (f.length === 0) return;
        const i = f.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-ink/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}>
      <div ref={box} role="alertdialog" aria-modal="true" aria-labelledby="final-confirm-t" aria-describedby="final-confirm-d"
        className="w-full max-w-md border border-danger bg-paper p-6 shadow-2xl">
        <h2 id="final-confirm-t" className="font-display text-xl font-semibold">Tem certeza?</h2>
        <p id="final-confirm-d" className="mt-3 text-sm">
          Sua conta e todas as suas empresas serão excluídas agora. <b>Não tem como voltar atrás</b>: nem você nem a gente
          consegue recuperar depois.
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button ref={cancel} variant="secondary" disabled={busy} onClick={onCancel}>Cancelar</Button>
          <Button variant="danger" disabled={busy} onClick={onConfirm}>{busy ? "Excluindo…" : "Sim, excluir para sempre"}</Button>
        </div>
      </div>
    </div>
  );
}
