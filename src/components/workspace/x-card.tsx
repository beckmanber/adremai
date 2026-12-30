"use client";

import { useCallback, useState } from "react";
import { ErrorWithPlans } from "@/components/plans/paywall-note";
import type { XState } from "@/lib/social/x-campaigns";
import { DEFAULT_HOUR, FREQUENCIES, FREQUENCY_LABEL, type Frequency } from "@/lib/social/x-shared";
import { usePolling } from "../hooks";
import { api } from "./api";
import { Icon, Loading, Section, ToolBtn } from "./kit";
import { Overlay } from "./overlay";

// X (fundador, 09/11/2026): em vez de gerenciar a conta de cada empresa, o Adremai publica na conta oficial
// tweets sobre o negócio, quando o titular pede. Aqui: a conta, os tweets já publicados sobre a empresa e o
// botão "Tweetar". Publicar acontece no worker do X, com travas e limites; nada é simulado nesta tela.

const XMark = () => (
  <svg aria-hidden viewBox="0 0 24 24" className="size-4 shrink-0 fill-current"><path d="M17.8 3h3.1l-6.8 7.8L22 21h-6.3l-4.9-6.4L5.2 21H2.1l7.3-8.3L1.8 3h6.4l4.4 5.9L17.8 3zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5z" /></svg>
);
const stamp = (iso: string) => new Date(iso).toLocaleString("pt-BR", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short", timeZone: "America/Sao_Paulo" })
  .replace(",", " ·").replace(".", "").toUpperCase();
const at = (h: number) => `${String(h).padStart(2, "0")}h`;
const CADENCE: Record<Frequency, string> = { uma_vez: "um tweet", diaria: "todo dia", dias_uteis: "em dias úteis", semanal: "toda semana" };

export function XCard({ companyId, role }: { companyId: string; role: string }) {
  const [s, setS] = useState<XState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const owner = role === "owner";
  const load = useCallback(async () => {
    const r = await api<XState>(`/api/companies/${companyId}/x`);
    if (r.ok) { setS(r.data); setError(null); } else setError(r.message);
  }, [companyId]);
  usePolling(load, 30_000);

  async function stop() {
    if (!confirm("Parar os tweets sobre a empresa? O que já foi publicado continua no X.")) return;
    setBusy(true);
    const r = await api(`/api/companies/${companyId}/x`, { action: "stop" });
    setBusy(false);
    if (!r.ok) setError(r.message);
    void load();
  }

  const c = s?.campaign;
  return (
    <Section title="X" id="x">
      {!s ? (error ? <p role="alert" className="text-xs text-danger">{error}</p> : <Loading />) : (
        <div className="space-y-3">
          <p className="font-mono text-[13px] text-ink-soft">{s.handle}</p>
          {s.posts.length === 0 ? <p className="text-sm text-muted">Nenhum tweet sobre a empresa ainda.</p> : (
            <ul className="space-y-2">
              {s.posts.slice(0, 3).map((p) => (
                <li key={p.id} className="border border-line-strong bg-paper-raised px-4 py-3">
                  <div className="flex gap-3">
                    <p className="min-w-0 flex-1 font-display text-[16px] leading-snug [overflow-wrap:anywhere]">{p.text}</p>
                    {p.xPostId ? (
                      <a href={`https://x.com/i/status/${encodeURIComponent(p.xPostId)}`} target="_blank" rel="noopener noreferrer" aria-label="Ver no X" className="h-fit text-muted hover:text-ink"><XMark /></a>
                    ) : <span className="text-muted"><XMark /></span>}
                  </div>
                  <p className="mt-2 font-mono text-[11px] tracking-widest text-muted">{stamp(p.publishedAt)}</p>
                </li>
              ))}
            </ul>
          )}
          {c && (
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-soft">
              <span aria-hidden className="size-1.5 rounded-full bg-sage" />Tweets {CADENCE[c.frequency]} às {at(c.hour)}
              {c.nextRunAt && <span className="text-muted">· próximo {new Date(c.nextRunAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}</span>}
              {owner && <button type="button" onClick={stop} disabled={busy} className="ml-1 underline-offset-2 hover:text-danger hover:underline">parar</button>}
            </p>
          )}
          {s.oncePending && <p className="text-xs text-ink-soft">Seu tweet entra na fila e sai nos próximos minutos.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <ToolBtn onClick={() => setOpen(true)} disabled={!owner || !s.eligible} title={!owner ? "Só o titular da conta" : s.reason ?? undefined}><Icon name="send" />Tweetar</ToolBtn>
          </div>
          {!s.eligible && s.reason && <p className="text-xs text-muted">{s.reason}</p>}
          {error && <ErrorWithPlans message={error} className="text-xs text-danger" />}
        </div>
      )}
      {open && s && <TweetDialog companyId={companyId} state={s} onClose={() => setOpen(false)} onDone={() => { setOpen(false); void load(); }} />}
    </Section>
  );
}

function TweetDialog({ companyId, state, onClose, onDone }: { companyId: string; state: XState; onClose: () => void; onDone: () => void }) {
  const [frequency, setFrequency] = useState<Frequency>(state.campaign?.frequency && state.campaign.frequency !== "uma_vez" ? state.campaign.frequency : "diaria");
  const [hour, setHour] = useState(state.campaign?.hour ?? DEFAULT_HOUR);
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    const r = await api(`/api/companies/${companyId}/x`, { action: "start", frequency, hour, consent: state.consentVersion });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    onDone();
  }

  return (
    <Overlay variant="modal" title="Tweet" onClose={onClose}>
      <div className="space-y-5">
        <p className="flex items-start gap-2 bg-paper-sunken px-3 py-2.5 text-sm text-ink-soft"><Icon name="info" className="mt-0.5" />O Adremai escreve e publica tweets sobre o seu negócio na conta {state.handle}.</p>
        <fieldset>
          <legend className="font-mono text-[12px] tracking-widest uppercase">Frequência</legend>
          <div className="mt-3 space-y-2.5">
            {FREQUENCIES.map((f) => (
              <label key={f} className="flex cursor-pointer items-center gap-3 font-mono text-[13px] tracking-widest uppercase">
                <input type="radio" name="frequencia" value={f} checked={frequency === f} onChange={() => setFrequency(f)} className="size-4 accent-ink" />
                <span>{FREQUENCY_LABEL[f][0]}</span><span className="text-muted">{FREQUENCY_LABEL[f][1]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <button type="button" onClick={() => setAdvanced(!advanced)} aria-expanded={advanced} className="font-mono text-[12px] tracking-widest text-ink-soft uppercase hover:text-ink">
            Avançado {advanced ? "▴" : "▾"}
          </button>
          {advanced && (
            <label className="mt-2 flex items-center gap-2 text-sm">
              Horário (São Paulo)
              <select value={hour} disabled={frequency === "uma_vez"} onChange={(e) => setHour(Number(e.target.value))} className="rounded border border-line-strong bg-paper-raised px-2 py-1">
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{at(h)}</option>)}
              </select>
            </label>
          )}
        </div>
        <p className="text-sm text-ink-soft">Cada tweet deve custar 1 crédito. Se não for publicado, o crédito volta.</p>
        <p className="text-xs leading-relaxed text-muted">{state.consentText}</p>
        {error && <ErrorWithPlans message={error} />}
        <button type="button" onClick={start} disabled={busy}
          className="w-full rounded border border-ink bg-ink py-3 font-mono text-[14px] tracking-[0.2em] text-paper-raised uppercase hover:bg-ink/90 disabled:opacity-50">
          {busy ? "Iniciando…" : frequency === "uma_vez" ? "Tweetar agora" : "Iniciar tweets"}
        </button>
      </div>
    </Overlay>
  );
}
