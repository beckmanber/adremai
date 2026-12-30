// Estilo "cinético" do Reel (10/11/2026, pedido do fundador: "vídeos nesse nível visual", a partir do vídeo de
// referência em "Adremai Visual/Referência visual Instagram"). Linguagem:
// - manchete no topo, palavra a palavra no tempo da voz: a palavra dita fica forte, as anteriores esmaecem, a
//   palavra-chave fica laranja com brilho;
// - no centro, um "herói" de interface densa e realista (cartões de app, contadores que giram, gráficos que se
//   desenham, ponteiros, tabelas), que reage a cada acontecimento do roteiro;
// - marcações de editor (caixa de seleção com alças), pílulas que estalam, cursor que clica;
// - cenas alternando papel claro com grade e preto com holofote e brilhos;
// - transição por zoom com desfoque e câmera sempre em movimento.
// Marca: laranja #D97757 como único acento, sem preenchimento em degradê (o brilho é sombra/desfoque de cor
// sólida) e sem texto branco sobre laranja (pílulas laranja levam texto preto).
import { Easing, interpolate } from "remotion";
import { clamp, INK, ORANGE, PAPER, SANS, SERIF } from "../reels/kit";
import { lerp, pop, prog, rand } from "../editorial/motion";

export { INK, ORANGE, PAPER, SANS, SERIF, lerp, pop, prog, rand, clamp };

export type Theme = "claro" | "escuro" | "vice";
export type Palette = { bg: string; card: string; border: string; ink: string; sub: string; faint: string; line: string; dim: string; shadow: string };

export const PALETTE: Record<Theme, Palette> = {
  claro: {
    bg: PAPER, card: "#FFFFFF", border: "#ECE7E0", ink: INK, sub: "#8A847C", faint: "#F4F0EB", line: "rgba(10,10,10,0.05)", dim: "#A8A29A",
    shadow: "0 40px 90px rgba(40,24,10,0.12), 0 8px 22px rgba(40,24,10,0.06)",
  },
  escuro: {
    bg: "#0B0B0A", card: "#171615", border: "#2B2826", ink: "#F7F3EF", sub: "#8F8981", faint: "#221F1D", line: "rgba(255,255,255,0.04)", dim: "#6E6862",
    shadow: "0 40px 100px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.03)",
  },
  // Pôr do sol de Vice City (pedido do fundador, Reel de GTA VI, 20/11/2026): roxo profundo, rosa e laranja.
  vice: {
    bg: "#170A2A", card: "#241238", border: "#4B2668", ink: "#FFF1F7", sub: "#C8A2DA", faint: "#2E1646", line: "rgba(255,79,163,0.07)", dim: "#8D6AA2",
    shadow: "0 40px 100px rgba(8,0,20,0.7), 0 0 0 1px rgba(255,79,163,0.08)",
  },
};
export const VICE_PINK = "#FF4FA3";
export const VICE_TEAL = "#3FE0D0";

/** Brilho do laranja (sombra de cor sólida, não degradê). */
export const GLOW = "0 0 26px rgba(217,119,87,0.55), 0 0 64px rgba(217,119,87,0.28)";
export const ORANGE_SOFT = "rgba(217,119,87,0.14)";

export const W = 1080;
export const HERO_X = 80;
export const HERO_W = W - HERO_X * 2;
/** Topo da faixa do herói: abaixo da manchete. */
export const HERO_TOP = 430;

