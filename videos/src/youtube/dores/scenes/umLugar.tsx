// Cena 2 (8 s): o ponto ember se abre no painel do Adremai, calmo; as abas passam uma a uma (Agora, Site, Próximas
// tarefas, O negócio, Documentos, Rotinas), cada uma com o seu conteúdo, enquanto a câmera desliza.
import type React from "react";
import { Easing } from "remotion";
import { Badge, type Cue, Ghost, Kicker, LightBg, outro, Plane, prog, Title, track, useT } from "../../kit";
import { C, SANS, SONDO } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const OUT = secondsOf("umLugar") - 0.6;
const P = { x: 260, y: 230, w: 1400, h: 740 };
const TAB0 = 1.5;
const TAB_STEP = 0.95;
const tabAt = (u: number) => Math.max(0, Math.min(UI.umLugar.sections.length - 1, Math.floor((u - TAB0) / TAB_STEP)));

export const cues: Cue[] = [
  { t: 0.05, sfx: "swell.wav", volume: 0.35 },
  ...UI.umLugar.sections.map((_, i) => ({ t: TAB0 + i * TAB_STEP, sfx: i ? "tap-small.wav" : "note-3.wav", volume: 0.3 })),
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

const Row = ({ children, k }: { children: React.ReactNode; k: number }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "18px 22px", borderRadius: 14, border: `1.5px solid ${C.line}`, opacity: k, translate: `0 ${(1 - k) * 20}px`, fontFamily: SANS, fontSize: 24, fontWeight: 620, color: C.ink }}>{children}</div>
);
const Check = () => <span style={{ width: 30, height: 30, borderRadius: 99, backgroundColor: C.olive, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>✓</span>;

/** Conteúdo de cada aba; `k` é a entrada local (0→1). */
const TAB_CONTENT: ((k: (i: number) => number) => React.ReactNode)[] = [
  (k) => (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 22 }}>
      {UI.umLugar.now.map((t, i) => <Row key={t} k={k(i)}><Check />{t}</Row>)}
    </div>
  ),
  (k) => (
    <div style={{ display: "flex", gap: 22 }}>
      <div style={{ flex: 1.4, height: 380, borderRadius: 16, backgroundColor: SONDO.sand, padding: 34, opacity: k(0) }}>
        <div style={{ fontFamily: SANS, fontSize: 44, fontWeight: 700, letterSpacing: "-0.05em", color: SONDO.petrol, maxWidth: 480, lineHeight: 1.05 }}>{UI.umLugar.siteHero}</div>
        <div style={{ marginTop: 22, display: "inline-block", padding: "12px 20px", borderRadius: 10, backgroundColor: SONDO.petrol, color: "#fff", fontFamily: SANS, fontWeight: 650, fontSize: 17 }}>{UI.umLugar.siteCta}</div>
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
        {[0, 1, 2].map((i) => <div key={i} style={{ flex: 1, borderRadius: 14, border: `1.5px solid ${C.line}`, padding: 20, opacity: k(i + 1) }}><div style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: SONDO.mint }} /><Ghost w="70%" style={{ marginTop: 12 }} /></div>)}
      </div>
    </div>
  ),
  (k) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {UI.umLugar.tasks.map((t, i) => <Row key={t} k={k(i)}><span style={{ width: 12, height: 12, borderRadius: 99, backgroundColor: C.ember }} />{t}<span style={{ marginLeft: "auto" }}><Badge label={UI.umLugar.choose} tone="muted" size={15} /></span></Row>)}
    </div>
  ),
  (k) => (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 22 }}>
      {UI.umLugar.business.map(([label, value], i) => (
        <div key={label} style={{ borderRadius: 16, border: `1.5px solid ${C.line}`, padding: 26, opacity: k(i), translate: `0 ${(1 - k(i)) * 20}px` }}>
          <Kicker text={label} size={13} />
          <div style={{ fontFamily: SANS, fontSize: 40, fontWeight: 700, letterSpacing: "-0.04em", color: C.ink, marginTop: 10 }}>{value}</div>
        </div>
      ))}
    </div>
  ),
  (k) => (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18 }}>
      {UI.umLugar.docs.map((d, i) => <Row key={d} k={k(i)}><span style={{ width: 34, height: 42, borderRadius: 6, border: `2px solid ${C.lineStrong}` }} />{d}</Row>)}
    </div>
  ),
  (k) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {UI.umLugar.routines.map((r, i) => <Row key={r} k={k(i)}><Check />{r}<span style={{ marginLeft: "auto" }}><Badge label={UI.umLugar.active} tone="olive" size={15} /></span></Row>)}
    </div>
  ),
];

