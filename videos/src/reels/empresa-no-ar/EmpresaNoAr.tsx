// Reel "Em 20 minutos, a empresa no ar" (08/12/2026), no padrão editorial cinético
// (docs/growth/instagram/REELS-EDITORIAL-CINETICO.md). Roteiro aprovado pelo fundador: só resultado, nada de
// funcionamento. Um fio só: o ponto Amanhecer nasce na régua da ideia, desce o trilho das entregas do painel,
// marca cada e-mail da prospecção, aponta a próxima tarefa, corre o trilho do "ele segue trabalhando" e pousa no
// ponto do wordmark oficial. Pedaços do painel são desenhados em motion (sem filmagem), na identidade v2.
// Cores: Noite, Papel, Amanhecer (escasso), Pêssego (itálico dos títulos sobre a Noite), Madrugada e Trilho
// (superfícies do painel), Sálvia (texto secundário) e Feito (só "entregue / no ar / enviado").
// O áudio (voz, trilha, efeitos) vem pronto de videos/scripts/reels/empresa-no-ar/audio.mjs.
import { useEffect, useState } from "react";
import { AbsoluteFill, Audio, continueRender, delayRender, Easing, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import TL from "./timeline.json";

export const ENA_FPS = 30;
export const ENA_FRAMES = Math.round(TL.duration * ENA_FPS);

const NOITE = "#121310";
const MADRUGADA = "#1E1B18";
const PAPEL = "#F5F3E9";
const SALVIA = "#C6C7BB";
const AMANHECER = "#D97757";
const PESSEGO = "#EDAA92";
const TRILHO = "#3A352E";
const FEITO = "#7A8B6F";
const W = 1080;
const H = 1920;
const M = 72;

const SERIF = "ENA Fraunces";
const SERIF_I = "ENA Fraunces Italic";
const SANS = "ENA Instrument Sans";
const MONO = "ENA Plex Mono";
const C = TL.cues;

// Trocas de fundo (derivadas da fala).
const P0 = C.vinte - 0.35; // o Papel abre a partir da régua da ideia
const N1 = C.depois - 0.45; // a Noite sobe para a prospecção
const T4 = C.amanha - 0.4; // próxima tarefa
const P2 = C.dia - 0.4; // o Papel volta: "você segue o seu dia"
const N3 = C.fecho - 0.35; // a Noite sobe para o fecho

function useFontes(): boolean {
  const [handle] = useState(() => delayRender("fontes do Reel empresa no ar"));
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const faces = [
      new FontFace(SERIF, `url(${staticFile("fonts/fraunces-400-opsz100.ttf")})`, { weight: "400" }),
      new FontFace(SERIF_I, `url(${staticFile("fonts/fraunces-italic.woff2")})`, { weight: "100 900", style: "italic" }),
      new FontFace(SANS, `url(${staticFile("fonts/instrument-sans-normal.woff2")})`, { weight: "100 900" }),
      new FontFace(MONO, `url(${staticFile("fonts/ibm-plex-mono-400.woff2")})`, { weight: "400" }),
    ];
    Promise.all(faces.map((f) => f.load()))
      .then((loaded) => { loaded.forEach((f) => document.fonts.add(f)); setOk(true); })
      .catch((e) => console.error(e))
      .finally(() => continueRender(handle));
  }, [handle]);
  return ok;
}

// ---------- tempo e movimento ----------
const FIRME = Easing.bezier(0.16, 1, 0.3, 1);
const SUAVE = Easing.bezier(0.65, 0, 0.35, 1);
const k = (t: number, a: number, d: number, e = FIRME) => interpolate(t, [a, a + d], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;

function path<T extends Record<string, number>>(t: number, keys: ({ t: number } & T)[], e = SUAVE): T {
  if (t <= keys[0].t) return keys[0];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].t) {
      const a = keys[i - 1], b = keys[i];
      const x = e((t - a.t) / Math.max(1e-6, b.t - a.t));
      const out = {} as Record<string, number>;
      for (const key of Object.keys(b)) if (key !== "t") out[key] = lerp((a as Record<string, number>)[key], (b as Record<string, number>)[key], x);
      return out as T;
    }
  }
  return keys[keys.length - 1];
}

const abs = (left: number, top: number, extra: React.CSSProperties = {}): React.CSSProperties => ({ position: "absolute", left, top, ...extra });
const serif = (size: number, color: string, extra: React.CSSProperties = {}): React.CSSProperties => ({ fontFamily: `"${SERIF}"`, fontWeight: 400, fontSize: size, lineHeight: 1.08, letterSpacing: "-0.018em", color, whiteSpace: "nowrap", ...extra });
const italic = (size: number, color: string, extra: React.CSSProperties = {}): React.CSSProperties => ({ fontFamily: `"${SERIF_I}"`, fontStyle: "italic", fontWeight: 400, fontVariationSettings: "'opsz' 96", fontSize: size, lineHeight: 1.08, letterSpacing: "-0.02em", color, whiteSpace: "nowrap", ...extra });
const sans = (size: number, color: string, extra: React.CSSProperties = {}): React.CSSProperties => ({ fontFamily: `"${SANS}"`, fontWeight: 400, fontSize: size, lineHeight: 1.25, color, ...extra });
const mono = (size: number, color: string, extra: React.CSSProperties = {}): React.CSSProperties => ({ fontFamily: `"${MONO}"`, fontWeight: 400, fontSize: size, letterSpacing: "0.06em", textTransform: "uppercase", color, whiteSpace: "nowrap", ...extra });

