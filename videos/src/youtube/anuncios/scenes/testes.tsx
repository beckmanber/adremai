// Cena 4 (13 s): três versões disputam; as barras sobem; A e C são pausadas sozinhas, B ganha mais verba; depois B
// ganha variações (repete o que funciona).
import { Badge, type Cue, LightBg, lerp, outro, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";
import { Creative } from "./pedidos";

const OUT = secondsOf("testes") - 0.65;
const RACE = 1.2;
const PAUSE = 5.2;
const SCALE = 6.4;
const COPIES = 8.6;
const FINAL = [0.32, 0.86, 0.24];

export const cues: Cue[] = [
  { t: 0.5, sfx: "pop-low.wav", volume: 0.4 },
  { t: RACE, sfx: "scribble.wav", volume: 0.3 },
  { t: PAUSE, sfx: "tap-small.wav", volume: 0.4 },
  { t: PAUSE + 0.3, sfx: "tap-small.wav", volume: 0.4 },
  { t: SCALE, sfx: "ding.wav", volume: 0.5 },
  { t: COPIES, sfx: "pop.wav", volume: 0.4 },
  { t: COPIES + 0.4, sfx: "pop.wav", volume: 0.4 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

export const Testes = () => {
  const u = useT();
  const e = outro(u, OUT);
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.04, 1040, 540], [13, 1.0, 960, 540]]}>
        <Title copy={COPY.testes[0]} u={u} at={0.3} out={OUT} x={130} y={330} />
        <div style={{ opacity: 1 - e }}>
          {UI.testes.variants.map((v, i) => {
            const k = Math.min(1, pop(u, 0.5 + i * 0.2, 13));
            const paused = i !== 1 && u >= PAUSE + (i === 2 ? 0.3 : 0);
            const grow = prog(u, RACE, 3.6) * (i === 1 ? lerp(1, 1.12, prog(u, SCALE, 1.5)) : 1);
            const bar = Math.min(1, FINAL[i] * grow);
            const x = 880 + i * 310;
            return (
              <div key={v} style={{ position: "absolute", left: x, top: 120, width: 290, opacity: k * (paused ? 0.5 : 1), filter: paused ? "grayscale(1)" : "none" }}>
                <div style={{ fontFamily: SANS, fontSize: 22, fontWeight: 700, color: C.ink, marginBottom: 10 }}>{v}</div>
                <Creative i={i} size={290} />
                <div style={{ marginTop: 16, height: 300, borderRadius: 14, backgroundColor: C.sunken, position: "relative", overflow: "hidden" }}>
                  <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: `${bar * 100}%`, backgroundColor: i === 1 ? C.olive : C.ember, borderRadius: 14 }} />
                </div>
                <div style={{ marginTop: 12, minHeight: 40 }}>
                  {paused ? <Badge label={UI.testes.paused} tone="muted" size={14} /> : null}
                  {i === 1 && u >= SCALE ? <Badge label={`↑ ${UI.testes.winner}`} tone="olive" size={17} style={{ scale: Math.min(1.1, pop(u, SCALE, 9)) }} /> : null}
                </div>
              </div>
            );
          })}
          <div style={{ position: "absolute", left: 880, top: 66, fontFamily: SANS, fontSize: 15, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.muted, opacity: prog(u, RACE, 0.4) }}>{UI.testes.metric}</div>
          {[0, 1].map((j) => {
            const k = Math.min(1, pop(u, COPIES + j * 0.4, 12));
            return u >= COPIES + j * 0.4 ? <div key={j} style={{ position: "absolute", left: 1190 + (j ? 170 : -170), top: 880, opacity: k, scale: 0.6 + 0.4 * k, rotate: `${j ? 6 : -6}deg` }}><Creative i={1} size={150} /></div> : null;
          })}
        </div>
      </Plane>
    </LightBg>
  );
};
