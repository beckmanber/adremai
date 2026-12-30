// Cena 8 (8 s): "Suas empresas" — a Sondo e mais duas startups fictícias, cada uma no ar. Termina com o ponto
// ember levando ao fecho escuro.
import { COPY, UI } from "../copy";
import { Badge, countUp, type Cue, DotWipe, Kicker, LightBg, Plane, prog, Title, enter, useT } from "../kit";
import { secondsOf } from "../timeline";
import { C, SANS, SONDO } from "../theme";

const MARKS = [
  { bg: SONDO.petrol, fg: SONDO.mint },
  { bg: "#2f3a2a", fg: "#d9c37a" },
  { bg: "#3b2f4f", fg: "#f0b8c8" },
];
const METRICS: [number, number][] = [[1284, 96], [842, 41], [2310, 158]];
const CARD_W = 500;
const CARD_X = (i: number) => 960 - (CARD_W * 3 + 40 * 2) / 2 + i * (CARD_W + 40);
const WIPE = secondsOf("portfolio") - 0.95;

export const cues: Cue[] = [
  { t: 0.5, sfx: "pop.wav", volume: 0.4 },
  { t: 0.68, sfx: "pop.wav", volume: 0.38 },
  { t: 0.86, sfx: "pop.wav", volume: 0.36 },
  { t: 1.6, sfx: "note-5.wav", volume: 0.35 },
  { t: WIPE + 0.05, sfx: "boom.wav", volume: 0.45 },
];

export const Portfolio = () => {
  const u = useT();
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.06, 960, 560], [7, 1, 960, 560]]}>
        <Kicker text={UI.portfolio.heading} color={C.ember} size={18} style={{ position: "absolute", left: 0, width: 1920, textAlign: "center", top: 150, opacity: prog(u, 0.2, 0.4) }} />
        <Title copy={COPY.portfolio[0]} u={u} at={0.3} align="center" x={0} y={190} />
        {UI.portfolio.companies.map(([name, desc], i) => (
          <div key={name} style={{ position: "absolute", left: CARD_X(i), top: 400, width: CARD_W, ...enter(u, 0.5 + i * 0.18) }}>
            <div style={{ borderRadius: 20, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 30px 70px rgba(25,27,24,0.09)", padding: 34 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: MARKS[i].bg, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontWeight: 750, fontSize: 32, color: MARKS[i].fg }}>{name[0]}</span>
                <Badge label={UI.site.live} tone="olive" size={16} />
              </div>
              <div style={{ fontFamily: SANS, fontSize: 42, fontWeight: 680, letterSpacing: "-0.05em", color: C.ink, marginTop: 24 }}>{name}</div>
              <div style={{ fontFamily: SANS, fontSize: 21, color: C.inkSoft, marginTop: 6 }}>{desc}</div>
              <div style={{ height: 1.5, backgroundColor: C.line, margin: "26px 0 20px" }} />
              <div style={{ display: "flex", gap: 40 }}>
                {UI.portfolio.metrics.map((m, j) => (
                  <div key={m}>
                    <div style={{ fontFamily: SANS, fontSize: 36, fontWeight: 700, letterSpacing: "-0.04em", color: C.ink }}>{countUp(u, 1.2 + i * 0.15, 2.4, METRICS[i][j]).toLocaleString("pt-BR")}</div>
                    <div style={{ fontFamily: SANS, fontSize: 16, color: C.muted }}>{m}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.dark} />
    </LightBg>
  );
};
