// Peças do vídeo longo no estilo das referências do canal do Claude (fundador, 01/12/2026): o painel do Adremai em
// tela cheia, cursor com nome agindo dentro dele e cartões de título serifados digitados. Movimento vem do conteúdo;
// a câmera só se move com intenção (nada de balanço).
import type React from "react";
import { Easing } from "remotion";
import { OfficialLogotype, OfficialSymbol } from "../../../editorial/marks";
import { lerp, pop, prog, track, Typing } from "../../kit";
import { C, MONO, SANS, SERIF } from "../../theme";
import { NUVIO, NuvioMark } from "../nuvio";

export const ease = Easing.inOut(Easing.cubic);

/** Elemento que entra no tempo `t` (s do capítulo) e, opcionalmente, sai em `out`. Entrada curta e sem exagero. */
export const At = ({ u, t, out, from = "up", style, children }: { u: number; t: number; out?: number; from?: "up" | "fade" | "zoom" | "left" | "right"; style?: React.CSSProperties; children: React.ReactNode }) => {
  if (u < t - 0.02) return null;
  const k = prog(u, t, 0.45, Easing.out(Easing.cubic));
  const e = out === undefined ? 0 : prog(u, out, 0.35, Easing.in(Easing.cubic));
  if (e >= 1) return null;
  const d = 1 - k;
  const dx = from === "left" ? -40 * d : from === "right" ? 40 * d : 0;
  const dy = from === "up" ? 24 * d : 0;
  const sc = from === "zoom" ? lerp(0.92, 1, k) : 1;
  return <div style={{ position: "absolute", opacity: k * (1 - e), transform: `translate(${dx}px, ${dy}px) scale(${sc})`, ...style }}>{children}</div>;
};

/** Aparece suavemente (opacidade) a partir de `t`. */
export const fade = (u: number, t: number, d = 0.35) => prog(u, t, d);

/** Cursor com etiqueta de nome (como os cursores de colaboração das referências). */
export const NameCursor = ({ u, path, clicks = [], name, tone = "ink", out }: { u: number; path: [number, number, number][]; clicks?: number[]; name: string; tone?: "ink" | "ember"; out?: number }) => {
  if (u < path[0][0] - 0.4 || (out !== undefined && u > out + 0.3)) return null;
  const gone = out === undefined ? 0 : prog(u, out, 0.3);
  const x = track(u, path.map((p) => [p[0], p[1]] as [number, number]), ease);
  const y = track(u, path.map((p) => [p[0], p[2]] as [number, number]), ease);
  const press = clicks.some((c) => u >= c && u < c + 0.16);
  const bg = tone === "ember" ? C.ember : C.ink;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, translate: `${x}px ${y}px`, opacity: prog(u, path[0][0] - 0.4, 0.3) * (1 - gone), zIndex: 60 }}>
      {clicks.map((c) => {
        const k = prog(u, c, 0.5);
        return u < c || k >= 1 ? null : <div key={c} style={{ position: "absolute", left: -22, top: -22, width: 44, height: 44, borderRadius: 99, border: `3px solid ${bg}`, scale: lerp(0.3, 1.4, k), opacity: 1 - k }} />;
      })}
      <svg width={30} height={36} viewBox="0 0 17 20" style={{ scale: press ? 0.86 : 1, transformOrigin: "0 0", filter: "drop-shadow(0 3px 6px rgba(0,0,0,0.25))" }}>
        <path d="M1 1 L1 15.5 L4.8 12 L7.6 18.4 L10.2 17.2 L7.5 11 L12.6 11 Z" fill={bg} stroke="#fff" strokeWidth={1.3} strokeLinejoin="round" />
      </svg>
      <span style={{ position: "absolute", left: 24, top: 30, padding: "4px 10px", borderRadius: 7, backgroundColor: bg, color: "#fff", fontFamily: SANS, fontSize: 17, fontWeight: 650, whiteSpace: "nowrap" }}>{name}</span>
    </div>
  );
};

/** Fundo de papel com grade bem leve (cartões de título das referências). */
export const GridPaper = ({ children, dark = false }: { children?: React.ReactNode; dark?: boolean }) => (
  <div style={{ position: "absolute", inset: 0, backgroundColor: dark ? C.dark : C.paper, backgroundImage: `linear-gradient(${dark ? "rgba(255,255,255,0.035)" : "rgba(25,27,24,0.035)"} 1px, transparent 1px), linear-gradient(90deg, ${dark ? "rgba(255,255,255,0.035)" : "rgba(25,27,24,0.035)"} 1px, transparent 1px)`, backgroundSize: "64px 64px" }}>
    {children}
  </div>
);

/**
 * Cartão de título: o texto é digitado em serifa, com cursor ember e a etiqueta "Adremai" ao lado (estilo das
 * referências). Sai subindo e encolhendo em `out`.
 */