const Mask = ({ x, y, inK, outK = 0, children, pad = 0.22, size }: { x: number; y: number; inK: number; outK?: number; children: React.ReactNode; pad?: number; size: number }) => {
  if (inK <= 0 || outK >= 1) return null;
  const p = pad * size;
  const shift = (1 - inK) * 110 - outK * 110;
  return (
    <div style={abs(x, y - p, { overflow: "hidden", paddingTop: p, paddingBottom: p, paddingRight: 40 })}>
      <div style={{ transform: `translateY(${shift}%)` }}>{children}</div>
    </div>
  );
};

/** Revelação da esquerda para a direita: o elemento nasce do trilho. */
const Wipe = ({ x, y, k: kk, children }: { x: number; y: number; k: number; children: React.ReactNode }) => {
  if (kk <= 0) return null;
  const clip = `inset(-20% ${(1 - kk) * 100}% -20% 0)`;
  return <div style={abs(x, y, { clipPath: clip, WebkitClipPath: clip, transform: `translateX(${(1 - kk) * -24}px)` })}>{children}</div>;
};

const Rule = ({ x, y, w, h = 2, color, opacity = 1 }: { x: number; y: number; w: number; h?: number; color: string; opacity?: number }) =>
  w <= 0 || h <= 0 ? null : <div style={abs(x, y, { width: w, height: h, background: color, opacity })} />;

/** Selo de estado do painel: só para o que foi entregue (cor Feito). */
const Selo = ({ text, kk }: { text: string; kk: number }) =>
  kk <= 0 ? null : (
    <div style={{ ...mono(19, FEITO), border: `2px solid ${FEITO}`, borderRadius: 999, padding: "7px 16px 6px", opacity: kk, transform: `scale(${lerp(0.85, 1, kk)})`, transformOrigin: "100% 50%" }}>{text} ✓</div>
  );

// ---------- fundo ----------
const noiteSobe = (t: number, t0: number) => interpolate(t, [t0, t0 + 0.6], [H, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: SUAVE });

/** Faixa de Papel que abre a partir de uma linha e é coberta pela Noite que sobe do pé da tela. */
function papelEntre(t: number, abre: number, linha: number, sobe: number) {
  const a = k(t, abre, 0.5, SUAVE);
  const top = lerp(linha, 0, a), bottom = Math.min(lerp(linha, H, a), noiteSobe(t, sobe));
  return a > 0 && bottom > top ? { top, bottom } : null;
}

function Fundo({ t }: { t: number }) {
  const faixas = [papelEntre(t, P0, 980, N1), papelEntre(t, P2, 830, N3)];
  const horizonte = [noiteSobe(t, N1), noiteSobe(t, N3)].find((y, i) => y > 0 && y < H && (i === 0 ? t < P2 : true));
  return (
    <AbsoluteFill style={{ background: NOITE }}>
      <Img src={staticFile("carrossel/grao-claro.png")} style={abs(0, 0, { width: W, height: H, objectFit: "cover" })} />
      {faixas.map((f, i) =>
        f ? (
          <div key={i} style={abs(0, f.top, { width: W, height: f.bottom - f.top, overflow: "hidden", background: PAPEL })}>
            <Img src={staticFile("carrossel/grao-escuro.png")} style={abs(0, -f.top, { width: W, height: H, objectFit: "cover" })} />
          </div>
        ) : null,
      )}
      {horizonte !== undefined && <Rule x={0} y={horizonte - 2} w={W} h={3} color={AMANHECER} />}
    </AbsoluteFill>
  );
}

const noPapel = (t: number) => (t > P0 + 0.15 && t < N1 + 0.3) || (t > P2 + 0.15 && t < N3 + 0.3);
const tinta = (t: number) => (noPapel(t) ? NOITE : PAPEL);

/** Recorte da cena pela Noite que sobe: o que está no Papel some sob a linha do horizonte. */
const acimaDaNoite = (t: number, sobe: number): React.CSSProperties => {
  const y = noiteSobe(t, sobe);
  return { position: "absolute", inset: 0, clipPath: `inset(0 0 ${H - y}px 0)` };
};

