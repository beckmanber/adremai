"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { CompanyState } from "@/lib/app/state";
import { Button, SimulatedTag } from "../ui";
import { api } from "./api";

type Msg = CompanyState["messages"][number];

const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Texto longo (relatórios de execução) aparece resumido, com detalhes sob demanda. */
function Body({ text, className }: { text: string; className: string }) {
  const [full, setFull] = useState(false);
  const long = text.length > 320;
  return (
    <>
      <p className={`${className} whitespace-pre-wrap [overflow-wrap:anywhere] ${long && !full ? "line-clamp-5" : ""}`}>{text}</p>
      {long && <button onClick={() => setFull(!full)} className="mt-1 text-xs font-medium text-ink-soft underline-offset-2 hover:underline">{full ? "Mostrar menos" : "Mostrar tudo"}</button>}
    </>
  );
}

type Links = { onOpenArtifact?: (id: string) => void; onOpenSite?: () => void };

/** Link da mensagem para a entrega que ela anuncia (documento ou site), quando existe. */
function DeliveryLink({ m, onOpenArtifact, onOpenSite }: { m: Msg } & Links) {
  if (m.artifactId && onOpenArtifact) return <button onClick={() => onOpenArtifact(m.artifactId!)} className="ml-1 text-xs font-medium text-ember-strong underline-offset-2 hover:underline">Abrir</button>;
  if (m.previewId && onOpenSite) return <button onClick={onOpenSite} className="ml-1 text-xs font-medium text-ember-strong underline-offset-2 hover:underline">Ver o site</button>;
  return null;
}

function Message({ m, links }: { m: Msg; links: Links }) {
  if (m.role === "fundador") {
    return (
      <li className="flex justify-end">
        <div className="min-w-0 max-w-[88%] rounded-md bg-ink px-3 py-2 text-paper-raised">
          <Body text={m.body} className="text-sm leading-relaxed" />
          <p className="mt-1 text-right text-[11px] text-paper-raised/60">{time(m.createdAt)}</p>
        </div>
      </li>
    );
  }
  const who = m.role === "cofundadora" ? "Seu cofundador" : "Adremai";
  // Desde 09/11/2026 a conversa só recebe resultados (feedOf): toda fala do cofundador aparece como mensagem.
  const frame = m.kind === "alerta"
    ? "border-ochre/30 bg-ochre-tint/60"
    : m.kind === "decisao" ? "border-l-4 border-y-line border-r-line border-l-ember bg-paper-raised" : "border-line bg-paper-raised";
  return (
    <li className="flex min-w-0">
      <div className={`min-w-0 max-w-[94%] rounded-md border px-3 py-2.5 ${frame}`}>
        <p className="mb-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-ink-soft">
          {who}
          {m.kind === "decisao" && <span className="font-normal text-muted">· decisão</span>}
          {m.simulated && <SimulatedTag />}
          <span className="font-normal text-muted">{time(m.createdAt)}</span>
        </p>
        <Body text={m.body.replace(/^\[Simulação\]\s*/, "")} className="text-sm leading-relaxed" />
        <DeliveryLink m={m} {...links} />
      </div>
    </li>
  );
}

export function Conversation({ state, onChange, showMandate = true, onOpenArtifact, onOpenSite }: {
  state: CompanyState; onChange: () => void; showMandate?: boolean } & Links) {
  const end = useRef<HTMLLIElement>(null);
  const count = state.messages.length;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ol aria-label="Conversa" aria-live="polite" className="min-w-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {state.messages.map((m) => <Message key={m.id} m={m} links={{ onOpenArtifact, onOpenSite }} />)}
        {showMandate && state.next.kind === "sem_mandato" && state.role === "owner" && (
          <li><MandateCard entryMode={state.company.entryMode} companyId={state.company.id} onDone={onChange} /></li>
        )}
        <li ref={end} aria-hidden className="h-px" />
      </ol>
      <Composer companyId={state.company.id} disabled={state.role === "viewer"} onSent={onChange} />
    </div>
  );
}

