// Cena 6 (escura, 8 s): o funil no escuro com bolinhas descendo sem parar; relógio de 23:00 a 07:00; de manhã,
// "Bom dia. 3 reuniões marcadas."; o ponto ember abre o claro.
import { Easing } from "remotion";
import { Badge, type Cue, DarkBg, DotWipe, Mono, Plane, pop, prog, Title, track, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { Drops, Funnel, type Geo } from "../funnel";
import { secondsOf } from "../timeline";

const G: Geo = { cx: 1380, top: 320, h: 540, topW: 720, botW: 140, spout: 60 };
const C0 = 0.6;
const C1 = 4.8;
const BELL = 5.0;
const WIPE = secondsOf("noite") - 0.95;

export const cues: Cue[] = [
  { t: 0.3, sfx: "note-1.wav", volume: 0.35 },
  ...[1.5, 2.6, 3.7].map((t, i) => ({ t, sfx: `note-${3 + i}.wav`, volume: 0.3 })),
  { t: BELL, sfx: "ding.wav", volume: 0.65 },
  { t: BELL + 0.25, sfx: "receive.wav", volume: 0.45 },
  { t: WIPE + 0.05, sfx: "swell.wav", volume: 0.3 },
];

export const Noite = () => {
  const u = useT();
  const minutes = track(u, [[C0, 23 * 60], [C1, 31 * 60]], Easing.inOut(Easing.quad));
  const hh = Math.floor(minutes / 60) % 24;
  const mm = Math.floor(minutes % 60);
  const dawn = prog(u, C1 - 0.4, 1.2);
  const bell = u >= BELL ? Math.sin((u - BELL) * 22) * 18 * Math.exp(-(u - BELL) * 3) : 0;
  const nk = Math.min(1, pop(u, BELL + 0.1, 15));
  return (
    <DarkBg glow={0.4}>
      <div style={{ position: "absolute", inset: 0, opacity: dawn * 0.9, background: "radial-gradient(1400px 800px at 85% 110%, #5b3424 0%, rgba(18,19,16,0) 70%)" }} />
      <Plane u={u} keys={[[0, 1.06, 1000, 560], [8, 1.0, 960, 540]]}>
        <Title copy={COPY.noite[0]} u={u} at={0.2} dark x={130} y={240} stagger={0.08} />
        <Mono size={120} color={C.onDark} style={{ position: "absolute", left: 130, top: 600, fontWeight: 600, letterSpacing: "-0.04em", opacity: prog(u, 0.4, 0.4) }}>{`${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`}</Mono>
        <Funnel u={u} at={[0.3, 0.4, 0.5]} g={G} dark labels={false} />
        <Drops u={u} from={0} rate={5.5} g={G} dark size={20} />
        {u >= BELL ? (
          <div style={{ position: "absolute", left: 1000, top: 140, width: 760, opacity: nk, translate: `0 ${(1 - nk) * -40}px`, zIndex: 5 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "22px 26px", borderRadius: 16, backgroundColor: C.card, boxShadow: "0 30px 70px rgba(0,0,0,0.45)" }}>
              <svg width={34} height={36} viewBox="0 0 34 36" style={{ rotate: `${bell}deg`, transformOrigin: "50% 10%" }}><path d="M17 3 C 9 3, 7 10, 7 16 L 7 23 L 3 28 L 31 28 L 27 23 L 27 16 C 27 10, 25 3, 17 3 Z" fill={C.ember} /><circle cx={17} cy={31.5} r={3.5} fill={C.ember} /></svg>
              <span style={{ fontFamily: SANS, fontSize: 26, fontWeight: 650, color: C.ink, letterSpacing: "-0.02em" }}>{UI.noite.morning}</span>
              <Badge label="07:00" tone="muted" size={15} style={{ marginLeft: "auto" }} />
            </div>
          </div>
        ) : null}
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.paper} />
    </DarkBg>
  );
};
