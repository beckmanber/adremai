// Visual "referencia" dos Reels (fundador, 04/12/2026: "vamos fazer os reels nesse estilo também"): a mesma
// linguagem do vídeo longo do YouTube, inspirada nas referências do canal do Claude
// (`Adremai Visual/Referência Visual YT/`), na vertical. Desde 06/12/2026 na identidade v2: sobre a Noite, com o Papel
// só nos cartões de demonstração, Amanhecer como acento e Feito para o que foi entregue.
// - Interface limpa e legível (janelas de app, cartões, tabelas), grande no quadro.
// - Cursores com nome ("Você", "Adremai") que clicam, apontam e digitam.
// - Serifa digitada com cursor laranja; destaque que acende atrás da palavra.
// - Papel com grade parada; câmera que avança devagar num sentido só (nunca balança, nunca dá "soco").
// - Transição calma: a cena sai sumindo e a próxima sobe de leve (sem zoom com desfoque).
import type React from "react";
import { Easing } from "remotion";
import { INK, ORANGE, PAPER, SANS, SERIF } from "../reels/kit";
import { lerp, pop, prog } from "../editorial/motion";

export { INK, ORANGE, PAPER, SANS, SERIF, lerp, pop, prog };

export type RefTheme = "claro" | "escuro";
export const RP = {
  claro: { bg: PAPER, card: "#FBFAF4", bar: "#EFECE0", border: "#DDD8C6", ink: "#1C1A16", sub: "#5C574C", faint: "#F3EEE9", grid: "rgba(10,10,10,0.045)", shadow: "0 40px 90px rgba(40,24,10,0.12), 0 8px 22px rgba(40,24,10,0.05)" },
  // Identidade v2 (ADR 0037): Noite, Madrugada, Trilho, Papel e Sálvia.
  escuro: { bg: "#121310", card: "#1E1B18", bar: "#26221D", border: "#3A352E", ink: "#F5F3E9", sub: "#C6C7BB", faint: "#26221D", grid: "rgba(245,243,233,0.035)", shadow: "0 40px 100px rgba(0,0,0,0.6)" },
} as const;
export const SOFT = "rgba(217,119,87,0.16)";
/** Feito (v2): só para o estado entregue / no ar. */
export const OLIVE = "#7A8B6F";
export const OLIVE_SOFT = "rgba(122,139,111,0.16)";
export const AMBER = "#B7791F";
export const ease = Easing.inOut(Easing.cubic);

/** Faixa útil do herói (acima da legenda de baixo e longe dos botões do Instagram). */
export const X0 = 80;
export const WW = 920;
export const TOP = 250;
export const BOTTOM = 1450;

/** Papel com grade parada (como os cartões de título das referências). */
export const RefBackdrop = ({ theme }: { theme: RefTheme }) => {
  const p = RP[theme];
  return <div style={{ position: "absolute", inset: 0, backgroundColor: p.bg, backgroundImage: `linear-gradient(${p.grid} 2px, transparent 2px), linear-gradient(90deg, ${p.grid} 2px, transparent 2px)`, backgroundSize: "72px 72px" }} />;
};

/** Entrada curta (fade + subida) a partir de `t`; saída opcional em `out`. */
export const In = ({ u, t, out, dy = 28, style, children }: { u: number; t: number | undefined; out?: number; dy?: number; style?: React.CSSProperties; children: React.ReactNode }) => {
  if (t === undefined || u < t - 0.02) return null;
  const k = prog(u, t, 0.45, Easing.out(Easing.cubic));
  const e = out === undefined ? 0 : prog(u, out, 0.35, Easing.in(Easing.cubic));
  if (e >= 1) return null;
  return <div style={{ position: "absolute", opacity: k * (1 - e), transform: `translateY(${(1 - k) * dy}px)`, ...style }}>{children}</div>;
};