/** Fundo da cena: papel com grade fina, ou preto com holofote, brilho quente e estrelinhas. */
export const Backdrop = ({ theme, u, seed }: { theme: Theme; u: number; seed: string }) => {
  const p = PALETTE[theme];
  if (theme === "claro") {
    return (
      <div style={{ position: "absolute", inset: 0, backgroundColor: p.bg, overflow: "hidden" }}>
        <div style={{
          position: "absolute", inset: -120, translate: `${(u * 6) % 60}px ${(u * 10) % 60}px`,
          backgroundImage: `linear-gradient(${p.line} 2px, transparent 2px), linear-gradient(90deg, ${p.line} 2px, transparent 2px)`, backgroundSize: "60px 60px",
        }} />
        {/* calor atrás do herói: elipse sólida desfocada */}
        <div style={{ position: "absolute", left: 140, top: 640, width: 800, height: 520, borderRadius: "50%", backgroundColor: ORANGE, opacity: 0.07, filter: "blur(120px)" }} />
      </div>
    );
  }
  if (theme === "vice") return <ViceBackdrop u={u} p={p} />;
  const r = rand(`${seed}:estrelas`);
  const stars = Array.from({ length: 9 }, () => ({ x: 60 + r() * 960, y: 380 + r() * 1150, s: 10 + r() * 16, ph: r() * 6.28, sp: 1.2 + r() * 1.6 }));
  return (
    <div style={{ position: "absolute", inset: 0, backgroundColor: p.bg, overflow: "hidden" }}>
      <div style={{
        position: "absolute", inset: -120, translate: `${(u * 6) % 60}px ${(u * 10) % 60}px`,
        backgroundImage: `linear-gradient(${p.line} 2px, transparent 2px), linear-gradient(90deg, ${p.line} 2px, transparent 2px)`, backgroundSize: "60px 60px",
      }} />
      {/* holofote: trapézio claro, sólido e desfocado, vindo do topo */}
      <div style={{ position: "absolute", left: 0, top: -40, width: W, height: 1500, clipPath: "polygon(43% 0%, 57% 0%, 92% 100%, 8% 100%)", backgroundColor: "#FFF4EC", opacity: 0.055 + 0.01 * Math.sin(u * 1.3), filter: "blur(30px)" }} />
      <div style={{ position: "absolute", left: 180, top: 700, width: 720, height: 480, borderRadius: "50%", backgroundColor: ORANGE, opacity: 0.1, filter: "blur(130px)" }} />
      {stars.map((s, i) => {
        const tw = 0.35 + 0.65 * Math.max(0, Math.sin(u * s.sp + s.ph));
        return (
          <svg key={i} width={s.s} height={s.s} viewBox="0 0 10 10" style={{ position: "absolute", left: s.x, top: s.y, opacity: tw * 0.75, rotate: `${u * 20}deg` }}>
            <path d="M5 0 L6 4 L10 5 L6 6 L5 10 L4 6 L0 5 L4 4 Z" fill="#FFF4EC" />
          </svg>
        );
      })}
    </div>
  );
};

/** Caixa de seleção de editor (borda laranja fina e quatro alças), desenhada a partir do centro. */
export const SelectBox = ({ u, at, x, y, w, h, fill = true, radius = 10 }: { u: number; at: number | undefined; x: number; y: number; w: number; h: number; fill?: boolean; radius?: number }) => {
  const k = prog(u, at, 0.4, Easing.out(Easing.cubic));
  if (k <= 0) return null;
  const cw = w * lerp(0.7, 1, k);
  const ch = h * lerp(0.7, 1, k);
  const cx = x + (w - cw) / 2;
  const cy = y + (h - ch) / 2;
  const handle = (hx: number, hy: number, key: string) => (
    <div key={key} style={{ position: "absolute", left: hx - 9, top: hy - 9, width: 18, height: 18, borderRadius: 4, backgroundColor: "white", border: `3px solid ${ORANGE}`, scale: pop(u, (at ?? 0) + 0.12, 10) }} />
  );
  return (
    <div style={{ position: "absolute", left: 0, top: 0, opacity: Math.min(1, k * 1.5), pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: cx, top: cy, width: cw, height: ch, border: `3px solid ${ORANGE}`, borderRadius: radius, backgroundColor: fill ? ORANGE_SOFT : undefined }} />
      {handle(cx, cy, "a")}{handle(cx + cw, cy, "b")}{handle(cx, cy + ch, "c")}{handle(cx + cw, cy + ch, "d")}
    </div>
  );
};

