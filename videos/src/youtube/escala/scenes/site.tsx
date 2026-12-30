// Cena 5 (13 s): a cada ~1,3 s sai uma versão nova do site (v1 → v6): a prévia ganha uma seção, o histórico ganha
// uma linha com "Nova versão no ar", o mapa do site ganha uma página e o painel escuro de testes roda de novo.
import { Badge, type Cue, DrawPath, Kicker, LightBg, lerp, Mono, outro, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS, SONDO } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const OUT = secondsOf("site") - 0.65;
const V0 = 1.0;
const V_STEP = 1.35;
const NV = UI.site.versions.length;
const vAt = (i: number) => V0 + i * V_STEP;
const PREV = { x: 880, y: 110, w: 560, h: 400 };
const HIST = { x: 1470, y: 110, w: 350, h: 520 };
const MAP = { x: 880, y: 540, w: 560, h: 430 };
const TESTS = { x: 1470, y: 660, w: 350, h: 310 };

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.4 },
  ...UI.site.versions.map((_, i) => ({ t: vAt(i), sfx: "ding.wav", volume: 0.35 })),
  ...UI.site.versions.flatMap((_, i) => UI.site.testList.map((__, j) => ({ t: vAt(i) + 0.15 + j * 0.12, sfx: "tap-small.wav", volume: 0.1 }))),
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