// ---------- geometria do painel ----------
const CARD_X = 150, CARD_W = W - CARD_X - M;
const CARDS = [
  { y: 560, h: 196 },
  { y: 780, h: 250 },
  { y: 1054, h: 310 },
  { y: 1388, h: 196 },
];
const TRILHO_X = 104;
const no = (i: number) => CARDS[i].y + CARDS[i].h / 2;
const PANEL_Y = 480, ROW0 = PANEL_Y + 168, ROW_H = 108;
const rowY = (i: number) => ROW0 + i * ROW_H;
const TASK_Y = 520;
const WM_W = 640;
const WM_X = M + (7558.5 + 4) * (WM_W / 7812), WM_Y = 1110 + (-169.5 + 1562) * (WM_W / 7812), WM_R = 169.5 * (WM_W / 7812);

// ---------- o ponto ----------
const PONTO_R = 15;
function pontoEm(t: number): { x: number; y: number; r: number } {
  const env = TL.envios;
  const keys: { t: number; x: number; y: number; r: number }[] = [
    { t: 0, x: M, y: 980, r: 0 },
    { t: 0.2, x: M, y: 980, r: 0 },
    { t: 0.45, x: M, y: 980, r: PONTO_R },
    { t: C.envia, x: M, y: 980, r: PONTO_R },
    { t: P0 - 0.05, x: 540, y: 980, r: PONTO_R },
    { t: C.pesquisa - 0.45, x: 540, y: 980, r: PONTO_R },
    { t: C.pesquisa, x: TRILHO_X, y: no(0), r: 12 },
    { t: C.marca - 0.35, x: TRILHO_X, y: no(0), r: 12 },
    { t: C.marca, x: TRILHO_X, y: no(1), r: 12 },
    { t: C.site - 0.35, x: TRILHO_X, y: no(1), r: 12 },
    { t: C.site, x: TRILHO_X, y: no(2), r: 12 },
    { t: C.email - 0.35, x: TRILHO_X, y: no(2), r: 12 },
    { t: C.email, x: TRILHO_X, y: no(3), r: 12 },
    { t: N1, x: TRILHO_X, y: no(3), r: 12 },
    { t: N1 + 0.6, x: M + 40, y: PANEL_Y + 52, r: 10 },
    { t: C.trinta - 0.1, x: M + 40, y: PANEL_Y + 52, r: 10 },
    { t: C.trinta + 0.3, x: M + 40, y: rowY(0) + 36, r: 10 },
    ...env.flatMap((at, i) => (i === 0 ? [] : [{ t: at - 0.22, x: M + 40, y: rowY(i - 1) + 36, r: 10 }, { t: at, x: M + 40, y: rowY(i) + 36, r: 10 }])),
    { t: T4, x: M + 40, y: rowY(env.length - 1) + 36, r: 10 },
    { t: T4 + 0.6, x: M + 48, y: TASK_Y + 186, r: 12 },
    { t: P2 - 0.05, x: M + 48, y: TASK_Y + 186, r: 12 },
    { t: P2 + 0.45, x: M, y: 830, r: 12 },
    { t: C.ele, x: M, y: 830, r: 12 },
    { t: N3 - 0.05, x: W - M, y: 830, r: 12 },
    { t: C.wordmark - 0.45, x: W - M, y: 830, r: 12 },
    { t: C.wordmark + 0.05, x: WM_X, y: WM_Y, r: WM_R },
  ];
  return path(t, keys);
}

// ---------- selo de demonstração ----------
function Demonstracao({ t }: { t: number }) {
  const a = k(t, 0.3, 0.4) * (1 - k(t, P2 - 0.2, 0.3, SUAVE));
  if (a <= 0) return null;
  const c = tinta(t);
  return (
    <div style={abs(M, 118, { ...mono(19, c), opacity: 0.7 * a, display: "flex", gap: 16, alignItems: "center" })}>
      <span style={{ border: `1.5px solid ${c}`, padding: "5px 11px 4px" }}>Demonstração</span>
      <span>Startup fictícia</span>
    </div>
  );
}

// ---------- 1. a ideia ----------
const IDEIA = "Uma agenda online para clínicas pequenas.";
// ---------- o exemplo: a Nuvio é apresentada junto com a mensagem (sem isso, as clínicas da prospecção confundem) ----------
function Exemplo({ t }: { t: number }) {
  if (t < C.exemplo - 0.3 || t > P0 + 0.4) return null;
  const sai = k(t, C.envia + 0.15, 0.4, SUAVE);
  return (
    <>
      <div style={abs(M, 1300, { ...mono(22, PAPEL), opacity: 0.6 * k(t, C.exemplo, 0.4) * (1 - sai) })}>Exemplo · Startup fictícia</div>
      <Mask x={M} y={1350} inK={k(t, C.exNuvio - 0.1, 0.5)} outK={sai} size={120}>
        <div style={serif(120, PAPEL)}>Nuvio</div>
      </Mask>
      <Mask x={M} y={1490} inK={k(t, C.exAgenda - 0.1, 0.5)} outK={sai} size={56}>
        <div style={italic(56, PESSEGO)}>agenda online para clínicas.</div>
      </Mask>
    </>
  );
}