/** Texto digitado; o cursor laranja pisca enquanto `caret`. */
export const Typed = ({ text, u, at, cps, caret = true }: { text: string; u: number; at: number | undefined; cps?: number; caret?: boolean }) => {
  if (at === undefined) return null;
  const speed = cps ?? Math.max(20, text.length / 0.9);
  const n = Math.max(0, Math.min(text.length, Math.floor((u - at) * speed)));
  const typing = u >= at && n < text.length;
  const blink = Math.floor(u * 2.2) % 2 === 0;
  return (
    <>
      {text.slice(0, n)}
      {caret && u >= at - 0.3 && (typing || blink) ? <span style={{ display: "inline-block", width: "0.07em", height: "0.95em", marginLeft: "0.03em", verticalAlign: "-0.1em", backgroundColor: ORANGE }} /> : null}
    </>
  );
};
export const typedDone = (text: string, at: number, cps?: number) => at + text.length / (cps ?? Math.max(20, text.length / 0.9));

/** Etiqueta de nome (como as do cursor de colaboração). */
export const NameTag = ({ name, tone = "laranja", size = 24 }: { name: string; tone?: "laranja" | "tinta"; size?: number }) => (
  <span style={{ display: "inline-block", padding: `${size * 0.22}px ${size * 0.5}px`, borderRadius: size * 0.35, backgroundColor: tone === "laranja" ? ORANGE : INK, color: tone === "laranja" ? INK : "#fff", fontFamily: SANS, fontSize: size, fontWeight: 700, whiteSpace: "nowrap" }}>{name}</span>
);

/** Cursor com nome: percorre pontos [tempo, x, y] com movimento suave; anel no clique. */
export const NameCursor = ({ u, path, clicks = [], name, tone = "laranja", out }: { u: number; path: [number, number, number][]; clicks?: number[]; name: string; tone?: "laranja" | "tinta"; out?: number }) => {
  const pts = path.filter((p) => Number.isFinite(p[0]));
  if (!pts.length || u < pts[0][0] - 0.4 || (out !== undefined && u > out + 0.35)) return null;
  const at = (i: 1 | 2) => {
    if (u <= pts[0][0]) return pts[0][i];
    for (let k = 1; k < pts.length; k++) if (u <= pts[k][0]) return lerp(pts[k - 1][i], pts[k][i], ease((u - pts[k - 1][0]) / Math.max(0.01, pts[k][0] - pts[k - 1][0])));
    return pts[pts.length - 1][i];
  };
  const gone = out === undefined ? 0 : prog(u, out, 0.3);
  const press = clicks.some((c) => u >= c && u < c + 0.16);
  const fill = tone === "laranja" ? ORANGE : INK;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, translate: `${at(1)}px ${at(2)}px`, opacity: prog(u, pts[0][0] - 0.4, 0.3) * (1 - gone), zIndex: 50 }}>
      {clicks.map((c) => {
        const k = prog(u, c, 0.5);
        return u < c || k >= 1 ? null : <div key={c} style={{ position: "absolute", left: -30, top: -30, width: 60, height: 60, borderRadius: 99, border: `4px solid ${fill}`, scale: lerp(0.3, 1.4, k), opacity: 1 - k }} />;
      })}
      <svg width={44} height={52} viewBox="0 0 17 20" style={{ scale: press ? 0.86 : 1, transformOrigin: "0 0", filter: "drop-shadow(0 4px 8px rgba(0,0,0,0.25))" }}>
        <path d="M1 1 L1 15.5 L4.8 12 L7.6 18.4 L10.2 17.2 L7.5 11 L12.6 11 Z" fill={fill} stroke="#fff" strokeWidth={1.3} strokeLinejoin="round" />
      </svg>
      <span style={{ position: "absolute", left: 36, top: 44 }}><NameTag name={name} tone={tone} /></span>
    </div>
  );
};