/** Pílula que estala (laranja com texto preto, ou tinta com texto claro). */
export const Pill = ({ u, at, text, tone = "laranja", size = 34, style, icon }: { u: number; at: number | undefined; text: string; tone?: "laranja" | "tinta" | "contorno"; size?: number; style?: React.CSSProperties; icon?: React.ReactNode }) => {
  const k = pop(u, at, 9);
  if (k <= 0) return null;
  const bg = tone === "laranja" ? ORANGE : tone === "tinta" ? INK : "white";
  const color = tone === "tinta" ? "#F7F3EF" : INK;
  return (
    <div style={{
      display: "inline-flex", alignItems: "center", gap: 12, padding: `${size * 0.34}px ${size * 0.7}px`, borderRadius: 999, backgroundColor: bg,
      border: tone === "contorno" ? `3px solid ${ORANGE}` : undefined, boxShadow: tone === "laranja" ? GLOW : "0 10px 24px rgba(0,0,0,0.18)",
      fontFamily: SANS, fontSize: size, fontWeight: 800, color, scale: k, opacity: Math.min(1, k * 2), whiteSpace: "nowrap", ...style,
    }}>{icon}{text}</div>
  );
};

/** Dígito que rola até o valor (contador de odômetro). */
const RollDigit = ({ to, from, p, size, color }: { to: number; from: number; p: number; size: number; color: string }) => {
  const steps = (to - from + 10) % 10 || (p < 1 && to !== from ? 10 : 0);
  const pos = from + steps * p;
  const h = size * 1.1;
  return (
    <span style={{ display: "inline-block", height: h, overflow: "hidden", verticalAlign: "top", width: "0.62em" }}>
      <span style={{ display: "block", translate: `0px ${-((pos % 10) * h)}px` }}>
        {Array.from({ length: 11 }, (_, d) => <span key={d} style={{ display: "block", height: h, lineHeight: `${h}px`, textAlign: "center", color }}>{d % 10}</span>)}
      </span>
    </span>
  );
};

/** Contador: cada dígito rola do valor anterior para o novo; caracteres não numéricos ficam fixos. */
export const Odometer = ({ value, prev, u, at, size, color = INK, weight = 800, font = SANS, d = 0.7 }: { value: string; prev?: string; u: number; at: number | undefined; size: number; color?: string; weight?: number; font?: string; d?: number }) => {
  const p = prog(u, at, d, Easing.out(Easing.cubic));
  const from = (prev ?? value).padStart(value.length, "0");
  return (
    <span style={{ fontFamily: font, fontSize: size, fontWeight: weight, lineHeight: `${size * 1.1}px`, display: "inline-flex", fontVariantNumeric: "tabular-nums", letterSpacing: "-0.02em" }}>
      {value.split("").map((ch, i) => (/\d/.test(ch)
        ? <RollDigit key={i} to={Number(ch)} from={/\d/.test(from[i]) ? Number(from[i]) : 0} p={p} size={size} color={color} />
        : <span key={i} style={{ color }}>{ch}</span>))}
    </span>
  );
};

/** Ícone quadrado de app (laranja com glifo preto, ou tinta com glifo laranja). */
export const AppIcon = ({ glyph, size = 56, tone = "laranja" }: { glyph: string; size?: number; tone?: "laranja" | "tinta" }) => (
  <div style={{
    width: size, height: size, borderRadius: size * 0.28, backgroundColor: tone === "laranja" ? ORANGE : INK, color: tone === "laranja" ? INK : ORANGE,
    display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontWeight: 800, fontSize: size * 0.5, flexShrink: 0,
    boxShadow: tone === "laranja" ? "0 6px 16px rgba(217,119,87,0.35)" : undefined,
  }}>{glyph}</div>
);

/** Marca do Adremai em avatar: "a." em serifa, ponto laranja, selo branco. */
export const AdremaiAvatar = ({ size = 64 }: { size?: number }) => (
  <div style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: "white", border: "2px solid #ECE7E0", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SERIF, fontSize: size * 0.62, color: INK, flexShrink: 0, lineHeight: 1 }}>
    a<span style={{ color: ORANGE }}>.</span>
  </div>
);