export const UmLugar = () => {
  const u = useT();
  const r = track(u, [[0, 30], [0.9, 2300]], Easing.inOut(Easing.cubic));
  const e = outro(u, OUT, 0.5);
  const active = u < TAB0 ? 0 : tabAt(u);
  const tabStart = active === 0 ? 0.9 : TAB0 + active * TAB_STEP;
  const slide = prog(u, tabStart, 0.35);
  const k = (i: number) => prog(u, tabStart + 0.06 * i, 0.35);
  const indicatorKeys: [number, number][] = [[0, 0], ...UI.umLugar.sections.slice(1).flatMap((_, j) => { const t = TAB0 + (j + 1) * TAB_STEP; return [[t, j], [t + 0.3, j + 1]] as [number, number][]; })];
  const indicatorX = track(u, indicatorKeys, Easing.out(Easing.cubic));
  return (
    <LightBg>
      <div style={{ position: "absolute", inset: 0, clipPath: `circle(${r}px at 960px 540px)` }}>
        <Plane u={u} keys={[[0, 1.06, 960, 560], [8, 1.0, 960, 560]]}>
          <Title copy={COPY.umLugar[0]} u={u} at={0.6} out={OUT} align="center" x={0} y={80} />
          <div style={{ position: "absolute", left: P.x, top: P.y, width: P.w, height: P.h, borderRadius: 22, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 40px 100px rgba(25,27,24,0.1)", overflow: "hidden", opacity: 1 - e, translate: `0 ${e * 30}px` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "26px 36px", borderBottom: `1.5px solid ${C.line}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <span style={{ width: 52, height: 52, borderRadius: 14, backgroundColor: SONDO.petrol, color: SONDO.mint, fontFamily: SANS, fontWeight: 750, fontSize: 26, display: "flex", alignItems: "center", justifyContent: "center" }}>S</span>
                <span style={{ fontFamily: SANS, fontSize: 32, fontWeight: 680, letterSpacing: "-0.04em", color: C.ink }}>{UI.umLugar.company}</span>
              </div>
              <Badge label={UI.umLugar.live} tone="olive" size={18} />
            </div>
            <div style={{ position: "relative", display: "flex", gap: 8, padding: "18px 30px", borderBottom: `1.5px solid ${C.line}`, backgroundColor: C.paper }}>
              {UI.umLugar.sections.map((s, i) => (
                <span key={s} style={{ width: 200, textAlign: "center", padding: "10px 0", borderRadius: 10, fontFamily: SANS, fontSize: 20, fontWeight: i === active ? 650 : 500, color: i === active ? C.ink : C.inkSoft, opacity: prog(u, 0.9 + i * 0.08, 0.4), position: "relative", zIndex: 1 }}>{s}</span>
              ))}
              <div style={{ position: "absolute", left: 30 + indicatorX * 208, top: 18, width: 200, height: 44, borderRadius: 10, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 6px 14px rgba(25,27,24,0.06)" }} />
            </div>
            <div style={{ padding: 36, opacity: slide, translate: `${(1 - slide) * 40}px 0` }}>{TAB_CONTENT[active](k)}</div>
          </div>
        </Plane>
      </div>
    </LightBg>
  );
};
