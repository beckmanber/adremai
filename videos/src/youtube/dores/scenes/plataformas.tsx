// Cena 4 (14 s): nove janelas de ferramentas voam para dentro das seções do painel; depois o nome da empresa muda
// num lugar e se atualiza no site, no manual da marca, no post e no e-mail.
import { Easing } from "remotion";
import { Badge, type Cue, Cursor, DrawPath, Ghost, Kicker, LightBg, lerp, outro, Plane, pop, prog, Title, Typing, typingCues, useT } from "../../kit";
import { C, SANS, SONDO } from "../../theme";
import { COPY, UI } from "../copy";
import { ToolIcon, toolIndex } from "../icons";
import { secondsOf } from "../timeline";

const MAP = UI.plataformas.map;
const P = { x: 860, y: 130, w: 940, h: 800 };
const SIDE_W = 300;
const rowY = (i: number) => P.y + 30 + i * 80;
const WIN0 = 0.5;
const FLY = 3.0;
const T2 = 7.2;
const FIELD_CLICK = 7.75;
const TYPE_AT = 8.1;
const PROPAGATE = 8.75;
const OUT = secondsOf("plataformas") - 0.65;
/** Passeio do cursor pelas seções antes da troca de nome: [tempo do clique, índice em MAP]. */
const VISITS: [number, number][] = [[4.9, 0], [5.6, 3], [6.3, 5]];
const TOUR = 10.0;
const gridX = (i: number) => P.x + (i % 3) * 320;
const gridY = (i: number) => P.y + Math.floor(i / 3) * 270;