/** Ponto "ao vivo" que pulsa. */
export const Live = ({ u, theme, text = "ao vivo" }: { u: number; theme: Theme; text?: string }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 18px", borderRadius: 999, backgroundColor: theme === "claro" ? "#FBEDE7" : "rgba(217,119,87,0.14)", fontFamily: SANS, fontSize: 24, fontWeight: 700, color: ORANGE }}>
    <span style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: ORANGE, opacity: 0.5 + 0.5 * Math.abs(Math.sin(u * 3)) }} />{text}
  </div>
);

/**
 * Cartão de app: cabeçalho com ícone, título e subtítulo; entra com profundidade (sobe, inclina e assenta).
 * Coordenadas absolutas no quadro.
 */
export const AppCard = ({ theme, u, at = 0, x = HERO_X, y, w = HERO_W, h, title, sub, glyph = "a", right, children, accent = false, from = "baixo", pad = 40 }: {
  theme: Theme; u: number; at?: number; x?: number; y: number; w?: number; h?: number; title?: string; sub?: string; glyph?: string; right?: React.ReactNode;
  children?: React.ReactNode; accent?: boolean; from?: "baixo" | "esquerda" | "direita" | "zoom"; pad?: number;
}) => {
  const p = PALETTE[theme];
  const k = pop(u, at, 14);
  const e = Math.min(1, k);
  const dx = from === "esquerda" ? -520 : from === "direita" ? 520 : 0;
  const dy = from === "baixo" ? 260 : 0;
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, perspective: 1600 }}>
      <div style={{
        translate: `${(1 - e) * dx}px ${(1 - e) * dy}px`, rotate: `x ${(1 - e) * (from === "baixo" ? 22 : 0)}deg`, scale: from === "zoom" ? lerp(0.6, 1, k) : lerp(0.9, 1, e),
        opacity: Math.min(1, k * 1.8), filter: e < 1 ? `blur(${(1 - e) * 8}px)` : undefined, transformOrigin: "50% 100%",
      }}>
        <div style={{ boxSizing: "border-box", height: h, borderRadius: 38, backgroundColor: p.card, border: `${accent ? 4 : 2}px solid ${accent ? ORANGE : p.border}`, boxShadow: accent ? `${p.shadow}, ${GLOW}` : p.shadow, overflow: "hidden" }}>
          {title !== undefined && (
            <div style={{ display: "flex", alignItems: "center", gap: 20, padding: `32px ${pad}px 26px` }}>
              <AppIcon glyph={glyph} size={68} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: SANS, fontSize: 40, fontWeight: 800, color: p.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</div>
                {sub && <div style={{ fontFamily: SANS, fontSize: 28, fontWeight: 500, color: p.sub, marginTop: 2 }}>{sub}</div>}
              </div>
              {right}
            </div>
          )}
          <div style={{ padding: title !== undefined ? `6px ${pad}px ${pad}px` : pad, position: "relative" }}>{children}</div>
        </div>
      </div>
    </div>
  );
};

