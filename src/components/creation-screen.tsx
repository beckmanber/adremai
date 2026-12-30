"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { onboardingView, type OnboardingAction } from "@/lib/app/onboarding";
import type { CompanyState } from "@/lib/app/state";
import { api } from "./workspace/api";

const POLL_MS = 5000;
/** Tempo para o "pronta" ser visto antes de o painel abrir sozinho (fundador, 11/12/2026: sem botão para abrir). */
const OPEN_DELAY_MS = 1800;

const hostOf = (url: string | null | undefined) => {
  if (!url) return null;
  try { return new URL(url).host; } catch { return null; }
};

/** Tela de criação: deriva tudo do estado real da empresa, lido do servidor a cada 5 s. */
export function CreationScreen({ initial, owner }: { initial: CompanyState; owner: boolean }) {
  const router = useRouter();
  const id = initial.company.id;
  const [state, setState] = useState(initial);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const v = onboardingView(state, hostOf(state.site.published?.url));
  const done = v.done;

  useEffect(() => {
    if (done) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const r = await api<CompanyState>(`/api/companies/${id}/state`);
      if (stop) return;
      if (r.ok) { setState(r.data); setOffline(false); }
      else if (r.status === 401) { router.replace("/entrar"); return; }
      else if (r.status === 403 || r.status === 404) { router.replace("/"); return; }
      else setOffline(true);
      timer = setTimeout(poll, POLL_MS);
    }
    timer = setTimeout(poll, POLL_MS);
    return () => { stop = true; clearTimeout(timer); };
  }, [id, done, router]);

  // Terminou: o painel abre sozinho, sem pedir clique.
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => router.replace(`/empresas/${id}`), OPEN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [id, done, router]);

  async function act(a: OnboardingAction) {
    setBusy(true);
    setError(null);
    const r = await api(`/api/companies/${id}/${a.path}`, a.body);
    if (!r.ok) setError(r.message);
    else {
      const s = await api<CompanyState>(`/api/companies/${id}/state`);
      if (s.ok) setState(s.data);
    }
    setBusy(false);
  }

  const line = offline ? "Reconectando para atualizar o terminal…" : v.line;
  const rows: [string, boolean][] = [...v.history.slice(done ? -4 : -3).map((t): [string, boolean] => [t, false]), ...(done ? [] : [[line, !v.stop] as [string, boolean]])];
  const stage = offline ? "Conexão interrompida" : v.stepLabel;

  return (
    <div className="criacao">
      <HeatBackground />
      <header>
        {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático da marca */}
        <img src="/brand/wordmark.svg" alt="Adremai" width={114} height={28} />
        <small><i className="dot" aria-hidden />Estúdio de criação</small>
      </header>
      <main>
        <div className="label">Seu cofundador em ação</div>
        {done
          ? <h1>Sua empresa está<br /><em>pronta.</em></h1>
          : <h1>Sua marca está<br /><em>tomando forma.</em></h1>}
        <section className="console" aria-label="Terminal de criação">
          <div className="bar"><span><b aria-hidden>›_</b>Terminal de criação</span><span className="dots" aria-hidden>•••</span></div>
          <div className="log" role="status" aria-live="polite">
            {rows.map(([text, active], i) => (
              <div key={`${i}:${text}`} className={`row${active ? " active" : ""}`}>
                <i aria-hidden>{active ? "›" : v.stop && i === rows.length - 1 && !done ? "!" : "✓"}</i><span>{text}</span>
              </div>
            ))}
          </div>
          <div className="bottom">
            <span>{stage}</span>
            <div className="bars" aria-hidden>
              {Array.from({ length: v.total }, (_, i) => <i key={i} className={i < v.current || (i === v.current && !v.stop) ? "on" : undefined} />)}
            </div>
          </div>
        </section>
        {done ? (
          <p className="action" role="status">Abrindo o painel da sua empresa…</p>
        ) : v.stop ? (
          <div className="stop" role="alert">
            <p>{v.stop.text}</p>
            {owner && v.stop.action && (
              <button type="button" disabled={busy} onClick={() => act(v.stop!.action!)}>{busy ? v.stop.action.busyLabel : v.stop.action.label}</button>
            )}
            {error && <p className="error">{error}</p>}
          </div>
        ) : (
          <>
            <p className="coffee">Pode pegar um cafezinho enquanto seu cofundador trabalha na sua marca.</p>
            <p className="eta">
              <svg aria-hidden width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor"><circle cx="10" cy="10" r="8" /><path d="M10 5v5l3 2" /></svg>
              Tempo estimado de criação · cerca de 20 min
            </p>
          </>
        )}
      </main>
      <footer><span>ADREMAI</span></footer>
    </div>
  );
}

