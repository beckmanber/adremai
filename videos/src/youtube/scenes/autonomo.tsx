// Cena 2 (14 s): o terminal "Atividade do cofundador" corre a pesquisa, os nomes e a escolha; embaixo, a marca
// da Sondo se monta (paleta, símbolo e tipografia).
import { COPY, UI } from "../copy";
import { type Cue, DrawPath, Kicker, LightBg, Mono, outro, Panel, Plane, pop, prog, Title, useT } from "../kit";
import { secondsOf } from "../timeline";
import { C, SANS, SONDO, TRACK } from "../theme";

const LINE0 = 0.9;
const STEP = 0.78;
const BRAND = 5.4;
const OUT = secondsOf("autonomo") - 0.8;
const SW = [SONDO.petrol, SONDO.mint, SONDO.sand, SONDO.ink];

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.45 },
  ...UI.autonomo.log.map((_, i) => ({ t: LINE0 + i * STEP, sfx: "tap-small.wav", volume: 0.35 })),
  { t: LINE0 + 4 * STEP + 0.05, sfx: "note-5.wav", volume: 0.4 },
  { t: BRAND, sfx: "pop.wav", volume: 0.45 },
  { t: BRAND + 0.25, sfx: "pop.wav", volume: 0.4 },
  { t: BRAND + 0.5, sfx: "pop.wav", volume: 0.4 },
  { t: BRAND + 1.2, sfx: "scribble.wav", volume: 0.35 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

const Spinner = ({ u }: { u: number }) => (
  <span style={{ display: "inline-flex", gap: 5, marginLeft: 10 }}>
    {[0, 1, 2].map((i) => (
      <span key={i} style={{ width: 7, height: 7, borderRadius: 9, backgroundColor: C.copper, opacity: 0.3 + 0.7 * Math.max(0, Math.sin((u * 6 - i) * 1.2)) }} />
    ))}
  </span>
);

const Terminal = ({ u }: { u: number }) => (
  <Panel u={u} at={0.4} out={OUT} x={860} y={110} w={940} h={360} dark title={UI.autonomo.terminal} right={<span style={{ display: "flex", gap: 8 }}>{[0, 1, 2].map((i) => <span key={i} style={{ width: 12, height: 12, borderRadius: 9, backgroundColor: i === 0 ? C.ember : C.darkLine }} />)}</span>} pad={26}>
    {UI.autonomo.log.map((line, i) => {
      const at = LINE0 + i * STEP;
      if (u < at) return null;
      const done = u >= at + STEP || (i === UI.autonomo.log.length - 1 && u >= at + 1.6);
      const k = prog(u, at, 0.35);
      const highlight = line.startsWith("Nome escolhido");
      const visible = UI.autonomo.log.filter((_, j) => u >= LINE0 + j * STEP).length;
      const shift = Math.max(0, visible - 6) * 38;
      return (
        <div key={line} style={{ display: "flex", alignItems: "center", height: 38, opacity: k, translate: `${(1 - k) * 18}px ${-shift}px` }}>
          <Mono size={17} color={C.onDarkMuted} style={{ width: 92 }}>{`09:41:${String(2 + i * 4).padStart(2, "0")}`}</Mono>
          <span style={{ width: 28, color: done ? "#8fb07a" : C.copper, fontFamily: SANS, fontSize: 18 }}>{done ? "✓" : "›"}</span>
          <Mono size={19} color={highlight ? C.copper : C.onDark} style={{ fontWeight: highlight ? 700 : 400 }}>{line}</Mono>
          {!done ? <Spinner u={u} /> : null}
        </div>
      );
    })}
  </Panel>
);

const Swatches = ({ u }: { u: number }) => (
  <Panel u={u} at={BRAND} out={OUT} x={860} y={500} w={300} h={430} title={UI.autonomo.palette} pad={20}>
    <div style={{ display: "flex", flexDirection: "column", gap: 10, height: "100%" }}>
      {SW.map((c, i) => {
        const k = prog(u, BRAND + 0.35 + i * 0.12, 0.5);
        return (
          <div key={c} style={{ flex: 1, borderRadius: 10, backgroundColor: c, border: c === SONDO.sand ? `1.5px solid ${C.line}` : "none", display: "flex", alignItems: "flex-end", justifyContent: "space-between", padding: "0 14px 10px", transformOrigin: "0 50%", scale: `${k} 1` }}>
            <span style={{ fontFamily: SANS, fontSize: 15, fontWeight: 600, color: i === 0 || i === 3 ? "#fff" : SONDO.ink, opacity: prog(u, BRAND + 0.8 + i * 0.1, 0.3) }}>{UI.autonomo.colorNames[i]}</span>
            <span style={{ fontFamily: SANS, fontSize: 13, color: i === 0 || i === 3 ? "rgba(255,255,255,0.7)" : "rgba(20,24,26,0.6)", opacity: prog(u, BRAND + 0.8 + i * 0.1, 0.3) }}>{c.toUpperCase()}</span>
          </div>
        );
      })}
    </div>
  </Panel>
);

const Symbol = ({ u }: { u: number }) => {
  const k = prog(u, BRAND + 1.2, 1.6);
  const dot = pop(u, BRAND + 2.6, 9);
  return (
    <Panel u={u} at={BRAND + 0.25} out={OUT} x={1180} y={500} w={300} h={430} title={UI.autonomo.symbol} pad={0}>
      <div style={{ position: "absolute", inset: 0, backgroundColor: SONDO.sand, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <svg width={200} height={200} viewBox="0 0 200 200">
          <DrawPath d="M140 52 C 120 36, 70 34, 60 62 C 50 92, 140 96, 142 132 C 144 166, 84 172, 56 146" progress={k} color={SONDO.petrol} width={26} />
          <circle cx={152} cy={160} r={14 * dot} fill={SONDO.mint} stroke={SONDO.petrol} strokeWidth={dot > 0 ? 4 : 0} />
        </svg>
      </div>
    </Panel>
  );
};

const Type = ({ u }: { u: number }) => {
  const k = prog(u, BRAND + 1.0, 0.8);
  return (
    <Panel u={u} at={BRAND + 0.5} out={OUT} x={1500} y={500} w={300} h={430} title={UI.autonomo.type} pad={24}>
      <div style={{ fontFamily: SANS, fontSize: 150, fontWeight: 700, letterSpacing: "-0.06em", color: SONDO.petrol, lineHeight: 1, opacity: k, translate: `0 ${(1 - k) * 30}px` }}>Aa</div>
      <div style={{ fontFamily: SANS, fontSize: 20, fontWeight: 600, color: C.ink, marginTop: 18 }}>{UI.autonomo.typeName}</div>
      <div style={{ marginTop: 22, display: "flex", flexDirection: "column", gap: 10 }}>
        {[1, 0.8, 0.9, 0.55].map((w, i) => <div key={i} style={{ height: 10, borderRadius: 9, width: `${w * 100}%`, backgroundColor: C.sunken, scale: `${prog(u, BRAND + 1.3 + i * 0.1, 0.5)} 1`, transformOrigin: "0 50%" }} />)}
      </div>
      <Kicker text="Títulos · Texto" size={12} style={{ position: "absolute", bottom: 22, left: 24 }} />
    </Panel>
  );
};

export const Autonomo = () => {
  const u = useT();
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1, 960, 540], [14, 1.045, 1010, 540]]}>
        <Title copy={COPY.autonomo[0]} u={u} at={0.3} out={OUT} x={130} y={330} />
        <div style={{ position: "absolute", left: 130, top: 650, fontFamily: SANS, fontSize: 27, color: C.muted, letterSpacing: TRACK, opacity: prog(u, 1.4, 0.6) * (1 - outro(u, OUT)) }}>
          {UI.autonomo.aside}
        </div>
        <Terminal u={u} />
        <Swatches u={u} />
        <Symbol u={u} />
        <Type u={u} />
      </Plane>
    </LightBg>
  );
};