function Ideia({ t }: { t: number }) {
  if (t > P0 + 0.4) return null;
  const sai = k(t, C.envia + 0.15, 0.4, SUAVE);
  const regua = (W - 2 * M) * k(t, 0.5, 0.7) * (1 - k(t, P0 - 0.3, 0.25, SUAVE));
  const n = Math.round(interpolate(t, [C.digita, C.digita + 1.35], [0, IDEIA.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const caret = t < C.envia && Math.floor(t / 0.4) % 2 === 0;
  const relogio = "14:00".slice(0, Math.round(interpolate(t, [0.25, 0.75], [0, 5], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })));
  return (
    <>
      <div style={abs(M, 330, { ...mono(30, PAPEL), opacity: 0.6 * (1 - sai) })}>{relogio}</div>
      <Mask x={M} y={500} inK={k(t, C.ideia, 0.5)} outK={sai} size={150}>
        <div style={serif(150, PAPEL)}>Você conta</div>
      </Mask>
      <Mask x={M} y={668} inK={k(t, C.ideiaW - 0.12, 0.5)} outK={sai} size={150}>
        <div style={italic(150, PESSEGO)}>a ideia.</div>
      </Mask>
      <Rule x={M} y={980} w={regua} color={PAPEL} opacity={0.9} />
      <div style={abs(M, 1030, { ...mono(20, PAPEL), opacity: 0.55 * k(t, C.digita - 0.25, 0.3) * (1 - sai) })}>Você</div>
      <div style={abs(M, 1076 - sai * 60, { ...sans(62, PAPEL, { width: W - 2 * M, lineHeight: 1.22 }), opacity: 1 - sai })}>
        {IDEIA.slice(0, n)}
        {t >= C.digita - 0.25 && <span style={{ display: "inline-block", width: 4, height: 64, marginLeft: 6, verticalAlign: "-10px", background: PAPEL, opacity: caret ? 1 : 0 }} />}
      </div>
    </>
  );
}

// ---------- 2. o painel se monta ----------
function Cartao({ i, t, at, children }: { i: number; t: number; at: number; children: React.ReactNode }) {
  const kk = k(t, at - 0.05, 0.55);
  const { y, h } = CARDS[i];
  return (
    <Wipe x={CARD_X} y={y} k={kk}>
      <div style={{ position: "relative", width: CARD_W, height: h, background: NOITE, borderRadius: 22, overflow: "hidden" }}>{children}</div>
    </Wipe>
  );
}
const rotulo = (txt: string) => <div style={abs(34, 30, mono(19, SALVIA, { opacity: 0.85 }))}>{txt}</div>;
const selo = (txt: string, kk: number) => <div style={abs(CARD_W - 34, 24, { transform: "translateX(-100%)" })}><Selo text={txt} kk={kk} /></div>;
const NUVIO_CORES = ["#F2E6D0", "#3F5A3C", "#C2683F"];

function Painel({ t }: { t: number }) {
  if (t < P0 || t > N1 + 0.7) return null;
  const c = NOITE;
  const sai = k(t, N1, 0.6, SUAVE);
  // Cronômetro do onboarding: 00:00 → 20:00 entre "Em vinte minutos" e o fim de "funcionando".
  const seg = Math.round(interpolate(t, [C.vinte, C.fimF + 0.2], [0, 1200], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad) }));
  const relogio = `${String(Math.floor(seg / 60)).padStart(2, "0")}:${String(seg % 60).padStart(2, "0")}`;
  const nuvio = "Nuvio".slice(0, Math.round(interpolate(t, [C.nuvio - 0.1, C.nuvio + 0.35], [0, 5], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })));
  const trilhoFim = pontoEm(t).y;
  const cabec = k(t, C.vinte + 0.35, 0.45);
  return (
    <div style={acimaDaNoite(t, N1)}>
      <div style={{ position: "absolute", inset: 0, transform: `translateY(${-sai * 140}px)` }}>
        <Mask x={M} y={214} inK={k(t, C.vinte + 0.05, 0.5)} size={92}>
          <div style={serif(92, c)}>Em 20 minutos,</div>
        </Mask>
        <Mask x={M} y={318} inK={k(t, C.pe - 0.4, 0.5)} size={92}>
          <div style={italic(92, AMANHECER)}>a empresa de pé.</div>
        </Mask>
        {/* Cabeçalho do painel: onboarding e cronômetro. */}
        <div style={abs(CARD_X, 478, { ...mono(20, c), opacity: 0.6 * cabec })}>Onboarding · Nuvio</div>
        <div style={abs(W - M, 466, { ...mono(36, c), opacity: cabec, transform: "translateX(-100%)", letterSpacing: "0.04em" })}>{relogio}</div>
        <Rule x={CARD_X} y={526} w={CARD_W * cabec} color={c} opacity={0.18} />
        {/* Trilho das entregas: o ponto desce de cartão em cartão; cada nó entregue fica na cor Feito. */}
        {t > C.pesquisa - 0.3 && <Rule x={TRILHO_X - 1} y={no(0)} w={2} h={Math.max(0, trilhoFim - no(0))} color={c} opacity={0.35} />}
        {[C.entregue, C.nuvio + 0.3, C.noar, C.funcionando].map((at, i) =>
          t > at ? <div key={i} style={abs(TRILHO_X - 8, no(i) - 8, { width: 16, height: 16, borderRadius: 8, background: FEITO })} /> : null,
        )}
        <Cartao i={0} t={t} at={C.pesquisa}>
          {rotulo("Entrega 01 · Pesquisa")}
          {selo("Entregue", k(t, C.entregue, 0.3))}
          <div style={abs(34, 74, serif(50, PAPEL))}>Pesquisa de mercado</div>
          <div style={abs(34, 140, sans(26, SALVIA, { whiteSpace: "nowrap" }))}>Concorrentes, preços e o espaço da ideia · com fontes</div>
        </Cartao>
        <Cartao i={1} t={t} at={C.marca}>
          {rotulo("Entrega 02 · Marca")}
          {selo("Entregue", k(t, C.nuvio + 0.3, 0.3))}
          <div style={abs(34, 70, serif(96, PAPEL))}>{nuvio || " "}</div>
          <div style={abs(34, 196, sans(26, SALVIA, { whiteSpace: "nowrap" }))}>Identidade de marca · Manual da marca</div>
          {NUVIO_CORES.map((cor, j) => (
            <div key={cor} style={abs(CARD_W - 34 - 60 - (2 - j) * 72, 96, { width: 60, height: 60, borderRadius: 30, background: cor, opacity: k(t, C.nuvio + 0.1 + j * 0.12, 0.3), transform: `scale(${lerp(0.6, 1, k(t, C.nuvio + 0.1 + j * 0.12, 0.3))})` })} />
          ))}
          <div style={abs(CARD_W - 34 - 60 - 3 * 72, 92, { ...serif(56, PAPEL), opacity: k(t, C.nuvio + 0.05, 0.3) })}>Aa</div>
        </Cartao>
        <Cartao i={2} t={t} at={C.site}>
          {rotulo("Entrega 03 · Site")}
          {selo("No ar", k(t, C.noar, 0.3))}
          {/* Miniatura do site da Nuvio (com a paleta dela) numa moldura de navegador. */}
          <div style={abs(34, 76, { width: CARD_W - 68, height: 206, borderRadius: 12, border: `2px solid ${TRILHO}`, overflow: "hidden", background: MADRUGADA })}>
            <div style={abs(18, 9, mono(17, SALVIA, { textTransform: "none", letterSpacing: "0.02em" }))}>nuvio.adremai.site</div>
            <div style={abs(0, 40, { width: CARD_W - 72, height: 170, background: NUVIO_CORES[0] })}>
              <div style={{ transform: `translateY(${-14 * k(t, C.noar, 1.6, SUAVE)}px)` }}>
                <div style={abs(26, 18, mono(13, NUVIO_CORES[1], { opacity: 0.8 }))}>Nuvio · agenda para clínicas</div>
                <div style={abs(26, 44, serif(34, NUVIO_CORES[1], { whiteSpace: "normal", width: 470, lineHeight: 1.1 }))}>A agenda da sua clínica, cheia e organizada.</div>
                <div style={abs(26, 132, { ...sans(16, NUVIO_CORES[0]), background: NUVIO_CORES[2], padding: "7px 14px", borderRadius: 6 })}>Agendar uma demonstração</div>
                <div style={abs(560, 30, { width: 200, height: 126, borderRadius: 10, background: NUVIO_CORES[1], opacity: 0.9 })}>
                  {[0, 1, 2, 3].map((r) => <div key={r} style={abs(18, 20 + r * 25, { width: [140, 110, 150, 90][r], height: 10, borderRadius: 5, background: NUVIO_CORES[0], opacity: 0.55 })} />)}
                </div>
              </div>
            </div>
          </div>
        </Cartao>
        <Cartao i={3} t={t} at={C.email}>
          {rotulo("Entrega 04 · E-mail")}
          {selo("Enviado", k(t, C.funcionando, 0.3))}
          <div style={abs(34, 72, serif(56, PAPEL))}>nuvio<span style={{ color: SALVIA }}>@adremai.site</span></div>
          <div style={abs(34, 140, sans(26, SALVIA, { whiteSpace: "nowrap" }))}>Primeira mensagem enviada</div>
        </Cartao>
      </div>
    </div>
  );
}

