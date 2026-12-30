"use client";

import { useCallback, useState } from "react";
import type { CompanyState } from "@/lib/app/state";
import { Button, Spinner } from "../ui";
import { api } from "./api";
import { DomainPanel } from "./site-domain";
import { SiteTextEditor } from "./site-editor";
import { SiteLive, SitePreview } from "./site-preview";
import { usd } from "@/lib/ui/format";
import { Icon, Key, KeyGroup, MoreMenu, ToolBtn } from "./kit";

// Cartão "Site" (D37): o estado vem do banco (state.site) e a disponibilidade é verificada no destino
// ANTES de abrir: "ativa até X" no banco não garante que a sandbox responda. Prévia nova só com o
// custo máximo à vista, calculado pelo servidor com a mesma regra da reserva.

type Health = { state: "disponivel" | "indisponivel" | "encerrada" | "simulada"; expiresAt: string | null; checkedAt: string };
type Note = { tone: "danger" | "ochre" | "sage"; text: string };

const hour = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export function SiteCard({ embedded = false, state, onOpenDetails, onChanged }: { embedded?: boolean; state: CompanyState; onOpenDetails: () => void; onChanged: () => void }) {
  const s = state.site;
  const cid = state.company.id;
  const base = `/api/companies/${cid}/build`;
  const owner = state.role === "owner";
  const [busy, setBusy] = useState<"abrir" | "nova" | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [editing, setEditing] = useState(false);

  const markUnavailable = useCallback(() => setUnavailable(true), []);

  async function openSite() {
    if (!s.preview) return;
    setBusy("abrir");
    setNote(null);
    // Janela aberta no clique (sem bloqueio de pop-up); só recebe o endereço depois da verificação.
    const w = window.open("about:blank", "_blank");
    const h = await api<Health>(`${base}/previews/${s.preview.id}/health`);
    if (!h.ok || h.data.state === "indisponivel" || h.data.state === "encerrada") {
      w?.close();
      setBusy(null);
      setUnavailable(true);
      setNote({ tone: "danger", text: !h.ok ? `Não foi possível verificar a prévia: ${h.message}`
        : h.data.state === "encerrada" ? "Esta prévia já encerrou." : "A prévia não está respondendo agora. Você pode abrir uma nova." });
      onChanged();
      return;
    }
    const t = await api<{ url: string }>(`${base}/previews/${s.preview.id}/ticket`);
    setBusy(null);
    if (!t.ok) { w?.close(); return setNote({ tone: "danger", text: t.message }); }
    if (w) { w.opener = null; w.location.href = t.data.url; } else window.open(t.data.url, "_blank", "noopener,noreferrer");
    if (h.data.state === "simulada") setNote({ tone: "ochre", text: "Esta prévia é simulada: a página mostra o aviso, não um servidor real." });
  }

  async function newPreview() {
    const buildId = s.newPreview?.buildId;
    if (!buildId) return;
    setBusy("nova");
    setNote(null);
    const r = await api(`${base}/builds/${buildId}/preview`, { confirm: true });
    setBusy(null);
    setConfirming(false);
    if (!r.ok) return setNote({ tone: "danger", text: r.message });
    setUnavailable(false);
    setNote({ tone: "sage", text: "Abrindo uma nova prévia. Leva cerca de um minuto." });
    onChanged();
  }

  const offer = s.newPreview;
  const costText = offer ? (offer.real ? `Fica aberta por ${offer.minutes} minutos. Custo máximo de ${usd(offer.maxCostMicros)}, reservado antes de abrir.`
    : `Fica aberta por ${offer.minutes} minutos, sem custo (prévia simulada).`) : "";
  const canEdit = owner && (s.stage === "construido" || !!s.published?.url);
  const canNew = owner && !!offer?.available && (!s.preview || unavailable);
  // Fundador, 09/11/2026: o cartão mostra o endereço e as ações, como uma ficha; nada de texto de registro.
  const address = s.published?.url ?? null;
  const line = address ? null
    : s.preview && !unavailable ? `Prévia privada · aberta até ${hour(s.preview.expiresAt)}${s.preview.execution === "simulado" ? " · simulada" : ""}`
    : s.stage === "construindo" ? "Construindo e testando o site…"
    : s.stage === "falhou" ? "A última construção não passou nos testes."
    : s.stage === "construido" ? `Versão ${s.version} pronta · ainda sem endereço público`
    : s.stage === "escopo" ? "Escopo do site definido. O site faz parte da primeira entrega."
    : "A primeira entrega já inclui seu site, a estratégia, o nome, a marca e os textos.";

  return (
    <div className="space-y-3">
      <DomainPanel key={cid} companyId={cid} owner={owner} published={state.company.published} />
      <dl className="site-stats">
        <div><dt>Visitas ao site</dt><dd>{state.company.published ? "—" : "0"}</dd><small>{state.company.published ? "Medição indisponível" : "Antes da publicação"}</small></div>
        <div><dt>Publicação</dt><dd>{state.company.published ? "Publicado" : "Privado"}</dd><small>{s.updatedAt ? "Atualizado em " + new Date(s.updatedAt).toLocaleDateString("pt-BR") : "Sem atualização registrada"}</small></div>
      </dl>
      <p className={`flex items-center gap-2 font-mono text-[13px] ${s.stage === "falhou" ? "text-danger" : "text-ink-soft"}`}>
        {s.stage === "construindo" ? <Spinner label="Construindo" /> : <Icon name="link" />}
        {address ? <a href={address} target="_blank" rel="noopener noreferrer" className="truncate underline-offset-2 hover:underline">{address}</a> : <span className="min-w-0">{line}</span>}
      </p>

      {s.stage === "nenhum" ? (state.role !== "viewer" && <ToolBtn onClick={onOpenDetails}>Descrever o site</ToolBtn>) : (
        <KeyGroup label="Ações do site">
          {s.preview && !unavailable && !address && <Key onClick={openSite} disabled={busy !== null}>{busy === "abrir" ? "Verificando…" : <><Icon name="open" />Abrir prévia</>}</Key>}
          <MoreMenu items={[
            { label: "Nova prévia", icon: "⟳", disabled: !canNew, hint: !owner ? "só o titular" : !offer?.available && offer ? "indisponível agora" : s.preview && !unavailable ? "já aberta" : undefined, onClick: () => setConfirming(true) },
            { label: "Detalhes da construção", icon: "⚙", onClick: onOpenDetails },
          ]} />
        </KeyGroup>
      )}

      {canNew && (confirming || unavailable) && (
        <div className="space-y-2 border border-line bg-paper p-3">
          <p className="text-sm">{costText}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={busy !== null} onClick={newPreview}>{busy === "nova" ? "Pedindo…" : "Abrir uma nova prévia"}</Button>
            {!unavailable && <Button variant="ghost" onClick={() => setConfirming(false)}>Cancelar</Button>}
          </div>
        </div>
      )}

      {/* Publicado: o site no ar; antes da publicação, a prévia privada. */}
      {embedded && editing && owner && <SiteTextEditor companyId={cid} name={state.company.displayName} onClose={() => setEditing(false)}
        onSaved={(text) => { setNote({ tone: "sage", text }); onChanged(); }} />}
      {embedded && (address && state.company.published ? <SiteLive key={s.published?.at} url={address} name={state.company.displayName} onEdit={canEdit ? () => setEditing(true) : undefined} />
        : s.preview && <SitePreview key={s.preview.id} companyId={cid} previewId={s.preview.id} name={state.company.displayName} onUnavailable={markUnavailable} onEdit={canEdit ? () => setEditing(true) : undefined} />)}
      {note && <p role={note.tone === "danger" ? "alert" : "status"} className={`text-sm ${note.tone === "danger" ? "text-danger" : note.tone === "ochre" ? "text-ochre" : "text-sage"}`}>{note.text}</p>}
    </div>
  );
}