/** Cursor com clique (anel que se expande). Quadros-chave [t, x, y]. */
export const Cursor = ({ u, keys, clicks = [] }: { u: number; keys: [number, number, number][]; clicks?: number[] }) => {
  if (!keys.length || u < keys[0][0] - 0.05) return null;
  let x = keys[0][1];
  let y = keys[0][2];
  for (let i = 1; i < keys.length; i++) {
    const [t0, x0, y0] = keys[i - 1];
    const [t1, x1, y1] = keys[i];
    if (u >= t0) {
      const q = interpolate(u, [t0, t1], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
      x = lerp(x0, x1, q);
      y = lerp(y0, y1, q) - Math.sin(Math.PI * q) * 30;
    }
  }
  const press = clicks.reduce((m, c) => Math.max(m, interpolate(u, [c - 0.08, c, c + 0.12], [0, 1, 0], clamp)), 0);
  const appear = interpolate(u, [keys[0][0] - 0.05, keys[0][0] + 0.2], [0, 1], clamp);
  return (
    <>
      {clicks.map((c, i) => {
        const r = interpolate(u, [c, c + 0.45], [0, 1], clamp);
        return r > 0 && r < 1 ? <div key={i} style={{ position: "absolute", left: x - 70 * r, top: y - 70 * r, width: 140 * r, height: 140 * r, borderRadius: "50%", border: `5px solid ${ORANGE}`, opacity: 1 - r }} /> : null;
      })}
      <svg width={64} height={64} viewBox="0 0 24 24" style={{ position: "absolute", left: x - 8, top: y - 6, opacity: appear, scale: 1 - press * 0.15, filter: "drop-shadow(0 6px 10px rgba(0,0,0,0.3))", zIndex: 50 }}>
        <path d="M5 3 L19 12.5 L12.5 13.6 L9.6 20 Z" fill={INK} stroke="white" strokeWidth={1.4} strokeLinejoin="round" />
      </svg>
    </>
  );
};

/** Check desenhado dentro de um círculo. */
export const CheckDot = ({ u, at, size = 48, theme }: { u: number; at: number | undefined; size?: number; theme: Theme }) => {
  const k = prog(u, at, 0.3);
  const s = pop(u, at, 10);
  const on = k > 0;
  return (
    <div style={{ width: size, height: size, borderRadius: size / 2, flexShrink: 0, backgroundColor: on ? ORANGE : "transparent", border: `3px solid ${on ? ORANGE : PALETTE[theme].border}`, display: "flex", alignItems: "center", justifyContent: "center", scale: on ? 0.85 + 0.15 * Math.min(1.2, s) : 1 }}>
      <svg width={size * 0.6} height={size * 0.6} viewBox="0 0 34 34"><path d="M 7 18 L 14 25 L 27 10" fill="none" stroke={INK} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={40} strokeDashoffset={40 * (1 - k)} /></svg>
    </div>
  );
};

/** Notificação (cartão escuro no claro, claro no escuro) que desce e assenta. */
export const Notice = ({ theme, u, at, title, text, y, glyph = "a" }: { theme: Theme; u: number; at: number | undefined; title: string; text: string; y: number; glyph?: string }) => {
  if (at === undefined || u < at) return null;
  const k = pop(u, at, 12);
  const dark = theme === "claro";
  return (
    <div style={{ position: "absolute", left: HERO_X + 30, right: HERO_X + 30, top: y, translate: `0px ${(1 - Math.min(1, k)) * -140}px`, opacity: Math.min(1, k * 1.8), scale: lerp(0.9, 1, Math.min(1, k)) }}>
      <div style={{ display: "flex", gap: 24, alignItems: "center", padding: "28px 34px", borderRadius: 34, backgroundColor: dark ? INK : "#F7F3EF", boxShadow: "0 30px 70px rgba(0,0,0,0.25)" }}>
        <AppIcon glyph={glyph} size={64} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: SANS, fontSize: 26, fontWeight: 800, color: ORANGE, letterSpacing: "0.08em", textTransform: "uppercase" }}>{title}</div>
          <div style={{ fontFamily: SANS, fontSize: 36, lineHeight: 1.3, fontWeight: 600, color: dark ? "#F7F3EF" : INK, marginTop: 4 }}>{text}</div>
        </div>
      </div>
    </div>
  );
};

/** Faíscas que saem de um ponto (curtida, acerto). */
export const Burst = ({ u, at, x, y, color = ORANGE, n = 10, r = 110 }: { u: number; at: number | undefined; x: number; y: number; color?: string; n?: number; r?: number }) => {
  const k = prog(u, at, 0.6, Easing.out(Easing.cubic));
  if (k <= 0 || k >= 1) return null;
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        const d = r * k;
        return <div key={i} style={{ position: "absolute", left: x + Math.cos(a) * d - 6, top: y + Math.sin(a) * d - 6, width: 12 * (1 - k) + 2, height: 12 * (1 - k) + 2, borderRadius: 8, backgroundColor: color, opacity: 1 - k }} />;
      })}
    </>
  );
};

/** Quebra um texto em linhas de até `max` caracteres (por palavras). */
export function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (cur && (cur + " " + w).length > max) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out;
}