/** Janela de app: barra com os três pontos e o título; corpo livre. */
export const Win = ({ theme, title, right, w = WW, h, children, style }: { theme: RefTheme; title?: string; right?: React.ReactNode; w?: number; h?: number; children: React.ReactNode; style?: React.CSSProperties }) => {
  const p = RP[theme];
  return (
    <div style={{ width: w, height: h, borderRadius: 34, overflow: "hidden", backgroundColor: p.card, border: `2px solid ${p.border}`, boxShadow: p.shadow, fontFamily: SANS, color: p.ink, ...style }}>
      <div style={{ height: 78, display: "flex", alignItems: "center", gap: 12, padding: "0 30px", backgroundColor: p.bar, borderBottom: `2px solid ${p.border}` }}>
        {[0, 1, 2].map((i) => <span key={i} style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: i === 0 ? ORANGE : p.border }} />)}
        {title ? <span style={{ marginLeft: 18, fontSize: 28, fontWeight: 700, color: p.sub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</span> : null}
        <span style={{ marginLeft: "auto" }}>{right}</span>
      </div>
      <div style={{ position: "relative" }}>{children}</div>
    </div>
  );
};

export const Tag = ({ children, tone = "laranja", size = 26, theme = "claro" }: { children: React.ReactNode; tone?: "laranja" | "oliva" | "ambar" | "neutro"; size?: number; theme?: RefTheme }) => {
  const t = { laranja: [SOFT, theme === "claro" ? "#9A4A31" : ORANGE], oliva: [OLIVE_SOFT, theme === "claro" ? OLIVE : "#9DBB84"], ambar: ["rgba(183,121,31,0.15)", theme === "claro" ? "#8A5A12" : "#E2B36A"], neutro: [RP[theme].faint, RP[theme].sub] }[tone];
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: `${size * 0.28}px ${size * 0.62}px`, borderRadius: 99, backgroundColor: t[0], color: t[1], fontFamily: SANS, fontSize: size, fontWeight: 700, whiteSpace: "nowrap" }}>{children}</span>;
};

export const Check = ({ on, size = 46, theme = "claro", tone = "oliva" }: { on: boolean; size?: number; theme?: RefTheme; tone?: "oliva" | "laranja" }) => {
  const c = tone === "laranja" ? ORANGE : OLIVE;
  return <span style={{ width: size, height: size, borderRadius: 99, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", backgroundColor: on ? c : "transparent", border: `3px solid ${on ? c : RP[theme].border}`, color: "#fff", fontSize: size * 0.5, fontWeight: 800 }}>{on ? "✓" : ""}</span>;
};

/**
 * Texto com destaque: a palavra (ou trecho) da ênfase ganha um fundo laranja suave que acende em `at`
 * (o marca-texto das referências). Sem ênfase, o texto sai inteiro.
 */
export const Lit = ({ text, enfase, u, at }: { text: string; enfase?: string; u: number; at: number | undefined }) => {
  if (!enfase) return <>{text}</>;
  const i = text.toLowerCase().indexOf(enfase.toLowerCase());
  if (i < 0) return <>{text}</>;
  const k = prog(u, at, 0.4, ease);
  return (
    <>
      {text.slice(0, i)}
      <span style={{ backgroundColor: `rgba(217,119,87,${0.22 * k})`, borderRadius: 10, boxShadow: `0 0 0 ${6 * k}px rgba(217,119,87,${0.22 * k})` }}>{text.slice(i, i + enfase.length)}</span>
      {text.slice(i + enfase.length)}
    </>
  );
};

/** Ponto final em laranja (marca). */
export const Dot = ({ text }: { text: string }) => (/\.$/.test(text) ? <>{text.slice(0, -1)}<span style={{ color: ORANGE }}>.</span></> : <>{text}</>);

/** Maior corpo em que o texto cabe em `lines` linhas na largura dada (estimativa por caractere). */
export const fitTo = (text: string, width: number, lines: number, max: number, serif = true) => {
  const em = serif ? 0.47 : 0.53;
  const perLine = Math.ceil(text.length / lines) + 2;
  return Math.max(40, Math.min(max, Math.floor(width / (perLine * em))));
};
