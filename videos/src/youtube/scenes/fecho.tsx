// Cena 9 (escura, 8 s): o logotipo oficial entra num cartão branco (o arquivo aprovado tem fundo branco) e
// embaixo "Seu cofundador de IA". Sem endereço nem chamada (decisão do fundador, 29/11/2026).
import { OfficialLogotype } from "../../editorial/marks";
import { COPY } from "../copy";
import { type Cue, DarkBg, lerp, pop, prog, Title, useT } from "../kit";

export const cues: Cue[] = [
  { t: 0.45, sfx: "splat.wav", volume: 0.45 },
  { t: 1.4, sfx: "note-1.wav", volume: 0.35 },
];

export const Fecho = () => {
  const u = useT();
  const k = Math.min(1, pop(u, 0.35, 14));
  const settle = prog(u, 0.35, 6);
  return (
    <DarkBg glow={0.55}>
      <div style={{ position: "absolute", left: 0, width: 1920, top: 300, display: "flex", justifyContent: "center", opacity: Math.min(1, k * 1.5) }}>
        <div style={{ backgroundColor: "#fff", borderRadius: 28, padding: "6px 26px", scale: lerp(0.86, 1, k) * lerp(1, 1.025, settle), boxShadow: "0 40px 100px rgba(0,0,0,0.5)" }}>
          <OfficialLogotype width={640} />
        </div>
      </div>
      <Title copy={COPY.fecho[0]} u={u} at={1.3} dark align="center" x={0} y={700} stagger={0.1} />
    </DarkBg>
  );
};