/** Fundo "vice": céu roxo, sol listrado (rosa e laranja sólidos, desfoque para o brilho), mar com reflexo e palmeiras. */
const ViceBackdrop = ({ u, p }: { u: number; p: Palette }) => {
  const sunY = 1180 + 6 * Math.sin(u * 0.6);
  return (
    <div style={{ position: "absolute", inset: 0, backgroundColor: p.bg, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: -200, top: 120, width: 1480, height: 900, borderRadius: "50%", backgroundColor: "#7A1E8F", opacity: 0.35, filter: "blur(160px)" }} />
      <div style={{ position: "absolute", left: 140, top: sunY - 420, width: 800, height: 700, borderRadius: "50%", backgroundColor: VICE_PINK, opacity: 0.28, filter: "blur(140px)" }} />
      <svg width={W} height={1920} style={{ position: "absolute", left: 0, top: 0 }}>
        <defs><clipPath id="sol"><circle cx={540} cy={sunY} r={300} /></clipPath></defs>
        <g clipPath="url(#sol)" opacity={0.55}>
          <rect x={0} y={sunY - 300} width={W} height={200} fill="#FFB347" />
          <rect x={0} y={sunY - 100} width={W} height={130} fill="#FF7A59" />
          <rect x={0} y={sunY + 30} width={W} height={300} fill={VICE_PINK} />
          {Array.from({ length: 7 }, (_, i) => <rect key={i} x={0} y={sunY - 40 + i * 44 + ((u * 18) % 44)} width={W} height={6 + i * 2.2} fill={p.bg} />)}
        </g>
        <rect x={0} y={sunY + 150} width={W} height={1920} fill="#12071F" opacity={0.9} />
        {Array.from({ length: 9 }, (_, i) => <rect key={i} x={540 - (260 - i * 26) + 8 * Math.sin(u * 2 + i)} y={sunY + 175 + i * 30} width={(260 - i * 26) * 2} height={5} rx={3} fill={i % 2 ? "#FF7A59" : VICE_PINK} opacity={0.45 - i * 0.04} />)}
        <Palm x={70} base={sunY + 160} h={560} flip={false} u={u} />
        <Palm x={1010} base={sunY + 160} h={480} flip u={u} />
      </svg>
      <div style={{ position: "absolute", inset: -120, translate: `${(u * 6) % 60}px ${(u * 10) % 60}px`,
        backgroundImage: `linear-gradient(${p.line} 2px, transparent 2px), linear-gradient(90deg, ${p.line} 2px, transparent 2px)`, backgroundSize: "60px 60px" }} />
      <div style={{ position: "absolute", left: 260, top: 1500, width: 560, height: 260, borderRadius: "50%", backgroundColor: VICE_TEAL, opacity: 0.08, filter: "blur(110px)" }} />
    </div>
  );
};

/** Palmeira em silhueta (tronco curvo e folhas), balançando de leve. */
const Palm = ({ x, base, h, flip, u }: { x: number; base: number; h: number; flip: boolean; u: number }) => {
  const s = flip ? -1 : 1;
  const top = { x: x + s * 60, y: base - h };
  const sway = 4 * Math.sin(u * 0.9 + x);
  const leaves = [-150, -120, -70, -30, 10, 40];
  return (
    <g fill="#0A0414" stroke="#0A0414" opacity={0.95}>
      <path d={`M ${x - 14} ${base} Q ${x + s * 10} ${base - h * 0.55} ${top.x} ${top.y} L ${top.x + 10} ${top.y + 6} Q ${x + s * 30} ${base - h * 0.5} ${x + 16} ${base} Z`} />
      <g transform={`rotate(${sway} ${top.x} ${top.y})`}>
        {leaves.map((a, i) => {
          const r = (a * Math.PI) / 180;
          const L = 190 + (i % 2) * 40;
          const ex = top.x + Math.cos(r) * L, ey = top.y + Math.sin(r) * L * 0.6 + 70;
          const cx = top.x + Math.cos(r) * L * 0.5, cy = top.y + Math.sin(r) * L * 0.6 - 40;
          return <path key={i} d={`M ${top.x} ${top.y} Q ${cx} ${cy} ${ex} ${ey} Q ${cx} ${cy + 26} ${top.x} ${top.y + 8} Z`} />;
        })}
      </g>
    </g>
  );
};
