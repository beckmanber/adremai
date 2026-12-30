// Stories do Instagram (1080×1920, 9:16) para os destaques do perfil, e as capas dos destaques.
// Mesma identidade do carrossel: branco domina, preto organiza, laranja marca; DM Serif + DM Sans; logo oficial
// sempre no selo branco; sem degradê e sem texto branco sobre laranja.
// Zona segura: o aplicativo cobre ~250 px no topo (barra de progresso e perfil) e ~250 px embaixo (resposta),
// então todo texto fica entre y=300 e y=1640.
import { AbsoluteFill } from "remotion";
import { COVER, type CoverTheme, GRAY, Grain, logoChip, SANS, SERIF, SUPPORT, useFonts } from "../reels/kit";
import { AccentLines, OfficialSymbol as Symbol } from "../editorial/marks";

export type StoryFrame =
  | { kind: "afirmacao"; kicker: string; title: string[]; accent?: string; body?: string }
  | { kind: "lista"; kicker: string; title: string[]; items: { title: string; text: string }[] }
  | { kind: "passo"; kicker: string; n: number; total: number; title: string[]; accent?: string; body: string }
  | { kind: "capa"; icon: "simbolo" | "passos" | "lua" | "pessoas" };

export type StoryProps = { frame: StoryFrame; theme: CoverTheme; highlight?: string; handle?: string };

export const STORY_SIZE = { width: 1080, height: 1920 };
const PAD = 96;

const Kicker = ({ text, color, accent }: { text: string; color: string; accent: string }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 18, fontFamily: SANS, fontSize: 30, fontWeight: 600, letterSpacing: "0.16em", textTransform: "uppercase", color }}>
    <span style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: accent }} />
    {text}
  </div>
);

const Title = ({ lines, accent, color, mark, size }: { lines: string[]; accent?: string; color: string; mark: string; size: number }) => (
  <div style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1.06, letterSpacing: "-0.01em", color }}>
    <AccentLines lines={lines} accent={accent} mark={mark} />
  </div>
);

