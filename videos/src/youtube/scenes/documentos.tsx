// Cena 4 (11 s): o leitor de documentos abre a Identidade de marca (cor copiada) e depois o Roadmap, com o
// progresso enchendo.
import { COPY, UI } from "../copy";
import { Badge, type Cue, Cursor, Ghost, Kicker, LightBg, outro, Panel, pop, prog, Title, useT } from "../kit";
import { secondsOf } from "../timeline";
import { C, SANS, SERIF, SONDO } from "../theme";

const P = { x: 900, y: 190, w: 910, h: 660 };
const LIST_W = 268;
const ITEM_Y = (i: number) => P.y + 64 + 28 + i * 62;
const COPY_CLICK = 3.7;
const ROAD_CLICK = 5.7;
const OUT = secondsOf("documentos") - 0.65;
const SW = [SONDO.petrol, SONDO.mint, SONDO.sand, SONDO.ink];
const SW_X = (i: number) => P.x + LIST_W + 44 + i * 138;
const SW_Y = P.y + 64 + 330;

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.45 },
  { t: COPY_CLICK, sfx: "click.wav", volume: 0.7 },
  { t: COPY_CLICK + 0.15, sfx: "pop.wav", volume: 0.4 },
  { t: ROAD_CLICK, sfx: "click.wav", volume: 0.7 },
  { t: ROAD_CLICK + 0.3, sfx: "fwip.wav", volume: 0.3 },
  { t: ROAD_CLICK + 1.0, sfx: "note-3.wav", volume: 0.35 },
  { t: ROAD_CLICK + 2.6, sfx: "ding.wav", volume: 0.45 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

const Identity = ({ u }: { u: number }) => {
  const e = outro(u, ROAD_CLICK + 0.05, 0.3);
  return (
    <div style={{ position: "absolute", inset: "36px 44px", opacity: 1 - e, translate: `${-e * 30}px 0` }}>
      <Kicker text={UI.documentos.identity} color={C.ember} />
      <div style={{ fontFamily: SERIF, fontSize: 44, lineHeight: 1.12, color: C.ink, marginTop: 16, maxWidth: 560, opacity: prog(u, 0.9, 0.6) }}>{UI.documentos.identityLead}</div>
      <div style={{ marginTop: 26, display: "flex", flexDirection: "column", gap: 10 }}>
        {[1, 0.92, 0.7].map((w, i) => <Ghost key={i} w={`${w * 100}%`} h={11} style={{ scale: `${prog(u, 1.2 + i * 0.1, 0.5)} 1`, transformOrigin: "0 50%" }} />)}
      </div>
      <div style={{ position: "absolute", left: 0, top: 330 - 36, display: "flex", gap: 14 }}>
        {SW.map((c, i) => {
          const k = Math.min(1, pop(u, 1.6 + i * 0.12, 14));
          const hit = i === 0 && u >= COPY_CLICK && u < COPY_CLICK + 0.15;
          return (
            <div key={c} style={{ width: 124, scale: k * (hit ? 0.96 : 1), opacity: k }}>
              <div style={{ height: 124, borderRadius: 14, backgroundColor: c, border: c === SONDO.sand ? `1.5px solid ${C.line}` : "none", outline: i === 0 && u >= COPY_CLICK ? `3px solid ${C.emberTint}` : "none" }} />
              <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 650, color: C.ink, marginTop: 10 }}>{UI.autonomo.colorNames[i]}</div>
              <div style={{ fontFamily: SANS, fontSize: 14, color: C.muted }}>{c.toUpperCase()}</div>
            </div>
          );
        })}
      </div>
      {u >= COPY_CLICK ? (
        <div style={{ position: "absolute", left: 10, top: 330 - 36 - 58, opacity: Math.min(1, pop(u, COPY_CLICK + 0.1, 14)) * (1 - outro(u, COPY_CLICK + 1.5, 0.3)) }}>
          <Badge label={`✓ ${UI.documentos.copied}`} tone="olive" size={17} />
        </div>
      ) : null}
    </div>
  );
};

