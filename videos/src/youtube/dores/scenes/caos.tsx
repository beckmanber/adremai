// Cena 1 (14 s): caos coreografado, um foco por vez — o título sozinho; 12 apps entram em grade com selos de
// notificação; cobranças saem voando dos apps e empilham dos dois lados; "Sessão expirada" interrompe; tudo
// acelera e implode no ponto ember do centro. A câmera não para.
import { Easing } from "remotion";
import { type Cue, Cursor, LightBg, lerp, Mono, outro, Plane, pop, prog, Title, track, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, TOOLS, UI } from "../copy";
import { ToolIcon } from "../icons";
import { secondsOf } from "../timeline";

const N = 12;
const ICON0 = 2.0;
const ICON_STEP = 0.22;
const NOTE0 = 4.9;
const NOTE_STEP = 0.42;
const MODAL = 7.5;
const MODAL_CLICK = 8.5;
const BANNER = 8.85;
const RUSH = 9.6;
const IMPLODE = 11.9;
const END = secondsOf("caos");
const CX = 960;
const CY = 540;
const SIZE = 112;
const GAP = 34;
const iconPos = (i: number) => ({ x: CX - (6 * SIZE + 5 * GAP) / 2 + (i % 6) * (SIZE + GAP), y: 400 + Math.floor(i / 6) * (SIZE + GAP + 20) });
const noteAt = (i: number) => NOTE0 + i * NOTE_STEP * (i > 6 ? 0.7 : 1);
const MODAL_BTN_Y = 330 + 32 + 46 + 22 + 54 + 12 + 54 + 20 + 28;

export const cues: Cue[] = [
  { t: 0.25, sfx: "pop-low.wav", volume: 0.4 },
  ...Array.from({ length: N }, (_, i) => ({ t: ICON0 + i * ICON_STEP, sfx: "pop.wav", volume: 0.2 + i * 0.015 })),
  { t: ICON0 + N * ICON_STEP + 0.2, sfx: "note-5.wav", volume: 0.35 },
  ...UI.caos.notifications.map((_, i) => ({ t: noteAt(i), sfx: i % 2 ? "receive.wav" : "tap-small.wav", volume: 0.3 + i * 0.02 })),
  { t: MODAL, sfx: "pop-low.wav", volume: 0.5 },
  { t: MODAL_CLICK, sfx: "click.wav", volume: 0.7 },
  { t: BANNER, sfx: "fwip.wav", volume: 0.4 },
  { t: IMPLODE - 0.1, sfx: "whoosh-long.wav", volume: 0.5 },
  { t: IMPLODE + 0.85, sfx: "boom.wav", volume: 0.5 },
];

