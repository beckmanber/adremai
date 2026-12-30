// Cena 5 (10 s): na coluna "Novas tarefas", o cursor escolhe uma; ela anda para "Em andamento", é feita pelo
// Adremai e chega em "Feitas" com a entrega anexada. Uma nova proposta ocupa o lugar (a fila nunca fica vazia).
import { COPY, UI } from "../copy";
import { Badge, type Cue, Cursor, Kicker, LightBg, lerp, outro, Panel, pop, prog, Title, track, useT } from "../kit";
import { secondsOf } from "../timeline";
import { C, SANS } from "../theme";

const P = { x: 880, y: 230, w: 930, h: 620 };
const PAD = 24;
const GAP = 16;
const COL_W = (P.w - PAD * 2 - GAP * 2) / 3;
const HEAD = 64;
const CARD_H = 150;
const colX = (i: number) => P.x + PAD + i * (COL_W + GAP);
const slotY = (j: number) => P.y + HEAD + 58 + j * (CARD_H + 14);

const PICK = 2.6;
const TO_DOING = 3.0;
const TO_DONE = 5.9;
const NEW_CARD = 6.8;
const OUT = secondsOf("tarefas") - 0.65;

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.45 },
  { t: PICK, sfx: "click.wav", volume: 0.7 },
  { t: TO_DOING, sfx: "fwip.wav", volume: 0.35 },
  { t: TO_DONE, sfx: "fwip.wav", volume: 0.35 },
  { t: TO_DONE + 0.55, sfx: "ding.wav", volume: 0.6 },
  { t: NEW_CARD, sfx: "pop.wav", volume: 0.4 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

const Card = ({ title, x, y, u, appear, picked, progress, done, fresh }: { title: string; x: number; y: number; u: number; appear: number; picked?: boolean; progress?: number; done?: boolean; fresh?: boolean }) => {
  const k = Math.min(1, pop(u, appear, 15));
  return (
    <div style={{ position: "absolute", left: x, top: y, width: COL_W, height: CARD_H, opacity: k, scale: lerp(0.9, 1, k), borderRadius: 14, backgroundColor: "#fff", border: `1.5px solid ${done ? "#c9d3bd" : picked ? C.ember : C.line}`, boxShadow: picked && !done ? "0 22px 40px rgba(25,27,24,0.14)" : "0 6px 16px rgba(25,27,24,0.05)", padding: "18px 18px", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
      <div style={{ fontFamily: SANS, fontSize: 20, fontWeight: 620, lineHeight: 1.22, color: C.ink, letterSpacing: "-0.02em" }}>{title}</div>
      {done ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Badge label={`✓ ${UI.tarefas.done}`} tone="olive" size={15} style={{ alignSelf: "flex-start" }} />
          <span style={{ fontFamily: SANS, fontSize: 14, color: C.muted }}>↳ {UI.tarefas.attachment}</span>
        </div>
      ) : progress !== undefined ? (
        <div style={{ height: 8, borderRadius: 9, backgroundColor: C.sunken, overflow: "hidden" }}>
          <div style={{ width: `${progress * 100}%`, height: "100%", backgroundColor: C.ember, borderRadius: 9 }} />
        </div>
      ) : (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          {fresh ? <Badge label={UI.tarefas.fresh} tone="ember" size={14} /> : <span />}
          <span style={{ fontFamily: SANS, fontSize: 15, fontWeight: 650, padding: "7px 14px", borderRadius: 9, backgroundColor: picked ? C.ember : C.paper, color: picked ? "#fff" : C.ink, border: `1.5px solid ${picked ? C.ember : C.line}` }}>{UI.tarefas.choose}</span>
        </div>
      )}
    </div>
  );
};

export const Tarefas = () => {
  const u = useT();
  const e = outro(u, OUT);
  const [a, b, c] = UI.tarefas.tasks;
  const moveX = track(u, [[TO_DOING, colX(0)], [TO_DOING + 0.6, colX(1)], [TO_DONE, colX(1)], [TO_DONE + 0.6, colX(2)]]);
  const moveY = track(u, [[TO_DOING, slotY(1)], [TO_DOING + 0.6, slotY(0)]]);
  const lift = u >= TO_DOING && u < TO_DOING + 0.6 ? Math.sin(prog(u, TO_DOING, 0.6) * Math.PI) * -24 : u >= TO_DONE && u < TO_DONE + 0.6 ? Math.sin(prog(u, TO_DONE, 0.6) * Math.PI) * -24 : 0;
  const cSlide = track(u, [[TO_DOING + 0.3, slotY(2)], [TO_DOING + 0.8, slotY(1)]]);
  const work = prog(u, TO_DOING + 0.7, TO_DONE - TO_DOING - 0.9);
  return (
    <LightBg>
      <Title copy={COPY.tarefas[0]} u={u} at={0.3} out={OUT} x={130} y={420} />
      <div style={{ opacity: 1 - e }}>
        <Panel u={u} at={0.35} x={P.x} y={P.y} w={P.w} h={P.h} title={UI.tarefas.panel} pad={PAD} />
        {UI.tarefas.columns.map((col, i) => (
          <div key={col} style={{ position: "absolute", left: colX(i), top: P.y + HEAD + 16, width: COL_W, display: "flex", justifyContent: "space-between", opacity: prog(u, 0.6 + i * 0.1, 0.4) }}>
            <Kicker text={col} size={14} />
            <Kicker text={String(i === 0 ? 3 : i === 1 ? (u >= TO_DOING && u < TO_DONE ? 1 : 0) : u >= TO_DONE ? 1 : 0)} size={14} color={C.lineStrong} />
          </div>
        ))}
        {[0, 1, 2].map((i) => <div key={i} style={{ position: "absolute", left: colX(i), top: P.y + HEAD + 50, width: COL_W, height: P.h - HEAD - 74, borderRadius: 14, backgroundColor: C.paper, opacity: 0.8 * prog(u, 0.6, 0.4), zIndex: 0 }} />)}
        <Card title={a} x={colX(0)} y={slotY(0)} u={u} appear={0.9} />
        <Card title={c} x={colX(0)} y={cSlide} u={u} appear={1.1} />
        {u >= NEW_CARD ? <Card title={UI.tarefas.next} x={colX(0)} y={slotY(2)} u={u} appear={NEW_CARD} fresh /> : null}
        <div style={{ position: "absolute", left: 0, top: lift }}>
          <Card title={b} x={moveX} y={moveY} u={u} appear={1.0} picked={u >= PICK} progress={u >= TO_DOING + 0.6 && u < TO_DONE + 0.3 ? work : undefined} done={u >= TO_DONE + 0.5} />
        </div>
      </div>
      <Cursor u={u} path={[[1.6, 1700, 1000], [PICK - 0.05, colX(0) + COL_W - 50, slotY(1) + CARD_H - 34], [TO_DOING + 0.6, colX(1) + COL_W - 40, slotY(0) + CARD_H - 20], [TO_DOING + 1.6, 1760, 1010]]} clicks={[PICK]} />
    </LightBg>
  );
};
