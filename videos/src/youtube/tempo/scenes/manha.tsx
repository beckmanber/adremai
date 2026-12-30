// Cena 3 (15 s): manhã, 08:00 → 12:00. Sozinho: caixa de entrada subindo, post escrito e apagado, renovações, a
// conversa com cliente cancelada. Com o Adremai: entregas prontas, conversa com a Marina, o que ela disse, uma ideia.
import { Badge, countUp, type Cue, Kicker, LightBg, lerp, Mono, Plane, pop, prog, track, Typing, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { ToolIcon } from "../../dores/icons";
import { UI } from "../copy";
import { secondsOf } from "../timeline";
import { HalfCard, hhmm, Split } from "../split";

const D = secondsOf("manha");
const L = UI.manha;

export const cues: Cue[] = [
  { t: 0.6, sfx: "pop.wav", volume: 0.35 },
  ...[1.2, 1.7, 2.2].map((t) => ({ t, sfx: "note-4.wav", volume: 0.3 })),
  { t: 3.0, sfx: "receive.wav", volume: 0.3 },
  { t: 4.5, sfx: "pop.wav", volume: 0.4 },
  { t: 5.6, sfx: "key-1.wav", volume: 0.2 },
  ...[8.6, 9.4, 10.2].map((t) => ({ t, sfx: "tap-small.wav", volume: 0.3 })),
  { t: 9.0, sfx: "receive.wav", volume: 0.25 },
  { t: 11.5, sfx: "fall.wav", volume: 0.35 },
  { t: 11.8, sfx: "ding.wav", volume: 0.5 },
];

export const Manha = () => {
  const u = useT();
  const clock = hhmm(track(u, [[0, 8 * 60], [D, 12 * 60]]));
  const typing = u < 7.3 ? u : 7.3 - (u - 7.3) * 1.6;
  const enter = (at: number) => ({ opacity: prog(u, at, 0.4), translate: `0 ${(1 - prog(u, at, 0.4)) * 30}px` });
  const left = (
    <>
      <HalfCard y={170} h={300} style={enter(0.6)}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <Kicker text={L.inbox} size={15} />
          <span style={{ fontSize: 56, fontWeight: 700, letterSpacing: "-0.05em", color: "#b3402f" }}>{countUp(u, 0.8, 9, 47)}<span style={{ fontSize: 18, fontWeight: 600, color: C.muted, marginLeft: 8 }}>{L.unread}</span></span>
        </div>
        <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          {[0, 1, 2, 3].map((i) => <div key={i} style={{ height: 30, borderRadius: 8, backgroundColor: C.sunken, width: `${90 - i * 8}%`, translate: `${Math.sin(u * 3 + i) * 3}px 0` }} />)}
        </div>
      </HalfCard>
      <HalfCard y={500} h={170} style={enter(5.0)}>
        <Kicker text={L.draft} size={15} />
        <div style={{ marginTop: 14, fontSize: 28, color: C.ink }}><Typing text={L.draftText} u={Math.max(5.6, typing)} at={5.6} cps={9} /></div>
      </HalfCard>
      {[9.0, 10.0].map((t, i) => u >= t ? <div key={t} style={{ position: "absolute", left: 80 + i * 40, top: 700 + i * 70, width: 640, display: "flex", alignItems: "center", gap: 14, padding: "14px 18px", borderRadius: 14, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 14px 30px rgba(25,27,24,0.1)", opacity: Math.min(1, pop(u, t, 14)) }}><ToolIcon i={i * 5 + 1} size={36} /><span style={{ fontFamily: SANS, fontSize: 21, fontWeight: 600, color: C.ink }}>{L.renewed}</span></div> : null)}
      {u >= 11.5 ? (
        <HalfCard y={880} h={130} style={{ ...enter(11.5), border: "1.5px solid #e2b3a8", backgroundColor: "#fbecea" }}>
          <div style={{ fontSize: 26, fontWeight: 700, color: "#a1362a", textDecoration: "line-through" }}>{L.canceled}</div>
          <div style={{ fontSize: 19, color: "#a1362a", marginTop: 6 }}>{L.canceledWhy}</div>
        </HalfCard>
      ) : null}
    </>
  );
  const right = (
    <>
      <HalfCard y={170} h={230} style={enter(0.6)}>
        <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-0.03em", color: C.ink }}>{L.morning}</div>
        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          {L.deliveries.map((d, i) => (
            <div key={d} style={{ display: "flex", alignItems: "center", gap: 12, opacity: prog(u, 1.2 + i * 0.5, 0.3) }}>
              <span style={{ width: 28, height: 28, borderRadius: 99, backgroundColor: C.olive, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15 }}>✓</span>
              <span style={{ fontSize: 22, color: C.inkSoft }}>{d}</span>
            </div>
          ))}
        </div>
      </HalfCard>
      <HalfCard y={430} h={200} style={enter(4.5)}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <span style={{ width: 70, height: 70, borderRadius: 99, backgroundColor: C.emberTint, border: `2px solid ${C.ember}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 700, color: C.emberStrong }}>MT</span>
          <div style={{ flex: 1 }}>
            <Mono size={18} color={C.muted}>09:30</Mono>
            <div style={{ fontSize: 28, fontWeight: 700, color: C.ink, letterSpacing: "-0.03em" }}>{L.call}</div>
            <div style={{ fontSize: 20, color: C.inkSoft }}>{L.callWho}</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 5, height: 50 }}>
            {Array.from({ length: 9 }, (_, i) => <span key={i} style={{ width: 6, borderRadius: 9, backgroundColor: C.ember, height: 10 + Math.abs(Math.sin(u * 7 + i * 1.3)) * 36 * prog(u, 5.0, 0.5) }} />)}
          </div>
        </div>
      </HalfCard>
      <HalfCard y={660} h={210} style={enter(8.0)}>
        <Kicker text={L.notes} size={15} color={C.ember} />
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          {L.insights.map((t, i) => <div key={t} style={{ fontSize: 22, color: C.ink, opacity: prog(u, 8.6 + i * 0.8, 0.3), translate: `${(1 - prog(u, 8.6 + i * 0.8, 0.3)) * 20}px 0` }}>• {t}</div>)}
        </div>
      </HalfCard>
      {u >= 11.8 ? <div style={{ position: "absolute", left: 80, top: 900, scale: Math.min(1.1, pop(u, 11.8, 9)) * lerp(1, 1.02, Math.sin(u * 3)), transformOrigin: "0 50%" }}><Badge label={`★ ${L.idea}`} tone="ember" size={26} /></div> : null}
    </>
  );
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.0, 960, 540], [D * 0.5, 1.035, 700, 560], [D, 1.035, 1220, 560]]}>
        <Split clock={clock} left={left} right={right} />
      </Plane>
    </LightBg>
  );
};