/** Ícones de traço das capas dos destaques (desenhados aqui, sem asset de terceiros). */
const Icon = ({ name, color, accent }: { name: "passos" | "lua" | "pessoas"; color: string; accent: string }) => {
  const s = { fill: "none", stroke: color, strokeWidth: 9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (name) {
    case "passos":
      return (
        <svg width={360} height={360} viewBox="0 0 200 200">
          <circle cx={40} cy={150} r={14} fill={accent} />
          <path d="M40 150 L100 100" {...s} />
          <circle cx={100} cy={100} r={14} {...s} />
          <path d="M100 100 L160 50" {...s} />
          <circle cx={160} cy={50} r={14} {...s} />
        </svg>
      );
    case "lua":
      return (
        <svg width={360} height={360} viewBox="0 0 200 200">
          <path d="M128 40 A64 64 0 1 0 160 130 A52 52 0 0 1 128 40 Z" {...s} />
          <circle cx={150} cy={58} r={9} fill={accent} />
        </svg>
      );
    case "pessoas":
      return (
        <svg width={360} height={360} viewBox="0 0 200 200">
          <circle cx={74} cy={74} r={24} {...s} />
          <path d="M30 160 C30 124 50 110 74 110 C98 110 118 124 118 160" {...s} />
          <circle cx={140} cy={84} r={18} fill={accent} />
          <path d="M126 160 C126 132 136 122 152 122 C166 122 176 134 176 160" {...s} stroke={accent} />
        </svg>
      );
  }
};

export const StoryView = ({ frame, theme, highlight, handle = "@adremai" }: StoryProps) => {
  useFonts();
  const c = COVER[theme];
  const body = c.dark ? "rgba(245,243,233,0.78)" : "#5C574C";
  const line = c.dark ? "rgba(255,255,255,0.12)" : "rgba(10,10,10,0.12)";

  if (frame.kind === "capa") {
    // Capa de destaque: o aplicativo recorta um círculo no centro; o desenho fica dentro de ~600 px.
    return (
      <AbsoluteFill style={{ backgroundColor: c.bg, alignItems: "center", justifyContent: "center" }}>
        {frame.icon === "simbolo" ? (
          <div style={logoChip(18, 30, 56)}><Symbol width={380} /></div>
        ) : (
          <Icon name={frame.icon} color={c.title} accent={c.accent} />
        )}
      </AbsoluteFill>
    );
  }

  const content = (() => {
    switch (frame.kind) {
      case "afirmacao":
        return (
          <>
            <Kicker text={frame.kicker} color={c.kicker} accent={c.accent} />
            <div style={{ height: 48 }} />
            <Title lines={frame.title} accent={frame.accent} color={c.title} mark={c.accent} size={124} />
            {frame.body && <div style={{ marginTop: 56, fontFamily: SANS, fontSize: 46, lineHeight: 1.42, color: body }}>{frame.body}</div>}
          </>
        );
      case "passo":
        return (
          <>
            <Kicker text={frame.kicker} color={c.kicker} accent={c.accent} />
            <div style={{ height: 40 }} />
            <div style={{ fontFamily: SERIF, fontSize: 220, lineHeight: 1, color: c.accent }}>{String(frame.n).padStart(2, "0")}</div>
            <div style={{ height: 32 }} />
            <Title lines={frame.title} accent={frame.accent} color={c.title} mark={c.accent} size={104} />
            <div style={{ marginTop: 48, fontFamily: SANS, fontSize: 44, lineHeight: 1.42, color: body }}>{frame.body}</div>
            <div style={{ marginTop: 64, display: "flex", gap: 14 }}>
              {Array.from({ length: frame.total }, (_, i) => (
                <span key={i} style={{ width: i + 1 === frame.n ? 64 : 18, height: 18, borderRadius: 9, backgroundColor: i + 1 === frame.n ? c.accent : line }} />
              ))}
            </div>
          </>
        );
      case "lista":
        return (
          <>
            <Kicker text={frame.kicker} color={c.kicker} accent={c.accent} />
            <div style={{ height: 40 }} />
            <Title lines={frame.title} color={c.title} mark={c.accent} size={96} />
            <div style={{ marginTop: 40 }}>
              {frame.items.map((it, i) => (
                <div key={i} style={{ display: "flex", gap: 30, padding: "30px 0", borderBottom: i < frame.items.length - 1 ? `2px solid ${line}` : undefined }}>
                  <span style={{ marginTop: 16, width: 20, height: 20, borderRadius: 10, backgroundColor: c.accent, flexShrink: 0 }} />
                  <div>
                    <div style={{ fontFamily: SANS, fontSize: 42, fontWeight: 600, color: c.title }}>{it.title}</div>
                    <div style={{ fontFamily: SANS, fontSize: 36, lineHeight: 1.38, color: body, marginTop: 8 }}>{it.text}</div>
                  </div>
                </div>
              ))}
            </div>
          </>
        );
    }
  })();

  return (
    <AbsoluteFill style={{ backgroundColor: c.bg }}>
      <div style={{ position: "absolute", left: PAD, right: PAD, top: 300, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={logoChip(4, 10, 28)}><Symbol width={150} /></div>
        <span style={{ fontFamily: SANS, fontSize: 30, color: c.kicker }}>{handle}</span>
      </div>
      <div style={{ position: "absolute", left: PAD, right: PAD, top: 460, bottom: 380, display: "flex", flexDirection: "column", justifyContent: "center" }}>
        {content}
      </div>
      {highlight && (
        <div style={{ position: "absolute", left: PAD, right: PAD, bottom: 300, display: "flex", alignItems: "center", gap: 16, fontFamily: SANS, fontSize: 28, fontWeight: 500, color: c.kicker }}>
          <span style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: c.dark ? SUPPORT : GRAY }} />
          {highlight}
        </div>
      )}
      <Grain opacity={c.dark ? 0.04 : 0.03} />
    </AbsoluteFill>
  );
};