const card = { borderRadius: 18, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 30px 70px rgba(25,27,24,0.08)", overflow: "hidden" } as const;

export const Site = () => {
  const u = useT();
  const e = outro(u, OUT);
  const v = Math.max(0, Math.min(NV, Math.floor((u - V0) / V_STEP) + 1));
  const kin = (d: number) => prog(u, 0.3 + d, 0.4);
  const pageXY = (i: number): [number, number] => (i === 0 ? [MAP.x + MAP.w / 2, MAP.y + 90] : [MAP.x + 40 + ((i - 1) % 5) * 100 + 40, MAP.y + 250 + (i % 2) * 70]);
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.04, 1000, 520], [7, 1.0, 960, 540], [13, 1.04, 1000, 540]]}>
        <Title copy={COPY.site[0]} u={u} at={0.3} out={OUT} x={130} y={400} />
        <div style={{ opacity: 1 - e }}>
          <div style={{ position: "absolute", left: PREV.x, top: PREV.y, width: PREV.w, height: PREV.h, ...card, opacity: kin(0) }}>
            <div style={{ height: 40, display: "flex", alignItems: "center", gap: 8, padding: "0 14px", backgroundColor: C.paper, borderBottom: `1.5px solid ${C.line}` }}>
              {[0, 1, 2].map((i) => <span key={i} style={{ width: 10, height: 10, borderRadius: 9, backgroundColor: i === 0 ? C.ember : C.line }} />)}
              <Mono size={14} color={C.inkSoft} style={{ marginLeft: 10 }}>{UI.site.url}</Mono>
            </div>
            <div style={{ display: "flex", gap: 14, padding: "10px 18px", fontFamily: SANS, fontSize: 13, color: SONDO.ink }}>
              {UI.site.pages.slice(0, Math.max(1, v)).map((p, i) => <span key={p} style={{ opacity: prog(u, vAt(i), 0.3), fontWeight: i === v - 1 ? 700 : 400 }}>{p}</span>)}
            </div>
            <div style={{ position: "relative", height: PREV.h - 80, overflow: "hidden" }}>
              <div style={{ translate: `0 ${-Math.max(0, v - 2) * 52}px`, transition: "none" }}>
                <div style={{ height: 150, backgroundColor: SONDO.sand, padding: 20 }}>
                  <div style={{ fontFamily: SANS, fontSize: 30, fontWeight: 700, letterSpacing: "-0.05em", color: SONDO.petrol, lineHeight: 1.05, maxWidth: 360 }}>{UI.site.hero}</div>
                </div>
                {UI.site.versions.slice(1).map((_, i) => {
                  const k = prog(u, vAt(i + 1), 0.45);
                  return <div key={i} style={{ height: k * 70, overflow: "hidden", borderTop: `1px solid ${C.sunken}`, padding: k > 0.3 ? "14px 20px" : 0, display: "flex", gap: 10, backgroundColor: i % 2 ? "#fff" : "#fbfaf6" }}>{[0, 1, 2].map((j) => <div key={j} style={{ flex: 1, height: 38, borderRadius: 8, backgroundColor: j === 0 ? SONDO.mint : C.sunken }} />)}</div>;
                })}
              </div>
            </div>
          </div>
          <div style={{ position: "absolute", left: HIST.x, top: HIST.y, width: HIST.w, height: HIST.h, ...card, padding: 20, opacity: kin(0.1) }}>
            <Kicker text={UI.site.history} size={13} />
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column-reverse", gap: 8 }}>
              {UI.site.versions.map((ver, i) => {
                if (u < vAt(i)) return null;
                const k = Math.min(1, pop(u, vAt(i), 13));
                const newest = i === v - 1;
                return (
                  <div key={ver} style={{ padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${newest ? C.olive : C.line}`, backgroundColor: newest ? C.oliveTint : "#fff", opacity: k, scale: lerp(0.8, 1, k), transformOrigin: "50% 0" }}>
                    <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 650, color: C.ink }}>{ver}</div>
                    {newest ? <div style={{ marginTop: 6 }}><Badge label={UI.site.live} tone="olive" size={12} pulse={((u - vAt(i)) % 1.2) / 1.2} /></div> : null}
                  </div>
                );
              })}
            </div>
          </div>
          <div style={{ position: "absolute", left: MAP.x, top: MAP.y, width: MAP.w, height: MAP.h, ...card, opacity: kin(0.2) }}>
            <Kicker text={UI.site.map} size={13} style={{ position: "absolute", left: 20, top: 18 }} />
            <svg width={MAP.w} height={MAP.h} style={{ position: "absolute", left: 0, top: 0 }}>
              {UI.site.pages.slice(1).map((_, j) => {
                const [x0, y0] = pageXY(0);
                const [x1, y1] = pageXY(j + 1);
                return <DrawPath key={j} d={`M${x0 - MAP.x} ${y0 - MAP.y + 22} C ${x0 - MAP.x} ${y0 - MAP.y + 100}, ${x1 - MAP.x} ${y1 - MAP.y - 90}, ${x1 - MAP.x} ${y1 - MAP.y - 20}`} progress={prog(u, vAt(j + 1), 0.5)} color={C.lineStrong} width={2.5} />;
              })}
            </svg>
          </div>
          {UI.site.pages.map((p, i) => {
            const [x, y] = pageXY(i);
            const at = i === 0 ? 0.6 : vAt(i);
            if (u < at) return null;
            const k = Math.min(1.1, pop(u, at + 0.2, 10));
            return <div key={p} style={{ position: "absolute", left: x - 48, top: y - 20, width: 96, height: 40, borderRadius: 10, backgroundColor: i === 0 ? C.ink : "#fff", color: i === 0 ? C.onDark : C.ink, border: `1.5px solid ${i === v - 1 && i > 0 ? C.ember : C.line}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 14, fontWeight: 650, scale: k, opacity: Math.min(1, k * 2) * (1 - e) }}>{p}</div>;
          })}
          <div style={{ position: "absolute", left: TESTS.x, top: TESTS.y, width: TESTS.w, height: TESTS.h, borderRadius: 18, backgroundColor: C.darkRaised, border: `1.5px solid ${C.darkLine}`, boxShadow: "0 30px 70px rgba(0,0,0,0.25)", padding: 20, opacity: kin(0.3) }}>
            <Kicker text={UI.site.tests} size={13} color={C.onDarkMuted} />
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
              {UI.site.testList.map((t, j) => {
                const run = v > 0 ? vAt(v - 1) + 0.15 + j * 0.12 : 99;
                const ok = u >= run;
                const flash = ok ? 1 - prog(u, run, 0.4) : 0;
                return (
                  <div key={t} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ width: 22, height: 22, borderRadius: 99, backgroundColor: ok ? "#3c4a31" : "transparent", border: `1.5px solid ${ok ? "#7ea068" : C.darkLine}`, color: "#cfe3c2", fontSize: 12, display: "flex", alignItems: "center", justifyContent: "center", scale: 1 + flash * 0.3 }}>{ok ? "✓" : ""}</span>
                    <Mono size={16} color={C.onDark}>{t}</Mono>
                    <span style={{ marginLeft: "auto", fontFamily: SANS, fontSize: 12, color: ok ? "#9fbf8a" : C.onDarkMuted }}>{ok ? UI.site.passed : "…"}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Plane>
    </LightBg>
  );
};