export const cues: Cue[] = [
  ...MAP.map((_, i) => ({ t: WIN0 + i * 0.15, sfx: "pop.wav", volume: 0.25 })),
  ...MAP.map((_, i) => ({ t: FLY + 0.55 + i * 0.12, sfx: "tap-small.wav", volume: 0.3 })),
  { t: FLY, sfx: "whoosh.wav", volume: 0.4 },
  { t: FIELD_CLICK, sfx: "click.wav", volume: 0.7 },
  ...typingCues(UI.plataformas.rename.to, TYPE_AT, 14, 1, 0.25),
  ...UI.plataformas.targets.map((_, i) => ({ t: PROPAGATE + i * 0.3, sfx: "note-" + (2 + i) + ".wav", volume: 0.35 })),
  ...VISITS.map(([t]) => ({ t, sfx: "click.wav", volume: 0.55 })),
  ...UI.plataformas.targets.map((_, i) => ({ t: TOUR + i * 0.62, sfx: "fwip.wav", volume: 0.2 })),
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

/** Prévia rápida da seção visitada (site, post, anúncio). */
const Preview = ({ u }: { u: number }) => {
  const visit = [...VISITS].reverse().find(([t]) => u >= t);
  if (!visit || u >= T2 - 0.3) return null;
  const [t, idx] = visit;
  const k = prog(u, t, 0.3);
  const section = MAP[idx][1];
  return (
    <div style={{ position: "absolute", left: P.x + SIDE_W + 40, top: P.y + 40, width: P.w - SIDE_W - 80, opacity: k * (1 - outro(u, T2 - 0.6, 0.3)), translate: `${(1 - k) * 40}px 0` }}>
      <Kicker text={section} size={14} />
      {idx === 0 ? (
        <div style={{ marginTop: 16, height: 300, borderRadius: 16, backgroundColor: SONDO.sand, padding: 30 }}>
          <div style={{ fontFamily: SANS, fontSize: 40, fontWeight: 700, letterSpacing: "-0.05em", color: SONDO.petrol, lineHeight: 1.05, maxWidth: 440 }}>{UI.umLugar.siteHero}</div>
          <div style={{ marginTop: 20, display: "inline-block", padding: "11px 18px", borderRadius: 10, backgroundColor: SONDO.petrol, color: "#fff", fontFamily: SANS, fontWeight: 650, fontSize: 16 }}>{UI.umLugar.siteCta}</div>
        </div>
      ) : idx === 3 ? (
        <div style={{ marginTop: 16, borderRadius: 16, border: `1.5px solid ${C.line}`, padding: 26 }}>
          <div style={{ fontFamily: SANS, fontSize: 20, fontWeight: 700, color: C.ink }}>{UI.umLugar.company}</div>
          <div style={{ fontFamily: SANS, fontSize: 26, lineHeight: 1.35, color: C.ink, marginTop: 10 }}>{UI.plataformas.post}</div>
          <Badge label={UI.plataformas.published} tone="olive" size={15} style={{ marginTop: 16 }} />
        </div>
      ) : (
        <div style={{ marginTop: 16, borderRadius: 16, border: `1.5px solid ${C.line}`, padding: 26, display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
          <div><Badge label={UI.umLugar.active} tone="olive" size={15} /><div style={{ fontFamily: SANS, fontSize: 56, fontWeight: 700, letterSpacing: "-0.05em", color: C.ink, marginTop: 10 }}>{Math.round(lerp(0, 412, prog(u, t, 0.7)))}</div></div>
          <svg width={280} height={120} viewBox="0 0 280 120"><DrawPath d="M0 110 L40 96 L80 100 L120 70 L160 74 L200 44 L240 30 L280 10" progress={prog(u, t, 0.7)} color={C.ember} width={6} /></svg>
        </div>
      )}
    </div>
  );
};

const Window = ({ u, i, name }: { u: number; i: number; name: string }) => {
  const k = Math.min(1, pop(u, WIN0 + i * 0.15, 14));
  const f = prog(u, FLY + i * 0.12, 0.65, Easing.inOut(Easing.cubic));
  if (f >= 1) return null;
  const x = lerp(gridX(i), P.x + 24, f);
  const y = lerp(gridY(i), rowY(i), f);
  const w = lerp(300, SIDE_W - 48, f);
  const h = lerp(250, 60, f);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: 14, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 18px 40px rgba(25,27,24,0.1)", opacity: k * (1 - f * 0.6), scale: lerp(0.85, 1, k), overflow: "hidden", zIndex: 5 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 14 }}>
        <ToolIcon i={toolIndex(name)} size={lerp(54, 30, f)} />
        <span style={{ fontFamily: SANS, fontSize: lerp(20, 16, f), fontWeight: 620, color: C.ink, whiteSpace: "nowrap" }}>{name}</span>
      </div>
      <div style={{ padding: "6px 16px", display: "flex", flexDirection: "column", gap: 10, opacity: 1 - f * 3 }}>
        <Ghost w="90%" /><Ghost w="70%" /><Ghost w="80%" />
      </div>
    </div>
  );
};

const Rename = ({ u }: { u: number }) => {
  const { rename, targets } = UI.plataformas;
  const k = prog(u, T2, 0.5);
  if (k <= 0) return null;
  const typed = u >= TYPE_AT;
  return (
    <div style={{ position: "absolute", left: P.x + SIDE_W, top: P.y, width: P.w - SIDE_W, height: P.h, padding: 40, opacity: k }}>
      <Kicker text={rename.label} size={14} />
      <div style={{ marginTop: 12, height: 70, borderRadius: 12, border: `2px solid ${u >= FIELD_CLICK ? C.ember : C.line}`, display: "flex", alignItems: "center", padding: "0 22px", fontFamily: SANS, fontSize: 32, fontWeight: 650, color: C.ink, letterSpacing: "-0.02em", backgroundColor: u >= FIELD_CLICK && !typed ? C.emberTint : "#fff" }}>
        {typed ? <Typing text={rename.to} u={u} at={TYPE_AT} cps={14} /> : rename.from}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18, marginTop: 34 }}>
        {targets.map((t, i) => {
          const at = PROPAGATE + i * 0.3;
          const flip = prog(u, at, 0.35);
          const ripple = prog(u, at, 0.8);
          return (
            <div key={t} style={{ position: "relative", height: 190, borderRadius: 16, border: `1.5px solid ${flip > 0 ? "#c9d3bd" : C.line}`, padding: 22, overflow: "hidden", opacity: prog(u, T2 + 0.3 + i * 0.1, 0.4) }}>
              {flip > 0 && ripple < 1 ? <div style={{ position: "absolute", left: 30, top: 90, width: 40, height: 40, borderRadius: 99, backgroundColor: C.oliveTint, scale: ripple * 14, opacity: 1 - ripple }} /> : null}
              <Kicker text={t} size={13} style={{ position: "relative" }} />
              <div style={{ position: "relative", marginTop: 18, height: 50, overflow: "hidden" }}>
                {[rename.from, rename.to].map((name, j) => (
                  <div key={name} style={{ position: "absolute", fontFamily: SANS, fontSize: 40, fontWeight: 700, letterSpacing: "-0.045em", color: j ? SONDO.petrol : C.inkSoft, translate: `0 ${(j - flip) * 52}px` }}>{name}</div>
                ))}
              </div>
              <div style={{ position: "relative", marginTop: 16, opacity: flip }}><Badge label={`✓ ${UI.plataformas.updated}`} tone="olive" size={15} /></div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/** Centro de cada cartão de destino (2×2) na tela, para o passeio final da câmera. */
const targetCenter = (i: number): [number, number] => [P.x + SIDE_W + 40 + (i % 2) * 290 + 136, P.y + 40 + 30 + 70 + 34 + Math.floor(i / 2) * 208 + 95];
const CAMERA: [number, number, number, number][] = [
  [0, 1.0, 960, 540],
  [FLY, 1.03, 1000, 540],
  [T2, 1.0, 960, 540],
  [TOUR, 1.0, 960, 540],
  ...UI.plataformas.targets.flatMap((_, i) => [[TOUR + i * 0.62 + 0.3, 1.45, ...targetCenter(i)], [TOUR + i * 0.62 + 0.55, 1.45, ...targetCenter(i)]] as [number, number, number, number][]),
  [OUT, 1.0, 960, 540],
];

export const Plataformas = () => {
  const u = useT();
  const panel = Math.min(1, pop(u, FLY - 0.2, 16));
  const e = outro(u, OUT);
  return (
    <LightBg>
      <Plane u={u} keys={CAMERA}>
      <Kicker text={UI.plataformas.kicker} color={C.ember} size={17} style={{ position: "absolute", left: 132, top: 350, opacity: prog(u, 0.2, 0.4) * (1 - e) }} />
      <Title copy={COPY.plataformas[0]} u={u} at={0.3} out={T2 - 0.45} x={130} y={400} />
      <Title copy={COPY.plataformas[1]} u={u} at={T2} out={OUT} x={130} y={400} />
      <div style={{ opacity: 1 - e }}>
        <div style={{ position: "absolute", left: P.x, top: P.y, width: P.w, height: P.h, borderRadius: 20, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 40px 90px rgba(25,27,24,0.1)", opacity: panel, scale: lerp(0.94, 1, panel), overflow: "hidden" }}>
          <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: SIDE_W, backgroundColor: C.paper, borderRight: `1.5px solid ${C.line}` }} />
          {u >= VISITS[0][0] ? null : <div style={{ position: "absolute", left: SIDE_W + 40, top: 40, right: 40, display: "flex", flexDirection: "column", gap: 16, opacity: prog(u, FLY + 1.0, 0.4) }}><Kicker text={UI.umLugar.company} size={14} /><Ghost w="80%" h={22} /><Ghost w="60%" /><Ghost w="70%" /></div>}
        </div>
        {MAP.map(([tool, section], i) => {
          const lit = prog(u, FLY + 0.55 + i * 0.12, 0.3);
          const visit = [...VISITS].reverse().find(([t]) => u >= t);
          const on = visit && visit[1] === i && u < T2;
          return (
            <div key={section} style={{ position: "absolute", left: P.x + 24, top: rowY(i), width: SIDE_W - 48, height: 60, borderRadius: 12, display: "flex", alignItems: "center", gap: 14, padding: "0 14px", backgroundColor: on ? C.emberTint : lit > 0 ? "#fff" : "transparent", border: `1.5px solid ${on ? C.ember : lit > 0 ? C.line : "transparent"}`, opacity: lit }}>
              <span style={{ width: 10, height: 10, borderRadius: 99, backgroundColor: C.ember }} />
              <span style={{ fontFamily: SANS, fontSize: 20, fontWeight: 620, color: C.ink }}>{section}</span>
              <span style={{ marginLeft: "auto", opacity: 0.35 }}><ToolIcon i={toolIndex(tool)} size={22} style={{ borderRadius: 6, boxShadow: "none" }} /></span>
            </div>
          );
        })}
        {MAP.map(([tool], i) => <Window key={tool} u={u} i={i} name={tool} />)}
        <Preview u={u} />
        <Rename u={u} />
      </div>
      <Cursor u={u} path={[[FLY + 1.3, 1700, 1000], ...VISITS.map(([t, i]) => [t - 0.05, P.x + 140, rowY(i) + 34] as [number, number, number]), [T2 + 0.2, P.x + 200, rowY(5) + 80], [FIELD_CLICK - 0.05, P.x + SIDE_W + 300, P.y + 40 + 30 + 40], [TYPE_AT + 0.6, P.x + SIDE_W + 330, P.y + 140], [PROPAGATE + 1.0, 1760, 1010]]} clicks={[...VISITS.map(([t]) => t), FIELD_CLICK]} />
      </Plane>
    </LightBg>
  );
};