const Roadmap = ({ u }: { u: number }) => {
  const k = prog(u, ROAD_CLICK + 0.2, 0.5);
  if (k <= 0) return null;
  const fill = prog(u, ROAD_CLICK + 1.0, 1.6);
  const states = [u >= ROAD_CLICK + 1.0, u >= ROAD_CLICK + 2.6, false];
  return (
    <div style={{ position: "absolute", inset: "36px 44px", opacity: k, translate: `${(1 - k) * 30}px 0` }}>
      <Kicker text={UI.documentos.roadmap} color={C.ember} />
      <div style={{ fontFamily: SERIF, fontSize: 52, color: C.ink, marginTop: 14 }}>{UI.documentos.roadmapHeading}</div>
      <div style={{ marginTop: 34, display: "flex", flexDirection: "column", gap: 16 }}>
        {UI.documentos.milestones.map((m, i) => (
          <div key={m} style={{ display: "flex", alignItems: "center", gap: 18, padding: "20px 22px", borderRadius: 14, border: `1.5px solid ${states[i] ? "#c9d3bd" : C.line}`, backgroundColor: states[i] ? C.oliveTint : "#fff", opacity: prog(u, ROAD_CLICK + 0.4 + i * 0.12, 0.4) }}>
            <span style={{ width: 30, height: 30, borderRadius: 99, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: states[i] ? C.olive : C.sunken, color: "#fff", fontSize: 17, fontWeight: 700, scale: states[i] ? Math.min(1.15, 0.6 + pop(u, ROAD_CLICK + (i === 0 ? 1.0 : 2.6), 10) * 0.4) : 1 }}>{states[i] ? "✓" : ""}</span>
            <span style={{ fontFamily: SANS, fontSize: 24, fontWeight: 600, color: C.ink }}>{m}</span>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 36, display: "flex", justifyContent: "space-between", fontFamily: SANS, fontSize: 18, fontWeight: 600, color: C.inkSoft }}>
        <span>{UI.documentos.progress}</span>
        <span>{Math.round(fill * 67)}%</span>
      </div>
      <div style={{ marginTop: 10, height: 14, borderRadius: 99, backgroundColor: C.sunken, overflow: "hidden" }}>
        <div style={{ width: `${fill * 67}%`, height: "100%", borderRadius: 99, backgroundColor: C.ember }} />
      </div>
    </div>
  );
};

export const Documentos = () => {
  const u = useT();
  const active = u >= ROAD_CLICK ? 4 : 0;
  return (
    <LightBg>
      <Title copy={COPY.documentos[0]} u={u} at={0.3} out={OUT} x={130} y={420} />
      <Panel u={u} at={0.35} out={OUT} x={P.x} y={P.y} w={P.w} h={P.h} title={UI.documentos.panel} pad={0}>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: LIST_W, borderRight: `1.5px solid ${C.line}`, backgroundColor: C.paper, padding: "28px 16px" }}>
          {UI.documentos.list.map((d, i) => (
            <div key={d} style={{ height: 50, marginBottom: 12, borderRadius: 10, display: "flex", alignItems: "center", padding: "0 16px", fontFamily: SANS, fontSize: 17, whiteSpace: "nowrap", fontWeight: i === active ? 650 : 500, color: i === active ? C.ink : C.inkSoft, backgroundColor: i === active ? "#fff" : "transparent", border: `1.5px solid ${i === active ? C.line : "transparent"}`, opacity: prog(u, 0.6 + i * 0.08, 0.4) }}>
              {d}
            </div>
          ))}
        </div>
        <div style={{ position: "absolute", left: LIST_W, right: 0, top: 0, bottom: 0 }}>
          <Identity u={u} />
          <Roadmap u={u} />
        </div>
      </Panel>
      <Cursor u={u} path={[[2.4, 1700, 1000], [COPY_CLICK - 0.05, SW_X(0) + 70, SW_Y + 60], [ROAD_CLICK - 0.05, P.x + 120, ITEM_Y(4) + 4], [ROAD_CLICK + 1.2, P.x + 180, ITEM_Y(4) + 80]]} clicks={[COPY_CLICK, ROAD_CLICK]} />
    </LightBg>
  );
};