export const TitleCard = ({ u, text, at = 0.15, out, dark = false }: { u: number; text: string; at?: number; out: number; dark?: boolean }) => {
  const e = prog(u, out, 0.6, ease);
  if (e >= 1) return null;
  const cps = Math.max(18, text.length / 1.1);
  const done = at + text.length / cps;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, top: 430, display: "flex", justifyContent: "center", opacity: 1 - e, transform: `translateY(${-140 * e}px) scale(${1 - 0.2 * e})` }}>
      <div style={{ position: "relative", fontFamily: SERIF, fontSize: 96, color: dark ? C.onDark : C.ink, letterSpacing: "-0.02em", lineHeight: 1.1 }}>
        <Typing text={text} u={u} at={at} cps={cps} />
        <span style={{ position: "absolute", right: -130, top: -34, padding: "5px 12px", borderRadius: 8, backgroundColor: C.ember, color: "#fff", fontFamily: SANS, fontSize: 20, fontWeight: 650, opacity: fade(u, at, 0.2) * (1 - prog(u, done + 0.3, 0.3)) }}>Adremai</span>
      </div>
    </div>
  );
};

export type Nav = "agora" | "negocio" | "site" | "tarefas" | "documentos" | "rotinas" | "twitter" | "email" | "anuncios" | "empresas" | "nova";
const NAV: [Nav, string][] = [
  ["agora", "Agora"],
  ["negocio", "O negócio"],
  ["site", "Site"],
  ["tarefas", "Tarefas"],
  ["documentos", "Documentos"],
  ["rotinas", "Rotinas"],
  ["twitter", "Twitter"],
  ["email", "E-mail"],
  ["anuncios", "Anúncios"],
];

/** Geometria da janela do app: posição no plano e da área principal (para cursores e câmera). */
export const APP = { x: 70, y: 60, w: 1780, h: 900, side: 300, top: 56 } as const;
export const MAIN = { x: APP.x + APP.side, y: APP.y + APP.top, w: APP.w - APP.side, h: APP.h - APP.top } as const;
/** Centro do item `n` da barra lateral, no plano (para o cursor clicar). */
export const navPoint = (n: Nav) => ({ x: APP.x + 110, y: APP.y + APP.top + 180 + NAV.findIndex((x) => x[0] === n) * 56 + 26 });

/**
 * Janela do Adremai: barra do navegador, barra lateral (empresa, seções) e área principal. `company` vazio mostra o
 * estado antes de existir empresa. `dark` vira o tema escuro (turno da noite).
 */
