// Cena 3 (14 s): as cobranças caem uma a uma (o contador sobe), passa uma onda de "Renovada", tudo se funde numa
// assinatura só e, dentro dela, entram voando os itens que vêm juntos. A câmera acompanha o tempo todo.
import { Easing } from "remotion";
import { OfficialSymbol } from "../../../editorial/marks";
import { Badge, type Cue, Kicker, LightBg, lerp, outro, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, TOOLS, UI } from "../copy";
import { ToolIcon } from "../icons";
import { secondsOf } from "../timeline";

const N = 11;
const CARD0 = 0.4;
const CARD_STEP = 0.2;
const WAVE = 2.7;
const WAVE_STEP = 0.22;
const MERGE = 5.4;
const ONE = MERGE + 1.0;
const CHIP0 = ONE + 0.7;
const CHIP_STEP = 0.42;
const ALL = CHIP0 + UI.assinaturas.chips.length * CHIP_STEP + 0.3;
const OUT = secondsOf("assinaturas") - 0.65;
const X = 980;
const Y0 = 110;
const STEP = 78;
const CW = 660;
const MID_Y = 470;

export const cues: Cue[] = [
  ...Array.from({ length: N }, (_, i) => ({ t: CARD0 + i * CARD_STEP, sfx: "tap-small.wav", volume: 0.3 })),
  ...Array.from({ length: N }, (_, i) => ({ t: WAVE + i * WAVE_STEP, sfx: `note-${(i % 7) + 1}.wav`, volume: 0.22 })),
  { t: MERGE, sfx: "whoosh.wav", volume: 0.45 },
  { t: ONE, sfx: "ding.wav", volume: 0.6 },
  ...UI.assinaturas.chips.map((_, i) => ({ t: CHIP0 + i * CHIP_STEP + 0.3, sfx: "pop.wav", volume: 0.3 })),
  { t: ALL, sfx: "stamp.wav", volume: 0.5 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

export const Assinaturas = () => {
  const u = useT();
  const [title] = COPY.assinaturas;
  const up = Math.min(N, Math.max(0, Math.floor((u - CARD0) / CARD_STEP) + 1));
  const down = Math.round(lerp(N, 1, prog(u, MERGE, 0.9, Easing.inOut(Easing.cubic))));
  const count = u < MERGE ? up : down;
  const one = Math.min(1, pop(u, ONE, 13));
  const e = outro(u, OUT);
  const glow = u >= ALL ? 0.5 + 0.5 * Math.sin((u - ALL) * 5) : 0;
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.04, 960, 470], [MERGE, 1.0, 960, 560], [ONE + 0.5, 1.03, 1000, 560], [ALL, 1.03, 1000, 550], [14, 1.06, 1000, 540]]}>
        <Kicker text={UI.assinaturas.kicker} color={C.ember} size={17} style={{ position: "absolute", left: 132, top: 350, opacity: prog(u, 0.2, 0.4) * (1 - e) }} />
        <Title copy={{ ...title, lines: [title.lines[0]] }} u={u} at={0.3} out={OUT} x={130} y={400} />
        <Title copy={{ ...title, lines: [title.lines[1]] }} u={u} at={ONE} out={OUT} x={130} y={400 + title.size * 1.04} />
        <div style={{ position: "absolute", left: 132, top: 660, fontFamily: SANS, fontSize: 130, fontWeight: 700, letterSpacing: "-0.06em", color: count === 1 ? C.olive : C.ember, opacity: prog(u, 0.5, 0.3) * (1 - e) }}>{count}</div>
        <div style={{ opacity: 1 - e }}>
          {Array.from({ length: N }, (_, i) => {
            const k = Math.min(1, pop(u, CARD0 + i * CARD_STEP, 13));
            const m = prog(u, MERGE + i * 0.04, 0.7, Easing.in(Easing.cubic));
            const w = prog(u, WAVE + i * WAVE_STEP, 0.25) * (1 - prog(u, WAVE + i * WAVE_STEP + 0.35, 0.4));
            const y = lerp(Y0 + i * STEP, MID_Y, m);
            return (
              <div key={i} style={{ position: "absolute", left: X + (i % 2) * 24 + w * 18, top: y - (1 - k) * 160, width: CW, display: "flex", alignItems: "center", gap: 18, padding: "16px 22px", borderRadius: 16, backgroundColor: w > 0 ? C.emberTint : "#fff", border: `1.5px solid ${w > 0 ? C.ember : C.line}`, boxShadow: "0 14px 30px rgba(25,27,24,0.08)", opacity: k * (1 - m), scale: lerp(1.1, 1, k) * lerp(1, 0.7, m), rotate: `${((i * 13) % 5) - 2 + w * 2}deg`, zIndex: i }}>
                <ToolIcon i={i} size={50} />
                <span style={{ fontFamily: SANS, fontSize: 24, fontWeight: 620, color: C.ink, flex: 1 }}>{TOOLS[i][0]}</span>
                <Badge label={UI.assinaturas.renewed} tone={w > 0 ? "ember" : "muted"} size={15} style={{ scale: 1 + w * 0.15 }} />
              </div>
            );
          })}
          {u >= ONE - 0.1 ? (
            <div style={{ position: "absolute", left: X - 20, top: MID_Y - 190, width: CW + 60, padding: "36px 40px", borderRadius: 24, backgroundColor: "#fff", border: `2px solid ${C.ember}`, boxShadow: `0 40px 90px rgba(189,98,70,${0.16 + glow * 0.12})`, opacity: one, scale: lerp(0.8, 1, one), translate: `0 ${u >= ALL ? Math.sin((u - ALL) * 2.4) * 10 : 0}px`, rotate: `${u >= ALL ? Math.sin((u - ALL) * 1.7) * 0.8 : 0}deg` }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <OfficialSymbol width={110} />
                {u >= ALL ? <Badge label={UI.assinaturas.allIn} tone="olive" size={18} style={{ scale: Math.min(1.1, pop(u, ALL, 9)) }} /> : null}
              </div>
              <div style={{ fontFamily: SANS, fontSize: 60, fontWeight: 700, letterSpacing: "-0.05em", color: C.ink, marginTop: 10 }}>{UI.assinaturas.one}</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 20, minHeight: 112 }}>
                {UI.assinaturas.chips.map((c, i) => {
                  const at = CHIP0 + i * CHIP_STEP;
                  const f = prog(u, at, 0.45, Easing.out(Easing.cubic));
                  const wave = u >= ALL ? Math.max(0, Math.sin((u - ALL) * 6 - i * 0.7)) : 0;
                  if (f <= 0) return null;
                  const sx = ((i * 211) % 700) - 350;
                  const sy = 380 + ((i * 97) % 160);
                  return (
                    <span key={c} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "9px 16px", borderRadius: 99, border: `1.5px solid ${C.line}`, fontFamily: SANS, fontSize: 19, fontWeight: 620, color: C.ink, translate: `${(1 - f) * sx}px ${(1 - f) * sy}px`, scale: lerp(0.5, 1, f) * (1 + wave * 0.08), opacity: Math.min(1, f * 2), backgroundColor: wave > 0.6 ? C.oliveTint : C.paper }}>
                      <ToolIcon i={UI.assinaturas.chipTool[i]} size={22} style={{ borderRadius: 6, boxShadow: "none" }} />
                      {c}
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </Plane>
    </LightBg>
  );
};
