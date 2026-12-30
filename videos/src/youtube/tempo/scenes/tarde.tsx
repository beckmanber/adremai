// Cena 4 (15 s): tarde, 13:00 → 18:00. Sozinho: a lista "A fazer" cresce; mexendo na página de preços; "Algo deu
// errado". Com o Adremai: pensando o produto (notas indo para "Agora"); o terminal do Adremai cuidando da operação.
import { Easing } from "remotion";
import { Badge, type Cue, Cursor, Kicker, LightBg, lerp, Mono, Plane, pop, prog, track, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { UI } from "../copy";
import { secondsOf } from "../timeline";
import { HalfCard, hhmm, Split } from "../split";

const D = secondsOf("tarde");
const T = UI.tarde;
const ADD0 = 1.0;
const ADD_STEP = 1.45;
const MOVES = [3.2, 6.2, 9.2];
const LOG = [2.0, 4.8, 7.6, 10.4, 12.8];

export const cues: Cue[] = [
  ...Array.from({ length: 9 }, (_, i) => ({ t: ADD0 + i * ADD_STEP, sfx: "tap-small.wav", volume: 0.3 })),
  { t: 12.0, sfx: "ding.wav", volume: 0.4 },
  ...MOVES.map((t) => ({ t, sfx: "fwip.wav", volume: 0.35 })),
  ...LOG.map((t) => ({ t, sfx: "note-5.wav", volume: 0.22 })),
  { t: 11.0, sfx: "fall.wav", volume: 0.4 },
];

export const Tarde = () => {
  const u = useT();
  const clock = hhmm(track(u, [[0, 13 * 60], [D, 18 * 60]]));
  const added = Math.max(0, Math.min(9, Math.floor((u - ADD0) / ADD_STEP) + 1));
  const enter = (at: number) => ({ opacity: prog(u, at, 0.4), translate: `0 ${(1 - prog(u, at, 0.4)) * 30}px` });
  const left = (
    <>
      <HalfCard y={170} h={430} style={enter(0.4)}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <Kicker text={T.todo} size={15} />
          <span style={{ fontSize: 56, fontWeight: 700, letterSpacing: "-0.05em", color: "#b3402f" }}>{12 + added}</span>
        </div>
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column-reverse", gap: 10 }}>
          {Array.from({ length: added }, (_, i) => i).slice(-5).map((i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, height: 50, padding: "0 16px", borderRadius: 10, border: `1.5px solid ${C.line}`, opacity: Math.min(1, pop(u, ADD0 + i * ADD_STEP, 14)) }}>
              <span style={{ width: 20, height: 20, borderRadius: 6, border: `2px solid ${C.lineStrong}` }} />
              <span style={{ fontSize: 21, color: C.ink, flex: 1 }}>{T.tasks[i % T.tasks.length]}</span>
              <span style={{ fontSize: 14, fontWeight: 700, color: "#b3402f" }}>{T.today}</span>
            </div>
          ))}
        </div>
      </HalfCard>
      <HalfCard y={630} h={240} style={enter(5.0)}>
        <Kicker text={T.tasks[0]} size={15} />
        <div style={{ marginTop: 16, display: "flex", gap: 12 }}>
          {[0, 1, 2].map((i) => <div key={i} style={{ flex: 1, height: 120, borderRadius: 12, border: `2px ${i === 1 && u > 6 && u < 11 ? "dashed" : "solid"} ${i === 1 && u > 6 && u < 11 ? C.ember : C.line}`, backgroundColor: C.paper, translate: `${i === 1 ? Math.sin(u * 2.5) * 14 * prog(u, 6, 0.3) * (1 - prog(u, 11, 0.3)) : 0}px 0` }} />)}
        </div>
      </HalfCard>
      {u >= 11.0 ? <div style={{ position: "absolute", left: 120, top: 900, padding: "14px 20px", borderRadius: 12, backgroundColor: "#fbecea", border: "1.5px solid #e2b3a8", fontFamily: SANS, fontSize: 22, fontWeight: 650, color: "#a1362a", opacity: Math.min(1, pop(u, 11, 12)), rotate: `${Math.sin((u - 11) * 30) * 3 * Math.exp(-(u - 11) * 4)}deg` }}>⚠ {T.error}</div> : null}
      <Cursor u={u} path={[[5.6, 700, 1000], [6.4, 480, 760], [8.0, 520, 770], [9.6, 450, 750], [11.2, 520, 790]]} clicks={[6.4, 8.0, 9.6]} />
    </>
  );
  const COLW = 380;
  const right = (
    <>
      <HalfCard y={170} h={430} style={enter(0.4)}>
        <Kicker text={T.product} size={15} color={C.ember} />
        <div style={{ position: "relative", marginTop: 14, height: 340 }}>
          {T.columns.map((c, i) => <div key={c} style={{ position: "absolute", left: i * (COLW + 10), top: 0, width: COLW, height: 340, borderRadius: 12, backgroundColor: i ? C.oliveTint : C.paper, padding: 14 }}><Kicker text={c} size={13} /></div>)}
          {T.stickies.map((s, i) => {
            const m = prog(u, MOVES[i], 0.8, Easing.inOut(Easing.cubic));
            const x = lerp(14, COLW + 10 + 14, m);
            const y = lerp(44 + i * 92, 44 + i * 92, m) - Math.sin(m * Math.PI) * 30;
            return <div key={s} style={{ position: "absolute", left: x, top: y, width: COLW - 28, height: 78, borderRadius: 10, backgroundColor: ["#fff3c4", "#fde2d4", "#dff0e2"][i], boxShadow: "0 8px 18px rgba(25,27,24,0.1)", padding: "12px 14px", fontSize: 21, fontWeight: 650, color: C.ink, rotate: `${(i - 1) * 1.5 + Math.sin(m * Math.PI) * 4}deg` }}>{s}</div>;
          })}
        </div>
      </HalfCard>
      <HalfCard y={630} h={260} dark style={enter(1.2)}>
        <div style={{ fontSize: 19, fontWeight: 650, color: C.onDark }}>{T.terminal}</div>
        <div style={{ marginTop: 12 }}>
          {[...T.log, T.extra].map((l, i) => [l, i] as const).filter(([, i]) => u >= LOG[i]).slice(-4).map(([l, i]) => <div key={l} style={{ display: "flex", alignItems: "center", height: 40, opacity: prog(u, LOG[i], 0.3) }}><span style={{ width: 28, color: "#8fb07a", fontSize: 18 }}>✓</span><Mono size={19} color={C.onDark}>{l}</Mono></div>)}
        </div>
      </HalfCard>
      {u >= 12.0 ? <div style={{ position: "absolute", left: 520, top: 190, scale: Math.min(1.1, pop(u, 12.0, 9)), rotate: "4deg" }}><Badge label={T.ready} tone="olive" size={22} /></div> : null}
    </>
  );
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.0, 960, 540], [D * 0.5, 1.035, 1220, 560], [D, 1.035, 700, 560]]}>
        <Split clock={clock} left={left} right={right} />
      </Plane>
    </LightBg>
  );
};
