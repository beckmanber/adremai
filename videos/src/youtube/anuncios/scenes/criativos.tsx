// Cena 3 (12 s): seis criativos nascem na marca da Sondo, um a um, com o formato de cada; o texto do anúncio se
// digita no cartão escuro embaixo.
import { Badge, type Cue, LightBg, outro, Plane, pop, Title, Typing, typingCues, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";
import { Creative } from "./pedidos";

const OUT = secondsOf("criativos") - 0.65;
const C0 = 0.7;
const STEP = 0.75;
const TYPE = 5.4;

export const cues: Cue[] = [
  ...UI.criativos.headlines.map((_, i) => ({ t: C0 + i * STEP, sfx: "pop.wav", volume: 0.35 })),
  ...typingCues(UI.criativos.copyText, TYPE, 30, 3, 0.15),
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

export const Criativos = () => {
  const u = useT();
  const e = outro(u, OUT);
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.04, 1040, 520], [12, 1.0, 960, 540]]}>
        <Title copy={COPY.criativos[0]} u={u} at={0.3} out={OUT} x={130} y={400} />
        <div style={{ opacity: 1 - e }}>
          {UI.criativos.headlines.map((_, i) => {
            const k = Math.min(1, pop(u, C0 + i * STEP, 12));
            return (
              <div key={i} style={{ position: "absolute", left: 880 + (i % 3) * 312, top: 110 + Math.floor(i / 3) * 330, rotate: `${((i * 7) % 5) - 2}deg`, scale: 0.85 + 0.15 * k, opacity: k }}>
                <Creative i={i} size={290} />
                <div style={{ marginTop: 10 }}><Badge label={UI.criativos.formats[i]} tone="muted" size={15} /></div>
              </div>
            );
          })}
          <div style={{ position: "absolute", left: 880, top: 800, width: 920, padding: "24px 28px", borderRadius: 18, backgroundColor: C.ink, opacity: Math.min(1, pop(u, TYPE - 0.3, 14)) }}>
            <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.copper }}>{UI.criativos.copyTitle}</div>
            <div style={{ fontFamily: SANS, fontSize: 28, color: C.onDark, marginTop: 10, minHeight: 72 }}><Typing text={UI.criativos.copyText} u={u} at={TYPE} cps={30} caretColor={C.copper} /></div>
          </div>
        </div>
      </Plane>
    </LightBg>
  );
};