export function MandateCard({ entryMode, companyId, onDone }: { entryMode: string; companyId: string; onDone: () => void }) {
  const [delegate, setDelegate] = useState(true);
  const [autoBuild, setAutoBuild] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function authorize() {
    setBusy(true);
    setError(null);
    const r = await api(`/api/companies/${companyId}/mandate`, { delegate, autoBuild, confirm: true });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    onDone();
  }

  return (
    <section aria-labelledby="autorizar" className="rounded-2xl border border-line-strong bg-paper-raised p-5 shadow-sm">
      <h2 id="autorizar" className="font-display text-xl font-semibold">Autorizar trabalho</h2>
      <p className="mt-1 text-sm text-ink-soft">Antes de consumir qualquer recurso, combinamos o que eu posso fazer sozinho.</p>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-[9rem_1fr]">
        <dt className="font-medium text-muted">O que entra</dt>
        <dd>Pesquisa, direção, nome, identidade, voz e textos, roadmap, construção do site na sandbox com testes e prévia privada.</dd>
        <dt className="font-medium text-muted">Teto</dt>
        <dd>US$ 0 · modo simulado, sem consumo real.</dd>
        <dt className="font-medium text-muted">Validade</dt>
        <dd>7 dias, revogável.</dd>
        <dt className="font-medium text-muted">Não inclui</dt>
        <dd>Publicar, conectar contas, comprar domínio, registrar marca ou anunciar. Cada um pede autorização própria.</dd>
      </dl>
      <label className="mt-4 flex items-start gap-3 rounded-lg bg-paper-sunken p-3 text-sm">
        <input type="checkbox" checked={delegate} onChange={(e) => setDelegate(e.target.checked)} className="mt-0.5 size-4 accent-ember" />
        <span>
          Seu cofundador pode tomar decisões internas{entryMode === "dado" ? " (ideia, público e nome provisório)" : " (como o nome provisório)"}.
          <span className="block text-muted">Você pode mudar qualquer decisão depois. Sem isso, eu paro e pergunto.</span>
        </span>
      </label>
      <label className="mt-2 flex items-start gap-3 rounded-lg bg-paper-sunken p-3 text-sm">
        <input type="checkbox" checked={autoBuild} onChange={(e) => setAutoBuild(e.target.checked)} className="mt-0.5 size-4 accent-ember" />
        <span>
          Construir o site na sandbox e abrir a prévia privada automaticamente.
          <span className="block text-muted">Sem isso, eu monto o escopo e espero o seu aceite antes de construir.</span>
        </span>
      </label>
      {error && <p role="alert" className="mt-3 rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">{error}</p>}
      <Button onClick={authorize} disabled={busy} className="mt-4">{busy ? "Registrando…" : "Autorizar e começar"}</Button>
    </section>
  );
}

function Composer({ companyId, disabled, onSent }: { companyId: string; disabled: boolean; onSent: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    const r = await api(`/api/companies/${companyId}/messages`, { text: body, clientId: crypto.randomUUID() });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    // Só limpa o que foi enviado: o que a pessoa digitou enquanto enviava não se perde.
    setText((cur) => (cur.trim() === body ? "" : cur));
    onSent();
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  return (
    <form onSubmit={send} className="border-t border-line bg-paper px-4 py-3">
      {error && <p role="alert" className="mb-2 text-sm text-danger">{error}</p>}
      <div className="flex items-end gap-2 rounded-md border border-line-strong bg-paper-raised p-1.5 focus-within:border-ember">
        <label htmlFor="mensagem" className="sr-only">Mensagem para seu cofundador</label>
        <textarea id="mensagem" rows={1} maxLength={4000} value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
          placeholder={disabled ? "Seu acesso é somente leitura." : "Escreva para seu cofundador…"}
          className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-base outline-none field-sizing-content" />
        <Button type="submit" disabled={disabled || busy || !text.trim()} aria-label="Enviar mensagem">
          {busy ? "Enviando…" : "Enviar"}
        </Button>
      </div>
      <p className="mt-1.5 px-1 text-xs text-muted">Enter envia · Shift+Enter quebra a linha{text.length > 3500 ? ` · ${4000 - text.length} caracteres restantes` : ""}</p>
    </form>
  );
}
