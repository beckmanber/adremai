// Cena 5 (13 s): fundo do funil — a sequência de e-mails sai (dia 1, 3, 7), respostas chegam em balões e as
// reuniões entram na agenda com estrela; o fundo do funil solta estrelas; contador de reuniões sobe.
import { Badge, type Cue, Kicker, LightBg, lerp, outro, Panel, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { Drops, Funnel, MINI } from "../funnel";
import { secondsOf } from "../timeline";

const OUT = secondsOf("fundo") - 0.65;
const STEP0 = 0.9;
const STEP = 1.5;
const REPLY0 = 5.2;
const REPLY_STEP = 2.0;
const MEET = [5.8, 7.2, 8.6, 10.0, 11.2, 12.2];
const SLOTS: [number, number][] = [[1, 0], [3, 1], [0, 2], [2, 0], [4, 1], [1, 2]];

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.4 },
  ...UI.fundo.steps.map((_, i) => ({ t: STEP0 + i * STEP, sfx: "send.wav", volume: 0.45 })),
  ...UI.fundo.replies.map((_, i) => ({ t: REPLY0 + i * REPLY_STEP, sfx: "receive.wav", volume: 0.5 })),
  ...MEET.map((t) => ({ t, sfx: "ding.wav", volume: 0.4 })),
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

export const Fundo = () => {
  const u = useT();
  const e = outro(u, OUT);
  const meetings = MEET.filter((t) => u >= t).length;
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.05, 1050, 520], [3, 1.0, 960, 540], [15, 1.04, 1000, 540]]}>
        <Title copy={COPY.fundo[0]} u={u} at={0.3} out={OUT} x={130} y={330} />
        <div style={{ position: "absolute", left: 132, top: 560, opacity: prog(u, 1, 0.4) * (1 - e) }}>
          <div style={{ fontFamily: SANS, fontSize: 110, fontWeight: 700, letterSpacing: "-0.06em", color: C.olive, lineHeight: 1, scale: 1 + 0.1 * (MEET.some((t) => u >= t && u < t + 0.2) ? 1 : 0) }}>{meetings}</div>
          <div style={{ fontFamily: SANS, fontSize: 24, fontWeight: 600, color: C.muted, marginTop: 6 }}>{UI.fundo.meetings}</div>
        </div>
        <div style={{ opacity: 1 - e }}>
          <Funnel u={u} at={[0.3, 0.4, 0.5]} g={MINI} compact focus={2} />
          <Drops u={u} from={0} rate={4} g={MINI} size={12} spread={0.7} />
          <Panel u={u} at={0.4} x={820} y={110} w={600} h={300} title={UI.fundo.sequence} pad={22}>
            {UI.fundo.steps.map(([day, subject], i) => {
              const at = STEP0 + i * STEP;
              const on = u >= at;
              return (
                <div key={day} style={{ display: "flex", alignItems: "center", gap: 14, height: 58, padding: "0 14px", marginBottom: 8, borderRadius: 12, border: `1.5px solid ${on ? "#c9d3bd" : C.line}`, backgroundColor: on ? C.oliveTint : "#fff", opacity: prog(u, 0.6 + i * 0.1, 0.3) }}>
                  <span style={{ fontFamily: SANS, fontSize: 15, fontWeight: 700, color: C.muted, width: 52 }}>{day}</span>
                  <span style={{ fontFamily: SANS, fontSize: 20, fontWeight: 620, color: C.ink, flex: 1 }}>{subject}</span>
                  {on ? <Badge label={`✓ ${UI.fundo.sent}`} tone="olive" size={13} style={{ scale: Math.min(1.1, pop(u, at, 9)) }} /> : null}
                </div>
              );
            })}
          </Panel>
          {UI.fundo.replies.map((r, i) => {
            const at = REPLY0 + i * REPLY_STEP;
            if (u < at) return null;
            const k = Math.min(1, pop(u, at, 13));
            return <div key={r} style={{ position: "absolute", left: 820 + (i % 2) * 60, top: 430 + i * 62, maxWidth: 540, padding: "12px 18px", borderRadius: "16px 16px 16px 4px", backgroundColor: C.ink, color: C.onDark, fontFamily: SANS, fontSize: 19, fontWeight: 550, opacity: k, scale: lerp(0.7, 1, k), transformOrigin: "0 100%", boxShadow: "0 14px 30px rgba(25,27,24,0.2)" }}>{r}</div>;
          })}
          <Panel u={u} at={0.8} x={820} y={640} w={600} h={320} title={UI.fundo.agenda} pad={20}>
            <div style={{ display: "flex", gap: 8, height: "100%" }}>
              {UI.fundo.days.map((d, col) => (
                <div key={d} style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
                  <Kicker text={d} size={12} />
                  {[0, 1, 2].map((row) => {
                    const idx = SLOTS.findIndex(([c, r]) => c === col && r === row);
                    const at = idx >= 0 ? MEET[idx] : 99;
                    const on = u >= at;
                    const k = on ? Math.min(1.15, pop(u, at, 9)) : 0;
                    return <div key={row} style={{ height: 52, borderRadius: 8, backgroundColor: on ? C.emberTint : C.paper, border: `1.5px solid ${on ? C.ember : C.sunken}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 13, fontWeight: 700, color: C.emberStrong }}>{on ? <span style={{ scale: k }}>★ {UI.fundo.meeting}</span> : null}</div>;
                  })}
                </div>
              ))}
            </div>
          </Panel>
          {MEET.map((t, i) => {
            if (u < t || u > t + 1.2) return null;
            const f = prog(u, t, 1.2);
            return <span key={i} style={{ position: "absolute", left: MINI.cx - 14 + Math.sin(i * 2.1) * 40 * f, top: MINI.top + MINI.h + MINI.spout + f * 80, fontSize: 28, color: C.olive, opacity: 1 - f, scale: 1 + f * 0.5 }}>★</span>;
          })}
        </div>
      </Plane>
    </LightBg>
  );
};