/** Fundo de tecido com calor que segue o cursor (o mesmo da referência), respeitando movimento reduzido. */
function HeatBackground() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current, section = canvas?.closest(".criacao") as HTMLElement | null;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !section || !ctx) return;
    const cloth = document.createElement("canvas"), base = cloth.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let w = 0, h = 0, frame = 0, visible = true, last = 0;
    let spots: { x: number; y: number; time: number }[] = [];
    function paint(now: number) {
      frame = 0;
      ctx!.clearRect(0, 0, w, h);
      ctx!.drawImage(cloth, 0, 0);
      ctx!.globalCompositeOperation = "screen";
      spots = spots.filter((s) => now - s.time < 1900);
      for (const s of spots) {
        const life = 1 - (now - s.time) / 1900, r = Math.min(135, w * 0.2) * (1.15 - life * 0.32);
        const g = ctx!.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
        g.addColorStop(0, `rgba(255,199,100,${0.85 * life})`);
        g.addColorStop(0.31, `rgba(229,87,49,${0.7 * life})`);
        g.addColorStop(0.62, `rgba(133,58,126,${0.53 * life})`);
        g.addColorStop(1, "rgba(34,53,113,0)");
        ctx!.fillStyle = g;
        ctx!.fillRect(s.x - r, s.y - r, r * 2, r * 2);
      }
      ctx!.globalCompositeOperation = "source-over";
      if (spots.length && visible) frame = requestAnimationFrame(paint);
    }
    const request = () => { if (!frame) frame = requestAnimationFrame(paint); };
    function resize() {
      w = canvas!.clientWidth; h = canvas!.clientHeight;
      canvas!.width = cloth.width = w; canvas!.height = cloth.height = h;
      base.fillStyle = "#121310"; base.fillRect(0, 0, w, h);
      for (let row = -h; row < h * 2; row += 4) {
        const v = row / h;
        base.beginPath();
        for (let x = 0; x <= w + 8; x += 8) {
          const u = x / w, y = row + h * (0.19 * Math.sin(u * 5 + v * 3) + 0.12 * Math.cos(u * 7 - v * 2));
          if (!x) base.moveTo(x, y); else base.lineTo(x, y);
        }
        const shine = (1 + Math.sin(v * 14 + 1)) / 2;
        base.strokeStyle = `rgba(224,157,123,${0.12 + 0.43 * shine})`;
        base.stroke();
      }
      spots = [];
      request();
    }
    function touch(x: number, y: number) {
      const now = performance.now();
      if (reduced.matches || now - last < 25) return;
      last = now;
      spots.push({ x, y, time: now });
      if (spots.length > 40) spots.shift();
      request();
    }
    const onPointer = (e: PointerEvent) => { const r = section.getBoundingClientRect(); touch(e.clientX - r.left, e.clientY - r.top); };
    const onScroll = () => {
      if (!visible || reduced.matches || !matchMedia("(pointer: coarse)").matches) return;
      const r = section.getBoundingClientRect(), p = (innerHeight - r.top) / (innerHeight + r.height);
      touch(w * (0.4 + 0.35 * Math.sin(p * 5)), Math.max(0, Math.min(h, innerHeight * 0.55 - r.top)));
    };
    const onReduced = () => { spots = []; request(); };
    section.addEventListener("pointerdown", onPointer);
    section.addEventListener("pointermove", onPointer, { passive: true });
    addEventListener("scroll", onScroll, { passive: true });
    reduced.addEventListener("change", onReduced);
    const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting; if (visible) request(); });
    io.observe(section);
    const ro = new ResizeObserver(resize);
    ro.observe(section);
    return () => {
      section.removeEventListener("pointerdown", onPointer);
      section.removeEventListener("pointermove", onPointer);
      removeEventListener("scroll", onScroll);
      reduced.removeEventListener("change", onReduced);
      io.disconnect(); ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return <div className="bg" aria-hidden><canvas ref={ref} /></div>;
}
