// Cena 6 (escura, 12,5 s): o terminal não para (lê concorrentes, respostas, fontes); chega "Próximo passo
// recomendado" com evidências e fontes; o cursor escolhe e o cartão voa para as próximas tarefas. Termina abrindo
// o claro pelo ponto ember.
import { Easing } from "remotion";
import { Badge, type Cue, Cursor, DarkBg, DotWipe, Kicker, lerp, Mono, Panel, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const LOG0 = 0.6;
const STEP = 0.55;
const REC = 3.6;
const EV0 = 4.3;
const EV_STEP = 0.5;
const CHOOSE = 7.6;
const FLY = 8.0;
const LAND = FLY + 0.8;
const WIPE = secondsOf("estrategista") - 0.95;
const REC_BOX = { x: 860, y: 420, w: 940, h: 500 };
const BTN = { x: 1610, y: 880 };
const LIST = { x: 1240, y: 430, w: 560 };

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.4 },
  ...UI.estrategista.log.map((_, i) => ({ t: LOG0 + i * STEP, sfx: "tap-small.wav", volume: 0.25 })),
  { t: REC, sfx: "swell.wav", volume: 0.35 },
  ...UI.estrategista.evidence.map((_, i) => ({ t: EV0 + i * EV_STEP, sfx: `note-${3 + i * 2}.wav`, volume: 0.35 })),
  { t: CHOOSE, sfx: "click.wav", volume: 0.7 },
  { t: FLY, sfx: "whoosh.wav", volume: 0.4 },
  { t: LAND, sfx: "ding.wav", volume: 0.55 },
  { t: WIPE + 0.05, sfx: "swell.wav", volume: 0.3 },
];

const Terminal = ({ u }: { u: number }) => {
  const s = UI.estrategista;
  const shown = s.log.map((line, i) => ({ line, i, at: LOG0 + i * STEP })).filter((l) => u >= l.at);
  const scroll = Math.max(0, shown.length - 4) * 44;
  return (
    <Panel u={u} at={0.3} x={860} y={90} w={940} h={290} dark title={s.terminal} pad={26}>
      <div style={{ position: "absolute", inset: "20px 26px", overflow: "hidden" }}>
        <div style={{ translate: `0 ${-scroll}px` }}>
          {shown.map(({ line, i, at }) => {
            const done = u >= at + STEP * 1.6;
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", height: 44, opacity: prog(u, at, 0.25) }}>
                <span style={{ width: 30, color: done ? "#8fb07a" : C.copper, fontFamily: SANS, fontSize: 20 }}>{done ? "✓" : "›"}</span>
                <Mono size={21} color={C.onDark}>{line}</Mono>
              </div>
            );
          })}
        </div>
      </div>
    </Panel>
  );
};

const Recommendation = ({ u }: { u: number }) => {
  const s = UI.estrategista;
  const f = prog(u, FLY, 0.8, Easing.inOut(Easing.cubic));
  if (f >= 1) return null;
  const chosen = u >= CHOOSE;
  const x = lerp(REC_BOX.x, LIST.x + 20, f);
  const y = lerp(REC_BOX.y, LIST.y + 70, f);
  const sc = lerp(1, 0.55, f);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: REC_BOX.w, transformOrigin: "0 0", scale: sc, opacity: 1 - f * 0.9, zIndex: 5 }}>
      <Panel u={u} at={REC} x={0} y={0} w={REC_BOX.w} h={REC_BOX.h} pad={40}>
        <Kicker text={s.recKicker} color={C.ember} size={15} />
        <div style={{ fontFamily: SANS, fontSize: 54, fontWeight: 700, letterSpacing: "-0.05em", color: C.ink, marginTop: 12 }}>{s.rec}</div>
        <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 14 }}>
          {s.evidence.map((ev, i) => {
            const k = Math.min(1, pop(u, EV0 + i * EV_STEP, 14));
            const src = Math.min(1, pop(u, EV0 + i * EV_STEP + 0.25, 12));
            return (
              <div key={ev} style={{ display: "flex", alignItems: "center", gap: 14, opacity: k, translate: `${(1 - k) * 30}px 0` }}>
                <span style={{ width: 30, height: 30, borderRadius: 99, backgroundColor: C.oliveTint, color: C.olive, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 700 }}>✓</span>
                <span style={{ fontFamily: SANS, fontSize: 25, color: C.inkSoft, flex: 1 }}>{ev}</span>
                <span style={{ fontFamily: SANS, fontSize: 15, fontWeight: 650, color: C.muted, padding: "5px 12px", borderRadius: 99, border: `1.5px solid ${C.line}`, scale: src, opacity: src }}>{s.sourceTags[i]}</span>
              </div>
            );
          })}
        </div>
        <div style={{ position: "absolute", left: 40, bottom: 34, fontFamily: SANS, fontSize: 18, color: C.muted, opacity: prog(u, EV0 + 1.5, 0.4) }}>↳ {s.sources}</div>
        <div style={{ position: "absolute", right: 40, bottom: 26, padding: "14px 28px", borderRadius: 12, backgroundColor: chosen ? C.olive : C.ember, color: "#fff", fontFamily: SANS, fontSize: 21, fontWeight: 650, scale: u >= CHOOSE && u < CHOOSE + 0.15 ? 0.95 : 1, opacity: prog(u, EV0 + 1.5, 0.4) }}>
          {chosen ? "✓ " : ""}{s.choose}
        </div>
      </Panel>
    </div>
  );
};

