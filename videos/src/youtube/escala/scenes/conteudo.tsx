// Cena 3 (13 s): o calendário do mês enche de posts (um a cada ~0,28 s) enquanto um post se digita e é publicado;
// barra escura "Agenda de conteúdo · No piloto" no topo; contador de 1 a 30; no fim os posts fazem uma onda.
import { Badge, type Cue, LightBg, lerp, outro, Plane, pop, prog, Title, Typing, typingCues, useT } from "../../kit";
import { C, SANS, SONDO } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const OUT = secondsOf("conteudo") - 0.65;
const P = { x: 880, y: 110, w: 940, h: 640 };
const OFFSET = 0;
const CELL_W = (P.w - 40) / 7;
const CELL_H = 96;
const POST0 = 1.2;
const POST_STEP = 0.36;
const N = 30;
const DAYS = Array.from({ length: N }, (_, i) => (i * 7 + 3) % 31);
const TYPE_AT = 3.0;
const TYPE_CPS = 30;
const POSTED = TYPE_AT + UI.conteudo.sample.length / TYPE_CPS + 0.3;
const WAVE = POST0 + N * POST_STEP + 0.4;
const TYPE_COLORS = [C.ember, C.olive, "#39566f", "#8a5a06"];

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.4 },
  ...Array.from({ length: N }, (_, i) => ({ t: POST0 + i * POST_STEP, sfx: "pop.wav", volume: 0.15 + (i % 3) * 0.04 })),
  ...typingCues(UI.conteudo.sample, TYPE_AT, TYPE_CPS, 3, 0.14),
  { t: POSTED, sfx: "stamp.wav", volume: 0.45 },
  { t: WAVE, sfx: "swell.wav", volume: 0.35 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

export const Conteudo = () => {
  const u = useT();
  const e = outro(u, OUT);
  const count = Math.min(N, Math.max(0, Math.floor((u - POST0) / POST_STEP) + 1));
  const panelK = Math.min(1, pop(u, 0.4, 16));
  const cardK = Math.min(1, pop(u, TYPE_AT - 0.4, 14));
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.05, 1000, 500], [WAVE, 1.0, 960, 540], [16, 1.04, 1000, 555]]}>
        <Title copy={COPY.conteudo[0]} u={u} at={0.3} out={OUT} x={130} y={330} />
        <div style={{ position: "absolute", left: 132, top: 560, opacity: prog(u, POST0, 0.3) * (1 - e) }}>
          <span style={{ fontFamily: SANS, fontSize: 120, fontWeight: 700, letterSpacing: "-0.06em", color: C.ember }}>{count}</span>
          <span style={{ fontFamily: SANS, fontSize: 26, fontWeight: 600, color: C.muted, marginLeft: 14 }}>{UI.conteudo.counter}</span>
        </div>
        <div style={{ position: "absolute", left: P.x, top: P.y, width: P.w, height: P.h, borderRadius: 20, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 40px 90px rgba(25,27,24,0.1)", overflow: "hidden", opacity: panelK * (1 - e), scale: lerp(0.94, 1, panelK) }}>
          <div style={{ height: 64, backgroundColor: C.ink, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 24px" }}>
            <span style={{ fontFamily: SANS, fontSize: 20, fontWeight: 650, color: C.onDark }}>{UI.conteudo.toolbar} · {UI.conteudo.month}</span>
            <Badge label={UI.conteudo.auto} tone="dark" size={15} pulse={((u % 1.4) / 1.4)} />
          </div>
          <div style={{ display: "flex", padding: "12px 20px 0" }}>
            {UI.conteudo.weekdays.map((d) => <div key={d} style={{ width: CELL_W, fontFamily: SANS, fontSize: 14, fontWeight: 650, color: C.muted, letterSpacing: "0.06em", textTransform: "uppercase" }}>{d}</div>)}
          </div>
          <div style={{ position: "relative", margin: "8px 20px" }}>
            {Array.from({ length: 35 }, (_, c) => {
              const day = c - OFFSET + 1;
              const i = DAYS.indexOf(day - 1);
              const at = i >= 0 ? POST0 + i * POST_STEP : 0;
              const has = i >= 0 && u >= at;
              const k = has ? Math.min(1.15, pop(u, at, 9)) : 0;
              const wave = u >= WAVE ? Math.max(0, Math.sin((u - WAVE) * 5 - c * 0.25)) : 0;
              return (
                <div key={c} style={{ position: "absolute", left: (c % 7) * CELL_W, top: Math.floor(c / 7) * CELL_H, width: CELL_W - 8, height: CELL_H - 8, borderRadius: 10, border: `1.5px solid ${has ? C.line : C.sunken}`, backgroundColor: has ? "#fff" : C.paper, padding: 8 }}>
                  <span style={{ fontFamily: SANS, fontSize: 13, color: C.muted }}>{day <= 31 ? day : ""}</span>
                  {has ? <div style={{ marginTop: 6, padding: "6px 8px", borderRadius: 7, backgroundColor: TYPE_COLORS[i % 4], color: "#fff", fontFamily: SANS, fontSize: 13, fontWeight: 650, scale: k * (1 + wave * 0.08), translate: `0 ${-wave * 4}px` }}>{UI.conteudo.types[i % 4]}</div> : null}
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ position: "absolute", left: 1180, top: 690, width: 620, padding: "24px 26px", borderRadius: 18, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 30px 70px rgba(25,27,24,0.16)", opacity: cardK * (1 - e), scale: lerp(0.9, 1, cardK), rotate: `${Math.sin(u * 1.3) * 0.6}deg`, zIndex: 5 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ width: 40, height: 40, borderRadius: 99, backgroundColor: SONDO.petrol }} />
            <span style={{ fontFamily: SANS, fontSize: 19, fontWeight: 700, color: C.ink }}>{UI.conteudo.company}</span>
            {u >= POSTED ? <span style={{ marginLeft: "auto", scale: Math.min(1.1, pop(u, POSTED, 9)) }}><Badge label={UI.conteudo.posted} tone="olive" size={15} /></span> : null}
          </div>
          <div style={{ fontFamily: SANS, fontSize: 24, lineHeight: 1.35, color: C.ink, marginTop: 12, minHeight: 66 }}>
            <Typing text={UI.conteudo.sample} u={u} at={TYPE_AT} cps={TYPE_CPS} caret={u < POSTED} />
          </div>
        </div>
      </Plane>
    </LightBg>
  );
};
