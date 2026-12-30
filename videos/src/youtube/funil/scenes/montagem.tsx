// Cena 2 (10 s): o Adremai monta o funil — topo, meio e fundo entram um a um com os canais; o terminal escuro
// narra a montagem; as bolinhas começam a descer.
import { type Cue, LightBg, Mono, outro, Panel, Plane, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { Drops, Funnel } from "../funnel";
import { secondsOf } from "../timeline";

const OUT = secondsOf("montagem") - 0.65;
const AT = [1.0, 2.2, 3.4];
const LOG0 = 0.8;
const LOG_STEP = 1.6;
const FLOW = 4.6;

export const cues: Cue[] = [
  ...AT.map((t) => ({ t, sfx: "pop.wav", volume: 0.45 })),
  ...UI.montagem.log.map((_, i) => ({ t: LOG0 + i * LOG_STEP, sfx: "tap-small.wav", volume: 0.3 })),
  { t: FLOW, sfx: "swell.wav", volume: 0.3 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

export const Montagem = () => {
  const u = useT();
  const e = outro(u, OUT);
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.06, 1100, 500], [3, 1.0, 960, 540], [11, 1.04, 1000, 540]]}>
        <Title copy={COPY.montagem[0]} u={u} at={0.3} out={OUT} x={130} y={300} />
        <div style={{ opacity: 1 - e }}>
          <Funnel u={u} at={AT} />
          <Drops u={u} from={FLOW} rate={4.5} />
          <Panel u={u} at={0.5} x={130} y={620} w={640} h={300} dark title={UI.montagem.terminal} pad={22}>
            {UI.montagem.log.map((l, i) => {
              const at = LOG0 + i * LOG_STEP;
              if (u < at) return null;
              const done = u >= at + LOG_STEP || (i === UI.montagem.log.length - 1 && u >= at + 0.5);
              return (
                <div key={l} style={{ display: "flex", alignItems: "center", height: 40, opacity: prog(u, at, 0.25) }}>
                  <span style={{ width: 28, color: done ? "#8fb07a" : C.copper, fontFamily: SANS, fontSize: 18 }}>{done ? "✓" : "›"}</span>
                  <Mono size={18} color={i === UI.montagem.log.length - 1 ? C.copper : C.onDark}>{l}</Mono>
                </div>
              );
            })}
          </Panel>
        </div>
      </Plane>
    </LightBg>
  );
};