const TaskList = ({ u }: { u: number }) => {
  const k = Math.min(1, pop(u, FLY + 0.2, 15));
  if (u < FLY) return null;
  const s = UI.estrategista;
  const inserted = prog(u, LAND, 0.4);
  return (
    <div style={{ position: "absolute", left: LIST.x, top: LIST.y, width: LIST.w, padding: 26, borderRadius: 18, backgroundColor: C.card, boxShadow: "0 30px 80px rgba(0,0,0,0.45)", opacity: k, scale: lerp(0.9, 1, k) }}>
      <Kicker text={s.queued} size={14} />
      <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ height: inserted * 64, overflow: "hidden" }}>
          <div style={{ height: 54, borderRadius: 12, backgroundColor: C.emberTint, border: `1.5px solid ${C.ember}`, display: "flex", alignItems: "center", gap: 12, padding: "0 16px", fontFamily: SANS, fontSize: 21, fontWeight: 650, color: C.ink, opacity: inserted }}>
            <span style={{ width: 10, height: 10, borderRadius: 99, backgroundColor: C.ember }} />{s.rec}
            <span style={{ marginLeft: "auto" }}><Badge label={s.fresh} tone="ember" size={13} /></span>
          </div>
        </div>
        {UI.umLugar.tasks.map((t) => (
          <div key={t} style={{ height: 54, borderRadius: 12, border: `1.5px solid ${C.line}`, display: "flex", alignItems: "center", gap: 12, padding: "0 16px", fontFamily: SANS, fontSize: 20, fontWeight: 580, color: C.inkSoft }}>
            <span style={{ width: 10, height: 10, borderRadius: 99, backgroundColor: C.lineStrong }} />{t}
          </div>
        ))}
      </div>
    </div>
  );
};

export const Estrategista = () => {
  const u = useT();
  return (
    <DarkBg glow={0.45}>
      <Plane u={u} keys={[[0, 1.05, 1000, 520], [REC, 1.0, 1000, 540], [FLY, 1.02, 1040, 560], [12.5, 1.03, 1000, 560]]}>
        <Kicker text={UI.estrategista.kicker} color={C.copper} size={17} style={{ position: "absolute", left: 132, top: 350, opacity: prog(u, 0.2, 0.4) }} />
        <Title copy={COPY.estrategista[0]} u={u} at={0.3} dark x={130} y={400} />
        <Terminal u={u} />
        <TaskList u={u} />
        <Recommendation u={u} />
        <Cursor u={u} dark path={[[6.3, 1700, 1040], [CHOOSE - 0.05, BTN.x + 50, BTN.y + 10], [CHOOSE + 1.0, BTN.x + 140, BTN.y + 120]]} clicks={[CHOOSE]} />
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.paper} />
    </DarkBg>
  );
};