// ---------- 3. prospecção ----------
const CLINICAS: [string, string][] = [
  ["Clínica Aurora", "Campinas"],
  ["Consultório Bem Viver", "Santos"],
  ["Clínica Vértice", "Sorocaba"],
  ["Odonto Prisma", "Jundiaí"],
  ["Clínica Lume", "Piracicaba"],
  ["Espaço Raiz", "Valinhos"],
  ["Clínica Sereno", "Indaiatuba"],
];
function Prospeccao({ t }: { t: number }) {
  if (t < N1 + 0.2 || t > P2 + 0.2) return null;
  const c = PAPEL;
  const sai = k(t, T4, 0.5, SUAVE);
  const painel = k(t, C.depois + 0.55, 0.6);
  const env = TL.envios;
  const achadas = Math.round(interpolate(t, [C.trinta, C.encontradas + 0.3], [0, 30], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const enviadosN = Math.round(interpolate(t, [C.cada, C.fimI + 0.3], [0, 30], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const modoEnvio = t >= C.cada;
  return (
    <div style={{ position: "absolute", inset: 0, opacity: 1 - sai, transform: `translateY(${-sai * 120}px)` }}>
      <Mask x={M} y={214} inK={k(t, C.depois + 0.05, 0.5)} size={80}>
        <div style={serif(80, c)}>Depois, ele vai atrás</div>
      </Mask>
      <Mask x={M} y={310} inK={k(t, C.clientes - 0.45, 0.5)} size={80}>
        <div style={italic(80, PESSEGO)}>dos primeiros clientes.</div>
      </Mask>
      <Wipe x={M} y={PANEL_Y} k={painel}>
        <div style={{ position: "relative", width: W - 2 * M, height: 970, background: MADRUGADA, border: `2px solid ${TRILHO}`, borderRadius: 24 }}>
          <div style={abs(70, 38, mono(20, SALVIA))}>Prospecção · Hoje</div>
          <div style={abs(W - 2 * M - 34, 24, { transform: "translateX(-100%)", display: "flex", alignItems: "baseline", gap: 12, opacity: k(t, C.trinta - 0.1, 0.3) })}>
            <span style={mono(40, c, { letterSpacing: "0.02em" })}>{modoEnvio ? `${String(enviadosN).padStart(2, "0")}/30` : String(achadas).padStart(2, "0")}</span>
            <span style={mono(18, SALVIA)}>{modoEnvio ? "enviados" : "encontradas"}</span>
          </div>
          <div style={abs(70, 96, { ...mono(19, SALVIA, { textTransform: "none", letterSpacing: "0.02em" }), opacity: k(t, C.cada - 0.1, 0.35) })}>De: nuvio@adremai.site</div>
          <Rule x={34} y={142} w={W - 2 * M - 68} color={TRILHO} />
          {CLINICAS.map(([nome, cidade], i) => {
            const y = rowY(i) - PANEL_Y;
            const kk = k(t, C.trinta + 0.05 + i * 0.12, 0.45);
            const foi = k(t, env[i], 0.25);
            return (
              <div key={nome}>
                <Wipe x={70} y={y} k={kk}>
                  <div style={sans(36, c, { whiteSpace: "nowrap" })}>{nome}</div>
                  <div style={{ ...mono(17, SALVIA), marginTop: 6 }}>{cidade}</div>
                </Wipe>
                <div style={abs(W - 2 * M - 34, y + 12, { transform: "translateX(-100%)", opacity: kk })}>
                  {foi > 0 ? <Selo text="Enviado" kk={foi} /> : <div style={{ ...mono(18, SALVIA), opacity: 0.6, padding: "8px 0" }}>Na fila</div>}
                </div>
                {i < CLINICAS.length - 1 && <Rule x={34} y={y + ROW_H - 14} w={(W - 2 * M - 68) * kk} color={TRILHO} />}
              </div>
            );
          })}
          <div style={abs(70, rowY(CLINICAS.length) - PANEL_Y + 4, { ...mono(18, SALVIA), opacity: 0.6 * k(t, C.encontradas, 0.4) })}>+ 23 clínicas</div>
        </div>
      </Wipe>
    </div>
  );
}

// ---------- 4. próxima tarefa ----------
const FILA: [string, string][] = [
  ["Sexta · 09:00", "Análise das respostas"],
  ["Segunda · 08:00", "Terceiro contato"],
];
function ProximaTarefa({ t }: { t: number }) {
  if (t < T4 || t > P2 + 0.1) return null;
  const c = PAPEL;
  const sai = k(t, P2 - 0.4, 0.4, SUAVE); // some antes de o Papel abrir
  const card = k(t, C.amanha - 0.05, 0.6);
  return (
    <div style={{ position: "absolute", inset: 0, opacity: 1 - sai, transform: `translateY(${-sai * 100}px)` }}>
      <Mask x={M} y={214} inK={k(t, C.amanha + 0.05, 0.5)} size={92}>
        <div style={serif(92, c)}>Amanhã cedo,</div>
      </Mask>
      <Mask x={M} y={318} inK={k(t, C.segundo - 0.3, 0.5)} size={92}>
        <div style={italic(92, PESSEGO)}>o segundo e-mail.</div>
      </Mask>
      <div style={abs(M, TASK_Y + 20, { ...mono(20, SALVIA), opacity: k(t, C.amanha, 0.4) })}>Próximas tarefas</div>
      <Wipe x={M} y={TASK_Y + 80} k={card}>
        <div style={{ position: "relative", width: W - 2 * M, height: 330, background: MADRUGADA, border: `2px solid ${TRILHO}`, borderRadius: 24 }}>
          <div style={abs(96, 92, mono(24, PESSEGO))}>Amanhã · 08:00</div>
          <div style={abs(96, 140, serif(60, c, { whiteSpace: "normal", width: 760, lineHeight: 1.12 }))}>Segundo e-mail para quem não respondeu</div>
          <div style={abs(W - 2 * M - 34, 34, { transform: "translateX(-100%)", ...mono(18, SALVIA), opacity: k(t, C.respondeu, 0.4) })}>Agendada · automática</div>
          <div style={abs(96, 36, mono(18, SALVIA, { opacity: 0.8 }))}>Prospecção · 30 clínicas</div>
        </div>
      </Wipe>
      {FILA.map(([quando, o], i) => {
        const kk = k(t, C.segundo + 0.4 + i * 0.25, 0.5);
        const y = TASK_Y + 450 + i * 120;
        return (
          <Wipe key={o} x={M} y={y} k={kk}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 28, opacity: 0.55, width: W - 2 * M, borderTop: `2px solid ${TRILHO}`, paddingTop: 28 }}>
              <span style={mono(20, SALVIA)}>{quando}</span>
              <span style={sans(38, c, { whiteSpace: "nowrap" })}>{o}</span>
            </div>
          </Wipe>
        );
      })}
    </div>
  );
}

// ---------- 5. você segue, ele segue ----------
function Segue({ t }: { t: number }) {
  if (t < P2 || t > N3 + 0.7) return null;
  const c = NOITE;
  const sai = k(t, N3 - 0.05, 0.5, SUAVE);
  const linha = (W - 2 * M) * k(t, P2 + 0.1, 0.7);
  return (
    <div style={acimaDaNoite(t, N3)}>
      <div style={{ position: "absolute", inset: 0, transform: `translateY(${-sai * 120}px)` }}>
        <Mask x={M} y={420} inK={k(t, C.dia + 0.05, 0.5)} size={124}>
          <div style={serif(124, c)}>Você segue</div>
        </Mask>
        <Mask x={M} y={560} inK={k(t, C.dia + 0.4, 0.5)} size={124}>
          <div style={serif(124, c)}>o seu dia.</div>
        </Mask>
        <Rule x={M} y={829} w={linha} color={c} opacity={0.85} />
        <Mask x={M} y={900} inK={k(t, C.ele, 0.5)} size={124}>
          <div style={serif(124, c)}>Ele segue</div>
        </Mask>
        <Mask x={M} y={1040} inK={k(t, C.trabalhando - 0.2, 0.5)} size={124}>
          <div style={italic(124, AMANHECER)}>trabalhando.</div>
        </Mask>
        <div style={abs(M, 1260, { ...mono(20, c), opacity: 0.6 * k(t, C.trabalhando + 0.3, 0.4) })}>Trabalho contínuo · agora</div>
      </div>
    </div>
  );
}

// ---------- 6. fecho ----------
function Fechamento({ t }: { t: number }) {
  if (t < C.fecho - 0.1) return null;
  const c = PAPEL;
  const wm = k(t, C.wordmark - 0.4, 0.65, SUAVE);
  const org = k(t, C.trabalha, 0.9);
  return (
    <>
      <Mask x={M} y={560} inK={k(t, C.fecho + 0.05, 0.6)} size={92}>
        <div style={serif(92, c)}>Enquanto você vive,</div>
      </Mask>
      <Mask x={M} y={665} inK={k(t, C.trabalha - 0.1, 0.55)} size={92}>
        <div style={serif(92, c, { letterSpacing: `${lerp(0.08, -0.018, org)}em` })}>seu cofundador</div>
      </Mask>
      <Mask x={M} y={770} inK={k(t, C.trabalha + 0.25, 0.55)} size={92}>
        <div style={italic(92, PESSEGO, { letterSpacing: `${lerp(0.08, -0.02, org)}em` })}>trabalha.</div>
      </Mask>
      <div style={abs(M, 1110, { width: WM_W, height: WM_W * (1665 / 7812), clipPath: `inset(-10% ${(1 - wm) * 100}% -10% 0)` })}>
        <Img src={staticFile("brand/wordmark.svg")} style={{ width: WM_W, height: WM_W * (1665 / 7812) }} />
      </div>
      <Mask x={M} y={1290} inK={k(t, C.ideiaF, 0.5)} size={44}>
        <div style={sans(44, c)}>Da ideia à empresa no ar.</div>
      </Mask>
      <div style={abs(M, 1385, { ...mono(28, c), opacity: 0.8 * k(t, C.fim + 0.2, 0.5) })}>adremai.com</div>
    </>
  );
}

function Legenda({ t }: { t: number }) {
  const cue = TL.captions.find((q) => t >= q.from - 0.05 && t <= q.to + 0.2);
  if (!cue) return null;
  const a = k(t, cue.from - 0.05, 0.18) * (1 - k(t, cue.to, 0.2));
  return (
    <div style={abs(M, 1500, { width: W - 2 * M, opacity: a, transform: `translateY(${(1 - a) * 8}px)` })}>
      <div style={sans(42, tinta(t), { lineHeight: 1.3 })}>{cue.text}</div>
    </div>
  );
}

/** Câmera: sobe até +3,5% ao longo de cada bloco e volta a 1 nos primeiros 0,4 s do bloco seguinte. */
const BLOCOS = [0, P0, N1, T4, P2, N3, TL.duration];
function empurrao(t: number) {
  const A = 0.035, VOLTA = 0.4;
  let i = 0;
  while (i < BLOCOS.length - 2 && t >= BLOCOS[i + 1]) i++;
  const b0 = BLOCOS[i], b1 = BLOCOS[i + 1];
  const sobe = (x: number) => 1 + A * Easing.inOut(Easing.quad)(Math.min(1, Math.max(0, x)));
  if (i > 0 && t < b0 + VOLTA) {
    const q = Easing.inOut(Easing.cubic)((t - b0) / VOLTA);
    return sobe(1) + (1 - sobe(1)) * q;
  }
  return sobe((t - (i > 0 ? b0 + VOLTA : b0)) / (b1 - (i > 0 ? b0 + VOLTA : b0)));
}

export const EmpresaNoAr = () => {
  const frame = useCurrentFrame();
  const t = frame / ENA_FPS;
  const ok = useFontes();
  if (!ok) return <AbsoluteFill style={{ background: NOITE }} />;
  const p = pontoEm(t);
  const pontoVisivel = 1 - k(t, C.wordmark + 0.05, 0.2);
  const z = empurrao(t);
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <Fundo t={t} />
      <AbsoluteFill style={{ transform: `scale(${z})`, transformOrigin: "50% 45%" }}>
        <Demonstracao t={t} />
        <Exemplo t={t} />
        <Ideia t={t} />
        <Painel t={t} />
        <Prospeccao t={t} />
        <ProximaTarefa t={t} />
        <Segue t={t} />
        <Fechamento t={t} />
        {p.r > 0.5 && pontoVisivel > 0 && (
          <div style={abs(p.x - p.r, p.y - p.r, { width: 2 * p.r, height: 2 * p.r, borderRadius: p.r, background: AMANHECER, opacity: pontoVisivel })} />
        )}
      </AbsoluteFill>
      <Legenda t={t} />
      <Audio src={staticFile("reels/empresa-no-ar/mix.wav")} />
    </AbsoluteFill>
  );
};

/** Capa 1080×1920 (template "Entrega"): rótulo mono, título em duas linhas com a virada em itálico Pêssego. */
export const EmpresaNoArCapa = () => {
  const ok = useFontes();
  if (!ok) return <AbsoluteFill style={{ background: NOITE }} />;
  return (
    <AbsoluteFill style={{ background: NOITE }}>
      <Img src={staticFile("carrossel/grao-claro.png")} style={abs(0, 0, { width: W, height: H, objectFit: "cover" })} />
      <div style={abs(M, 470, mono(24, PAPEL, { opacity: 0.6 }))}>Entrega · Nuvio</div>
      <div style={abs(M, 530, serif(124, PAPEL))}>Em 20 minutos,</div>
      <div style={abs(M, 670, italic(124, PESSEGO))}>a empresa no ar.</div>
      <Rule x={M} y={900} w={W - 2 * M} color={PAPEL} />
      <div style={abs(M - PONTO_R, 900 - PONTO_R + 1, { width: 2 * PONTO_R, height: 2 * PONTO_R, borderRadius: PONTO_R, background: AMANHECER })} />
      <div style={abs(M, 950, sans(44, PAPEL, { width: 900, opacity: 0.85 }))}>Pesquisa, marca, site e e-mail.<br />Depois, os primeiros clientes.</div>
      <div style={abs(M, 1290, { width: 420, height: 420 * (1665 / 7812) })}>
        <Img src={staticFile("brand/wordmark.svg")} style={{ width: 420, height: 420 * (1665 / 7812) }} />
      </div>
    </AbsoluteFill>
  );
};
