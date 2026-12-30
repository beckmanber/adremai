"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

// Prévia do site incorporada no painel (redesign 25/11/2026): a mesma prévia privada do botão "Abrir prévia",
// aberta por ticket assinado e de curta duração, na origem isolada da prévia (PREVIEW_ORIGIN). O proxy da prévia
// só deixa o painel do Adremai incorporá-la (frame-ancestors); o site público continua com frame-ancestors 'none'.
// Sem editor: o gerador ainda não entrega blocos editáveis com IDs estáveis, histórico e publicação com
// rollback, e a prévia é de outra origem (o painel não toca no DOM dela). Visualizar e ampliar, só isso.

type Health = { state: "disponivel" | "indisponivel" | "encerrada" | "simulada" };
type Frame = { url: string } | { error: string } | null;

/**
 * Moldura no formato de uma tela de computador (fundador, 27/11/2026: "deixe no formato certo"): o site é
 * desenhado numa janela de 1440 × 900 e reduzido para caber na largura do painel, sem cortar nem esticar.
 */
const SCREEN = { w: 1440, h: 900 };
function Screen({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / SCREEN.w));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="site-screen" style={{ aspectRatio: `${SCREEN.w} / ${SCREEN.h}` }}>
      <div style={{ width: SCREEN.w, height: SCREEN.h, transform: `scale(${scale})`, transformOrigin: "0 0", visibility: scale ? "visible" : "hidden" }}>{children}</div>
    </div>
  );
}

/** Pede um ticket novo depois de conferir no destino que a prévia responde. */
async function ticketFor(base: string, previewId: string): Promise<{ url: string } | { error: string }> {
  const h = await api<Health>(`${base}/previews/${previewId}/health`);
  if (!h.ok) return { error: `Não foi possível verificar a prévia: ${h.message}` };
  if (h.data.state === "encerrada") return { error: "Esta prévia já encerrou. Abra uma nova pelo menu do site." };
  if (h.data.state === "indisponivel") return { error: "A prévia não está respondendo agora. Você pode abrir uma nova pelo menu do site." };
  const t = await api<{ url: string }>(`${base}/previews/${previewId}/ticket`);
  return t.ok ? { url: t.data.url } : { error: t.message };
}

export function SitePreview({ companyId, previewId, name, onUnavailable, onEdit }: { companyId: string; previewId: string; name: string; onUnavailable?: () => void; onEdit?: () => void }) {
  const base = `/api/companies/${companyId}/build`;
  const dialog = useRef<HTMLDialogElement>(null);
  const [frame, setFrame] = useState<Frame>(null);
  const [big, setBig] = useState<Frame>(null);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    let live = true;
    void ticketFor(base, previewId).then((r) => {
      if (!live) return;
      setFrame(r);
      if ("error" in r) onUnavailable?.();
    });
    return () => { live = false; };
  }, [base, previewId, onUnavailable]);

  // Ampliar abre com ticket novo: o da prévia incorporada pode ter vencido (vale poucos minutos).
  const open = useCallback(async () => {
    if (opening) return;
    setOpening(true);
    setBig(null);
    dialog.current?.showModal();
    const r = await ticketFor(base, previewId);
    setOpening(false);
    setBig(r);
  }, [base, opening, previewId]);

  function close() {
    dialog.current?.close();
    setBig(null);
  }

  return (
    <div className="site-browser">
      <header className="preview-tools">
        <strong>Prévia do site</strong>
        {onEdit && <EditButton onClick={onEdit} />}
        <button type="button" onClick={open} disabled={!frame || "error" in frame} aria-label="Ampliar prévia"><span aria-hidden>⛶</span> Ampliar</button>
      </header>
      {!frame ? <p role="status">Carregando prévia…</p>
        : "error" in frame ? <p role="alert">{frame.error}</p>
        : <Screen><iframe title={`Site de ${name}`} src={frame.url} sandbox="allow-same-origin allow-forms allow-top-navigation-by-user-activation" referrerPolicy="no-referrer" /></Screen>}
      <Lightbox dialog={dialog} label="Prévia ampliada" name={name} onClose={close}>
        {!big ? <p role="status">Abrindo a prévia…</p>
          : "error" in big ? <p role="alert">{big.error}</p>
          : <iframe title="Prévia ampliada" src={big.url} sandbox="allow-same-origin allow-forms allow-top-navigation-by-user-activation" referrerPolicy="no-referrer" />}
      </Lightbox>
    </div>
  );
}

/** "Editar textos" fica junto de "Abrir em nova aba" e "Ampliar" (fundador, 27/11/2026). */
function EditButton({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick}><span aria-hidden>✎</span> Editar textos</button>;
}

/** Site ampliado sobre o painel, com fundo desfocado: Esc, "Fechar" ou clique no fundo fecham. */
function Lightbox({ dialog, label, name, onClose, children }: {
  dialog: React.RefObject<HTMLDialogElement | null>; label: string; name: string; onClose: () => void; children: React.ReactNode;
}) {
  return (
    <dialog ref={dialog} className="site-lightbox" aria-label={label}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => {
        if (e.target !== dialog.current) return;
        const r = dialog.current.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
      }}>
      <header className="preview-tools"><strong>{name}</strong><button type="button" onClick={onClose}>Fechar ×</button></header>
      {children}
    </dialog>
  );
}

/**
 * Site no ar na aba Site (fundador, 27/11/2026): o próprio endereço público, navegável, com "abrir em nova aba"
 * e "ampliar" com fundo desfocado. Só endereço https real (nunca a publicação simulada .invalid). O site só
 * aceita a moldura do painel (frame-ancestors do T1); a moldura não roda scripts nem toca no DOM dele.
 */
export function SiteLive({ url, name, onEdit }: { url: string; name: string; onEdit?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [big, setBig] = useState(false);
  const [loaded, setLoaded] = useState(false);
  let safe: string | null = null;
  // Desenvolvimento: também o site servido neste computador pela hospedagem local (http://localhost:<porta>).
  const localDev = (u: URL) => process.env.NODE_ENV !== "production" && u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
  try { const u = new URL(url); safe = (u.protocol === "https:" && !u.hostname.endsWith(".invalid")) || localDev(u) ? u.href : null; } catch { safe = null; }
  if (!safe) return null;
  const close = () => { dialog.current?.close(); setBig(false); };
  const frame = (title: string, onLoad?: () => void) => <iframe title={title} onLoad={onLoad} src={safe!} sandbox="allow-same-origin allow-forms allow-popups allow-top-navigation-by-user-activation" referrerPolicy="no-referrer" />;
  return (
    <div className="site-browser">
      <header className="preview-tools">
        <strong>Seu site no ar</strong>
        <span className="flex gap-2">
          {onEdit && <EditButton onClick={onEdit} />}
          <a href={safe} target="_blank" rel="noopener noreferrer" className="preview-tool-link"><span aria-hidden>↗</span> Abrir em nova aba</a>
          <button type="button" onClick={() => { setBig(true); dialog.current?.showModal(); }} aria-label="Ampliar site"><span aria-hidden>⛶</span> Ampliar</button>
        </span>
      </header>
      {!loaded && <p role="status">Carregando seu site…</p>}
      <div hidden={!loaded}><Screen>{frame(`Site de ${name}`, () => setLoaded(true))}</Screen></div>
      <Lightbox dialog={dialog} label="Site ampliado" name={name} onClose={close}>
        {big && frame("Site ampliado")}
      </Lightbox>
    </div>
  );
}
