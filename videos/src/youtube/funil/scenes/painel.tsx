// Cena 7 (12 s): funil e métricas lado a lado — Visitantes, Contatos, Respostas e Reuniões contando, com barras de
// conversão entre as etapas; chega o "Próximo passo recomendado" (cartão escuro) e o cursor escolhe. Termina no
// ponto ember levando ao fecho escuro.
import { Badge, countUp, type Cue, Cursor, DotWipe, Kicker, LightBg, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, METRICS, UI } from "../copy";
import { Drops, Funnel, type Geo } from "../funnel";
import { secondsOf } from "../timeline";

const G: Geo = { cx: 600, top: 250, h: 540, topW: 700, botW: 140, spout: 60 };
const M = { x: 1040, y: 220, w: 760 };
const ROW = 118;
const REC = 7.0;
const CHOOSE = 9.8;
const WIPE = secondsOf("painel") - 0.95;
const BTN = { x: M.x + M.w - 150, y: 800 + 50 };

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.4 },
  ...METRICS.map((_, i) => ({ t: 1.2 + i * 0.9, sfx: "pop.wav", volume: 0.35 })),
  
  { t: REC, sfx: "swell.wav", volume: 0.35 },
  { t: CHOOSE, sfx: "click.wav", volume: 0.7 },
  { t: CHOOSE + 0.2, sfx: "ding.wav", volume: 0.5 },
  { t: WIPE + 0.05, sfx: "boom.wav", volume: 0.45 },
];

export const Painel = () => {
  const u = useT();
  const recK = Math.min(1, pop(u, REC, 14));
  const chosen = u >= CHOOSE;
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.06, 960, 560], [4, 1.0, 960, 560], [14, 1.04, 980, 560]]}>
        <Funnel u={u} at={[0.4, 0.55, 0.7]} g={G} />
        <Drops u={u} from={0.6} rate={4.5} g={G} />
        {METRICS.map(([label, value], i) => {
          const at = 1.2 + i * 0.9;
          const k = prog(u, at, 0.4);
          const prev = i > 0 ? METRICS[i - 1][1] : 0;
          const conv = i > 0 ? Math.round((value / prev) * 100) : 0;
          return (
            <div key={label} style={{ position: "absolute", left: M.x, top: M.y + i * ROW, width: M.w, opacity: k, translate: `${(1 - k) * 40}px 0` }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
                <Kicker text={label} size={15} />
                {i > 0 ? <span style={{ fontFamily: SANS, fontSize: 18, fontWeight: 650, color: C.ember }}>{Math.round(conv * prog(u, at, 1.2))}% {UI.painel.conversion}</span> : null}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 18, marginTop: 6 }}>
                <span style={{ fontFamily: SANS, fontSize: 50, fontWeight: 700, letterSpacing: "-0.05em", color: i === 3 ? C.olive : C.ink, width: 190 }}>{countUp(u, at, 2.4, value).toLocaleString("pt-BR")}</span>
                <div style={{ flex: 1, height: 16, borderRadius: 99, backgroundColor: C.sunken, overflow: "hidden" }}>
                  <div style={{ width: `${Math.max(3, (value / 1240) * 100) * prog(u, at, 1.4)}%`, height: "100%", borderRadius: 99, backgroundColor: i === 3 ? C.olive : C.ember }} />
                </div>
              </div>
            </div>
          );
        })}
        <div style={{ position: "absolute", left: M.x, top: 720, width: M.w, padding: "24px 28px", borderRadius: 18, backgroundColor: C.ink, boxShadow: "0 30px 70px rgba(25,27,24,0.25)", opacity: recK, translate: `0 ${(1 - recK) * 40}px` }}>
          <Kicker text={UI.painel.recKicker} size={13} color={C.copper} />
          <div style={{ fontFamily: SANS, fontSize: 30, fontWeight: 700, letterSpacing: "-0.03em", color: C.onDark, marginTop: 8 }}>{UI.painel.rec}</div>
          <div style={{ fontFamily: SANS, fontSize: 18, color: C.onDarkMuted, marginTop: 6 }}>{UI.painel.reason}</div>
          <div style={{ position: "absolute", right: 26, top: 30 }}>
            {chosen ? <Badge label={`✓ ${UI.painel.chosen}`} tone="olive" size={17} /> : <span style={{ display: "inline-block", padding: "10px 20px", borderRadius: 10, backgroundColor: C.ember, color: "#fff", fontFamily: SANS, fontSize: 18, fontWeight: 650 }}>{UI.painel.choose}</span>}
          </div>
        </div>
        <Cursor u={u} path={[[8.6, 1760, 1040], [CHOOSE - 0.05, BTN.x + 50, 720 + 52], [CHOOSE + 1.0, BTN.x + 120, 940]]} clicks={[CHOOSE]} />
      </Plane>
      <Title copy={COPY.painel[0]} u={u} at={0.3} align="center" x={0} y={70} />
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.dark} />
    </LightBg>
  );
};
