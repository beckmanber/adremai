// Cena 3 (13 s): topo do funil — o post no X se digita e é publicado, a campanha de Meta Ads ativa e sobe; de cada
// cartão saem pontos voando para a boca do funil (à direita, com o topo destacado); o contador de visitantes sobe.
import { Badge, countUp, type Cue, DrawPath, Kicker, LightBg, outro, Panel, Plane, pop, prog, Title, Typing, typingCues, useT } from "../../kit";
import { C, SANS, SONDO } from "../../theme";
import { COPY, UI } from "../copy";
import { Drops, Funnel, MINI, Stream } from "../funnel";
import { secondsOf } from "../timeline";

const OUT = secondsOf("topo") - 0.65;
const TYPE_AT = 1.0;
const CPS = 32;
const POSTED = TYPE_AT + UI.topo.post.length / CPS + 0.2;
const ADS = POSTED + 1.4;
const MOUTH: [number, number] = [MINI.cx, MINI.top + 10];

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.4 },
  ...typingCues(UI.topo.post, TYPE_AT, CPS, 3, 0.16),
  { t: POSTED, sfx: "stamp.wav", volume: 0.5 },
  { t: ADS, sfx: "pop.wav", volume: 0.45 },
  { t: ADS + 0.3, sfx: "scribble.wav", volume: 0.3 },
  { t: ADS + 2.2, sfx: "ding.wav", volume: 0.5 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

export const Topo = () => {
  const u = useT();
  const e = outro(u, OUT);
  const chart = "M0 120 L50 110 L100 114 L150 86 L200 90 L250 60 L300 48 L350 30 L400 12";
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.05, 1050, 520], [3, 1.0, 960, 540], [14, 1.04, 1000, 540]]}>
        <Title copy={COPY.topo[0]} u={u} at={0.3} out={OUT} x={130} y={330} />
        <div style={{ position: "absolute", left: 132, top: 560, opacity: prog(u, POSTED, 0.4) * (1 - e) }}>
          <div style={{ fontFamily: SANS, fontSize: 110, fontWeight: 700, letterSpacing: "-0.06em", color: C.ember, lineHeight: 1 }}>{countUp(u, POSTED, OUT - POSTED - 0.4, 1240).toLocaleString("pt-BR")}</div>
          <div style={{ fontFamily: SANS, fontSize: 24, fontWeight: 600, color: C.muted, marginTop: 6 }}>{UI.topo.visitors}</div>
        </div>
        <div style={{ opacity: 1 - e }}>
          <Funnel u={u} at={[0.3, 0.4, 0.5]} g={MINI} compact focus={0} />
          <Drops u={u} from={POSTED} rate={4} g={MINI} size={12} spread={0.7} />
          <Panel u={u} at={0.4} x={820} y={140} w={600} h={330} title={UI.topo.x} right={u >= POSTED ? <Badge label={UI.topo.posted} tone="olive" size={15} style={{ scale: Math.min(1.1, pop(u, POSTED, 9)) }} /> : null} pad={26}>
            <div style={{ display: "flex", gap: 14 }}>
              <span style={{ width: 46, height: 46, borderRadius: 99, backgroundColor: SONDO.petrol, flexShrink: 0 }} />
              <div>
                <div style={{ fontFamily: SANS, fontSize: 19, fontWeight: 700, color: C.ink }}>{UI.topo.company} <span style={{ fontWeight: 400, color: C.muted }}>{UI.topo.now}</span></div>
                <div style={{ fontFamily: SANS, fontSize: 25, lineHeight: 1.35, color: C.ink, marginTop: 8 }}><Typing text={UI.topo.post} u={u} at={TYPE_AT} cps={CPS} caret={u < POSTED} /></div>
              </div>
            </div>
          </Panel>
          <Panel u={u} at={ADS} x={820} y={500} w={600} h={340} title={UI.topo.ads} right={<Badge label={UI.topo.active} tone="olive" size={15} pulse={u >= ADS ? ((u - ADS) % 1.4) / 1.4 : 0} />} pad={26}>
            <Kicker text={UI.topo.campaign} size={13} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 8 }}>
              <div>
                <div style={{ fontFamily: SANS, fontSize: 62, fontWeight: 700, letterSpacing: "-0.05em", color: C.ink }}>{countUp(u, ADS + 0.3, 3, 412)}</div>
                <div style={{ fontFamily: SANS, fontSize: 17, color: C.muted }}>{UI.topo.clicks}</div>
              </div>
              <svg width={300} height={130} viewBox="-10 0 420 130" style={{ overflow: "visible" }}><DrawPath d={chart} progress={prog(u, ADS + 0.3, 2.0)} color={C.ember} width={7} /></svg>
            </div>
          </Panel>
          <Stream u={u} from={POSTED} until={OUT - 0.3} a={[1420, 300]} b={MOUTH} every={0.7} />
          <Stream u={u} from={ADS + 0.4} until={OUT - 0.3} a={[1420, 670]} b={MOUTH} every={0.5} />
        </div>
      </Plane>
    </LightBg>
  );
};