const Icons = ({ u, rush }: { u: number; rush: number }) => (
  <>
    {Array.from({ length: N }, (_, i) => {
      const at = ICON0 + i * ICON_STEP;
      const k = Math.min(1.25, pop(u, at, 8));
      const { x, y } = iconPos(i);
      const born = at + 0.5;
      const rate = 1.4 + (i % 4) * 0.7 + rush * 9;
      const count = u < born ? 0 : Math.min(99, 1 + Math.floor((u - born) * rate));
      const wob = Math.sin(u * (9 + i) + i) * (1.5 + rush * 9);
      return (
        <div key={i} style={{ position: "absolute", left: x, top: y + (1 - Math.min(1, k)) * 60, scale: k, opacity: Math.min(1, k * 2), rotate: `${wob}deg` }}>
          <ToolIcon i={i} size={SIZE} />
          {count > 0 ? (
            <span style={{ position: "absolute", right: -10, top: -10, minWidth: 38, height: 38, padding: "0 9px", borderRadius: 99, backgroundColor: "#e5392f", color: "#fff", fontFamily: SANS, fontSize: 19, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", border: "3px solid #fff", scale: Math.min(1, pop(u, born, 9)) }}>{count}</span>
          ) : null}
          <div style={{ position: "absolute", top: SIZE + 10, width: SIZE + 60, left: -30, textAlign: "center", fontFamily: SANS, fontSize: 15, fontWeight: 600, color: C.muted, whiteSpace: "nowrap", opacity: prog(u, at + 0.2, 0.3) * (1 - rush) }}>{TOOLS[i][0]}</div>
        </div>
      );
    })}
  </>
);

/** Cobrança que sai de um app e voa para a pilha de um dos lados. */
const Notes = ({ u }: { u: number }) => (
  <>
    {UI.caos.notifications.map((text, i) => {
      const at = noteAt(i);
      if (u < at) return null;
      const side = i % 2 ? 1 : -1;
      const later = UI.caos.notifications.filter((_, j) => j % 2 === i % 2 && j > i && u >= noteAt(j)).length;
      if (later > 3) return null;
      const from = iconPos((i * 5) % N);
      const fly = prog(u, at, 0.55, Easing.out(Easing.cubic));
      const tx = side < 0 ? 60 : 1370;
      const ty = 250 + later * 86;
      return (
        <div key={i} style={{ position: "absolute", left: lerp(from.x, tx, fly), top: lerp(from.y, ty, fly), width: 480, display: "flex", alignItems: "center", gap: 14, padding: "14px 18px", borderRadius: 14, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 18px 40px rgba(25,27,24,0.14)", scale: lerp(0.3, 1, fly), opacity: Math.min(1, fly * 3) * (1 - later * 0.18), rotate: `${side * (2 - later)}deg`, zIndex: 20 - later }}>
          <ToolIcon i={(i * 5) % N} size={40} />
          <span style={{ fontFamily: SANS, fontSize: 20, fontWeight: 620, color: C.ink, flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{text}</span>
          <Mono size={14} color={C.muted}>{UI.caos.now}</Mono>
        </div>
      );
    })}
  </>
);

const Counter = ({ u }: { u: number }) => {
  const n = Math.min(11, Math.max(0, Math.floor((u - ICON0) / ICON_STEP) + 1));
  const bump = n > 0 && n < 11 ? Math.max(0, 1 - ((u - ICON0) % ICON_STEP) / 0.15) : 0;
  return (
    <div style={{ position: "absolute", left: CX - 300, top: 760, width: 600, display: "flex", alignItems: "baseline", justifyContent: "center", gap: 14, opacity: prog(u, ICON0 + 0.3, 0.4) }}>
      <span style={{ fontFamily: SANS, fontSize: 84, fontWeight: 700, letterSpacing: "-0.06em", color: C.ember, scale: 1 + bump * 0.12, display: "inline-block" }}>{n}</span>
      <span style={{ fontFamily: SANS, fontSize: 22, fontWeight: 600, color: C.muted }}>{UI.caos.counter}</span>
    </div>
  );
};

const Modal = ({ u }: { u: number }) => {
  if (u < MODAL || u > MODAL_CLICK + 0.4) return null;
  const k = Math.min(1, pop(u, MODAL, 12)) * (1 - outro(u, MODAL_CLICK + 0.05, 0.25));
  return (
    <>
      <div style={{ position: "absolute", inset: -400, backgroundColor: "rgba(25,27,24,0.28)", opacity: k, zIndex: 30 }} />
      <div style={{ position: "absolute", left: CX - 300, top: 330, width: 600, padding: "32px 36px", borderRadius: 20, backgroundColor: "#fff", boxShadow: "0 50px 120px rgba(25,27,24,0.35)", opacity: k, scale: 0.85 + 0.15 * k, zIndex: 31 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <ToolIcon i={1} size={46} />
          <span style={{ fontFamily: SANS, fontSize: 30, fontWeight: 700, color: C.ink, letterSpacing: "-0.03em" }}>{UI.caos.modalTitle}</span>
        </div>
        <div style={{ marginTop: 22, height: 54, borderRadius: 12, border: `1.5px solid ${C.line}`, backgroundColor: C.paper }} />
        <div style={{ marginTop: 12, height: 54, borderRadius: 12, border: `1.5px solid ${C.line}`, backgroundColor: C.paper }} />
        <div style={{ marginTop: 20, height: 56, borderRadius: 12, backgroundColor: "#4458d6", color: "#fff", fontFamily: SANS, fontWeight: 650, fontSize: 21, display: "flex", alignItems: "center", justifyContent: "center", scale: u >= MODAL_CLICK ? 0.96 : 1 }}>{UI.caos.modalCta}</div>
      </div>
    </>
  );
};

const Banner = ({ u }: { u: number }) => {
  if (u < BANNER) return null;
  const k = Math.min(1, pop(u, BANNER, 13));
  return (
    <div style={{ position: "absolute", left: CX - 380, top: 250, width: 760, padding: "16px 22px", borderRadius: 14, backgroundColor: "#fff3d6", border: "1.5px solid #f0d08a", display: "flex", alignItems: "center", gap: 14, translate: `0 ${(1 - k) * -140}px`, opacity: k, zIndex: 25 }}>
      <ToolIcon i={6} size={36} />
      <span style={{ fontFamily: SANS, fontSize: 21, fontWeight: 650, color: "#6b4a00" }}>{UI.caos.notifications[1]}</span>
    </div>
  );
};

export const Caos = () => {
  const u = useT();
  const rush = prog(u, RUSH, IMPLODE - RUSH, Easing.in(Easing.quad));
  const amp = rush * 8;
  const jx = Math.sin(u * 61) * amp;
  const jy = Math.cos(u * 47) * amp * 0.7;
  const imp = prog(u, IMPLODE, 0.85, Easing.in(Easing.cubic));
  const dot = track(u, [[IMPLODE + 0.6, 0], [IMPLODE + 0.85, 1], [END, 1]], Easing.out(Easing.back(2)));
  const [t1, t2] = COPY.caos;
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.14, CX, CY], [2.0, 1.0, CX, 530], [IMPLODE, 1.08, CX, 545]]}>
        <div style={{ position: "absolute", inset: 0, transformOrigin: `${CX}px ${CY}px`, transform: `translate(${jx}px, ${jy}px) scale(${1 - imp}) rotate(${imp * 30}deg)`, opacity: 1 - outro(u, IMPLODE + 0.6, 0.25) }}>
          <Icons u={u} rush={rush} />
          <Counter u={u} />
          <Notes u={u} />
          <Banner u={u} />
          <Modal u={u} />
        </div>
      </Plane>
      <Title copy={{ ...t1, lines: [t1.lines.join(" ")], size: 96, maxW: 1600 }} u={u} at={0.2} out={1.75} align="center" x={0} y={470} stagger={0.08} />
      <Title copy={{ ...t2, lines: [t2.lines.join(" ")], size: 72, maxW: 1600 }} u={u} at={2.0} out={IMPLODE - 0.25} align="center" x={0} y={95} />
      <Cursor u={u} path={[[MODAL + 0.2, 1500, 980], [MODAL_CLICK - 0.05, CX + 40, MODAL_BTN_Y], [MODAL_CLICK + 0.8, CX + 320, 920]]} clicks={[MODAL_CLICK]} />
      <div style={{ position: "absolute", left: CX - 30, top: CY - 30, width: 60, height: 60, borderRadius: 99, backgroundColor: C.ember, scale: dot * (1 + 0.12 * Math.sin((u - IMPLODE) * 9) * (u > IMPLODE + 0.9 ? 1 : 0)), boxShadow: `0 0 0 ${14 + 10 * Math.max(0, Math.sin((u - IMPLODE) * 6))}px rgba(189,98,70,0.14)` }} />
    </LightBg>
  );
};