export const AppWindow = ({ nav, company = "Nuvio", url = "adremai.com/empresas/nuvio", dark = 0, children, extraSide }: { nav?: Nav; company?: string | null; url?: string; dark?: number; children?: React.ReactNode; extraSide?: React.ReactNode }) => {
  const mix = (a: string, b: string) => (dark >= 0.5 ? b : a);
  const bg = mix("#fff", C.darkRaised);
  const side = mix(C.paper, "#171814");
  const line = mix(C.line, C.darkLine);
  const ink = mix(C.ink, C.onDark);
  const muted = mix(C.muted, C.onDarkMuted);
  return (
    <div style={{ position: "absolute", left: APP.x, top: APP.y, width: APP.w, height: APP.h, borderRadius: 22, overflow: "hidden", backgroundColor: bg, border: `2px solid ${line}`, boxShadow: "0 40px 100px rgba(25,27,24,0.14)", fontFamily: SANS, color: ink }}>
      <div style={{ height: APP.top, display: "flex", alignItems: "center", gap: 10, padding: "0 22px", backgroundColor: side, borderBottom: `2px solid ${line}` }}>
        {[0, 1, 2].map((i) => <span key={i} style={{ width: 14, height: 14, borderRadius: 9, backgroundColor: i === 0 ? C.ember : line }} />)}
        <div style={{ margin: "0 auto", width: 560, height: 34, borderRadius: 9, backgroundColor: bg, border: `2px solid ${line}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 17, color: muted }}>{url}</div>
      </div>
      <div style={{ position: "absolute", left: 0, top: APP.top, bottom: 0, width: APP.side, backgroundColor: side, borderRight: `2px solid ${line}`, padding: "26px 22px" }}>
        <div style={{ height: 52, display: "flex", alignItems: "center", backgroundColor: dark >= 0.5 ? "transparent" : "transparent" }}>
          {dark >= 0.5 ? <span style={{ fontFamily: SERIF, fontSize: 38, color: C.onDark }}>adremai<span style={{ color: C.ember }}>.</span></span> : <OfficialLogotype width={170} />}
        </div>
        {company ? (
          <div style={{ marginTop: 26, display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 12, backgroundColor: bg, border: `2px solid ${line}` }}>
            <NuvioMark size={36} />
            <span style={{ fontSize: 22, fontWeight: 700 }}>{company}</span>
          </div>
        ) : (
          <div style={{ marginTop: 26, padding: "12px 14px", borderRadius: 12, border: `2px dashed ${line}`, fontSize: 20, color: muted }}>Suas empresas</div>
        )}
        {company ? (
          <div style={{ marginTop: 22 }}>
            {NAV.map(([k, label]) => {
              const on = k === nav;
              return <div key={k} style={{ height: 50, marginTop: 6, display: "flex", alignItems: "center", padding: "0 14px", borderRadius: 10, fontSize: 21, fontWeight: on ? 700 : 500, color: on ? ink : muted, backgroundColor: on ? mix(C.emberTint, "#2a2620") : "transparent" }}>{on ? <span style={{ width: 6, height: 22, borderRadius: 9, backgroundColor: C.ember, marginRight: 12, marginLeft: -6 }} /> : null}{label}</div>;
            })}
          </div>
        ) : null}
        {extraSide}
      </div>
      <div style={{ position: "absolute", left: APP.side, top: APP.top, right: 0, bottom: 0, overflow: "hidden" }}>{children}</div>
    </div>
  );
};

/** Cabeçalho de página dentro da área principal. */
export const PageHead = ({ title, sub, right, dark = false }: { title: string; sub?: string; right?: React.ReactNode; dark?: boolean }) => (
  <div style={{ position: "absolute", left: 48, right: 48, top: 36, display: "flex", alignItems: "flex-end", gap: 20 }}>
    <div>
      <div style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.04em", color: dark ? C.onDark : C.ink }}>{title}</div>
      {sub ? <div style={{ fontSize: 21, color: dark ? C.onDarkMuted : C.muted, marginTop: 4 }}>{sub}</div> : null}
    </div>
    <div style={{ marginLeft: "auto" }}>{right}</div>
  </div>
);

export const Box = ({ children, style, dark = false }: { children?: React.ReactNode; style?: React.CSSProperties; dark?: boolean }) => (
  <div style={{ borderRadius: 18, backgroundColor: dark ? "#22231e" : "#fff", border: `2px solid ${dark ? C.darkLine : C.line}`, padding: 24, ...style }}>{children}</div>
);

export const Label = ({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) => (
  <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: dark ? C.onDarkMuted : C.muted }}>{children}</div>
);

/** Selo pequeno dentro da interface (sempre preso a uma linha ou cartão). */
export const Tag = ({ children, tone = "olive", size = 17 }: { children: React.ReactNode; tone?: "olive" | "ember" | "amber" | "muted" | "dark"; size?: number }) => {
  const t = { olive: [C.oliveTint, C.olive], ember: [C.emberTint, C.emberStrong], amber: ["#fff3d6", "#7a5200"], muted: [C.sunken, C.inkSoft], dark: [C.ink, C.onDark] }[tone];
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: `${size * 0.25}px ${size * 0.6}px`, borderRadius: 99, backgroundColor: t[0], color: t[1], fontSize: size, fontWeight: 700, whiteSpace: "nowrap" }}>{children}</span>;
};

export const Check = ({ on, size = 30, dark = false }: { on: boolean; size?: number; dark?: boolean }) => (
  <span style={{ width: size, height: size, borderRadius: 99, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", backgroundColor: on ? C.olive : "transparent", border: `2.5px solid ${on ? C.olive : dark ? C.darkLine : C.lineStrong}`, color: "#fff", fontSize: size * 0.5, fontWeight: 800 }}>{on ? "✓" : ""}</span>
);

/** Símbolo do Adremai num círculo (avatar). */
export const AdremaiAvatar = ({ size = 40 }: { size?: number }) => (
  <span style={{ width: size, height: size, borderRadius: 99, overflow: "hidden", backgroundColor: "#121310", border: `2px solid ${C.ember}`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><OfficialSymbol width={size * 1.15} /></span>
);

/** Balão de conversa: do fundador (direita) ou do Adremai (esquerda, com avatar). */
export const Bubble = ({ who, children, size = 24 }: { who: "voce" | "adremai"; children: React.ReactNode; size?: number }) =>
  who === "voce" ? (
    <div style={{ alignSelf: "flex-end", maxWidth: 520, padding: "14px 20px", borderRadius: "20px 20px 6px 20px", backgroundColor: C.emberTint, border: "2px solid #f0cdbd", fontSize: size, fontWeight: 550, lineHeight: 1.35 }}>{children}</div>
  ) : (
    <div style={{ alignSelf: "flex-start", display: "flex", gap: 12, maxWidth: 620 }}>
      <AdremaiAvatar size={40} />
      <div style={{ padding: "14px 20px", borderRadius: "20px 20px 20px 6px", backgroundColor: "#fff", border: `2px solid ${C.line}`, fontSize: size, fontWeight: 500, lineHeight: 1.35 }}>{children}</div>
    </div>
  );

/** Barra que enche de 0 a `to` (0–1). */
export const Bar = ({ u, at, to, d = 1, color = C.ember, h = 14, dark = false }: { u: number; at: number; to: number; d?: number; color?: string; h?: number; dark?: boolean }) => (
  <div style={{ height: h, borderRadius: 99, backgroundColor: dark ? C.darkLine : C.sunken, overflow: "hidden" }}><div style={{ width: `${to * 100 * prog(u, at, d, Easing.out(Easing.cubic))}%`, height: "100%", backgroundColor: color, borderRadius: 99 }} /></div>
);

/** Rolagem suave (keys [tempo, deslocamento]) para conteúdo dentro de uma tela. */
export const scroll = (u: number, keys: [number, number][]) => track(u, keys, ease);

export { NUVIO, NuvioMark, pop };
