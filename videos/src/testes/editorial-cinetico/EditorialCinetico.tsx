// Teste de editorial cinético (08/12/2026): "O que é o Adremai" refeito como peça audiovisual completa.
// Princípio: um único fio. O ponto Amanhecer nasce como o ponto final do "Não.", abre o papel a partir de uma linha,
// marca cada verbo, vira a caneta que desenha o trilho do contexto, dobra a esquina e vira a régua da conversa,
// desce pela linha do trabalho contínuo e pousa exatamente no ponto do wordmark oficial.
// Sem gravuras, sem imagens, sem gradientes. Cores: Noite, Papel, Amanhecer. Fontes: Fraunces, Instrument Sans,
// IBM Plex Mono. O áudio (voz, trilha, efeitos) vem pronto de videos/scripts/teste-editorial-cinetico/audio.mjs.
import { useEffect, useState } from "react";
import { AbsoluteFill, Audio, continueRender, delayRender, Easing, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import TL from "./timeline.json";

export const EC_FPS = 30;
export const EC_FRAMES = TL.duration * EC_FPS;

const NOITE = "#121310";
const PAPEL = "#F5F3E9";
const AMANHECER = "#D97757";
const W = 1080;
const H = 1920;
const M = 72;

const SERIF = "EC Fraunces";
const SERIF_I = "EC Fraunces Italic";
const SANS = "EC Instrument Sans";
const MONO = "EC Plex Mono";
const C = TL.cues;
// Momentos derivados da fala (o vídeo acompanha qualquer narração montada por montar.mjs).
const C2 = C.kicker; // começo da cena 2 ("O Adremai é seu cofundador de IA")
const PAN0 = C.nuvio - 0.42, PAN1 = C.nuvio + 0.38; // panorâmica do trilho para a conversa
const NOAR = C.noar + 0.24; // as entregas se soltam da mensagem
const NOITE0 = C.continua - 0.37; // a noite começa a subir
const FIM0 = C.fecho - 0.2; // tudo se recolhe no ponto

// ---------- fontes e medidas ----------
type Medidas = { naoW: number; naoBase: number; msg: Record<string, number>; strip: number[] };
const NAO_SIZE = 300;
const NAO_LINE = 330;
const MSG_SIZE = 58;
const MSG_L1 = "Nome, identidade, site e";
const STRIP = ["NOME", "IDENTIDADE", "SITE", "E-MAIL"];
const STRIP_SIZE = 24;

function useEditorial(): Medidas | null {
  const [handle] = useState(() => delayRender("fontes e medidas do editorial cinético"));
  const [m, setM] = useState<Medidas | null>(null);
  useEffect(() => {
    const faces = [
      new FontFace(SERIF, `url(${staticFile("fonts/fraunces-400-opsz100.ttf")})`, { weight: "400" }),
      new FontFace(SERIF_I, `url(${staticFile("fonts/fraunces-italic.woff2")})`, { weight: "100 900", style: "italic" }),
      new FontFace(SANS, `url(${staticFile("fonts/instrument-sans-normal.woff2")})`, { weight: "100 900" }),
      new FontFace(MONO, `url(${staticFile("fonts/ibm-plex-mono-400.woff2")})`, { weight: "400" }),
    ];
    Promise.all(faces.map((f) => f.load()))
      .then((loaded) => {
        loaded.forEach((f) => document.fonts.add(f));
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.font = `400 ${NAO_SIZE}px "${SERIF}"`;
        const nao = ctx.measureText("Não");
        const asc = nao.fontBoundingBoxAscent, desc = nao.fontBoundingBoxDescent;
        const naoBase = (NAO_LINE - (asc + desc)) / 2 + asc;
        ctx.font = `400 ${MSG_SIZE}px "${SERIF}"`;
        const w = (s: string) => ctx.measureText(s).width;
        const msg = {
          nome: 0, nomeW: w("Nome"),
          identidade: w("Nome, "), identidadeW: w("identidade"),
          site: w("Nome, identidade, "), siteW: w("site"),
          email: 0, emailW: w("e-mail"),
          noar: w("e-mail já estão "), noarW: w("no ar."),
        };
        ctx.font = `400 ${STRIP_SIZE}px "${MONO}"`;
        const strip: number[] = [];
        let x = 220;
        for (const s of STRIP) { strip.push(x); x += ctx.measureText(s).width + 34; }
        setM({ naoW: nao.width, naoBase, msg, strip });
      })
      .catch((e) => console.error(e))
      .finally(() => continueRender(handle));
  }, [handle]);
  return m;
}

// ---------- tempo e movimento ----------
const FIRME = Easing.bezier(0.16, 1, 0.3, 1); // desacelera com decisão, sem elasticidade
const SUAVE = Easing.bezier(0.65, 0, 0.35, 1);
const k = (t: number, a: number, d: number, e = FIRME) => interpolate(t, [a, a + d], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;

/** Trajetória por quadros-chave {t, ...valores}; entre dois, interpolação suave. */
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

/**
 * Linha com máscara: o texto sobe de dentro de uma janela (entrada) e sai pelo topo (saída). A janela tem folga
 * vertical para acentos e descendentes não serem cortados.
 */
const Mask = ({ x, y, inK, outK = 0, children, pad = 0.22, size, dir = 1 }: { x: number; y: number; inK: number; outK?: number; children: React.ReactNode; pad?: number; size: number; dir?: 1 | -1 }) => {
  if (inK <= 0 || outK >= 1) return null;
  const p = pad * size;
  const shift = (1 - inK) * 110 * dir - outK * 110;
  return (
    <div style={abs(x, y - p, { overflow: "hidden", paddingTop: p, paddingBottom: p, paddingRight: 40 })}>
      <div style={{ transform: `translateY(${shift}%)` }}>{children}</div>
    </div>
  );
};

/** Revelação da esquerda para a direita (máscara), usada em itens que "nascem" de uma régua. */
const Wipe = ({ x, y, k: kk, children, from = "left" }: { x: number; y: number; k: number; children: React.ReactNode; from?: "left" | "right" }) => {
  if (kk <= 0) return null;
  const clip = from === "left" ? `inset(-20% ${(1 - kk) * 100}% -20% 0)` : `inset(-20% 0 -20% ${(1 - kk) * 100}%)`;
  return <div style={abs(x, y, { clipPath: clip, WebkitClipPath: clip, transform: `translateX(${(1 - kk) * -24}px)` })}>{children}</div>;
};

const Rule = ({ x, y, w, h = 2, color, opacity = 1 }: { x: number; y: number; w: number; h?: number; color: string; opacity?: number }) =>
  w <= 0 || h <= 0 ? null : <div style={abs(x, y, { width: w, height: h, background: color, opacity })} />;

// ---------- fundo ----------
function Fundo({ t }: { t: number }) {
  // Papel abre a partir da régua (y=760) e cobre a tela; a noite sobe do pé da tela em "E ele continua".
  const abre = k(t, C2 - 0.12, 0.5, SUAVE);
  const top = lerp(760, 0, abre), bottom = lerp(760, H, abre);
  const noite = interpolate(t, [NOITE0, NOITE0 + 0.6], [H, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: SUAVE });
  return (
    <AbsoluteFill style={{ background: NOITE }}>
      <Img src={staticFile("carrossel/grao-claro.png")} style={abs(0, 0, { width: W, height: H, objectFit: "cover" })} />
      {abre > 0 && noite > 0 && (
        <div style={abs(0, top, { width: W, height: Math.min(bottom, noite) - top, overflow: "hidden", background: PAPEL })}>
          <Img src={staticFile("carrossel/grao-escuro.png")} style={abs(0, -top, { width: W, height: H, objectFit: "cover" })} />
        </div>
      )}
      {/* Linha do horizonte: marca a borda da noite enquanto ela sobe. */}
      {noite > 0 && noite < H && <Rule x={0} y={noite - 2} w={W} h={3} color={AMANHECER} />}
    </AbsoluteFill>
  );
}

/** Cor do texto conforme o fundo naquele trecho. */
const tinta = (t: number) => (t > C2 + 0.05 && t < NOITE0 + 0.5 ? NOITE : PAPEL);

// ---------- o ponto ----------
const PONTO_R = 15;
function pontoEm(t: number, m: Medidas, cam: number): { x: number; y: number; r: number } {
  const naoX = M + m.naoW + 4 + 0.11 * NAO_SIZE * 0.5, naoY = 560 + m.naoBase - 0.11 * NAO_SIZE * 0.5;
  // Coordenadas do "mundo": as cenas 4 em diante ficam 1080 px à direita (a câmera faz a panorâmica).
  const vy = (i: number) => 690 + i * 110 + 46; // verbos
  const msgY = { m1: 470, m2: 660, m4: 1080 };
  const itY = (i: number) => 720 + i * 130 + 32; // itens do trabalho contínuo
  const wmX = 1080 + M + (7558.5 + 4) * (640 / 7812), wmY = 1110 + (-169.5 + 1562) * (640 / 7812);
  const keys: { t: number; x: number; y: number; r: number }[] = [
    { t: 0, x: M, y: 980, r: 0 },
    { t: C.nao, x: M, y: 980, r: 0 },
    { t: C.nao + 0.21, x: M, y: 980, r: PONTO_R },
    { t: C.nao + 0.25, x: M, y: 980, r: PONTO_R },
    { t: C.nao + 0.55, x: naoX, y: naoY, r: 0.11 * NAO_SIZE * 0.5 },
    { t: C2 - 0.28, x: naoX, y: naoY, r: 0.11 * NAO_SIZE * 0.5 },
    { t: C2, x: 540, y: 760, r: PONTO_R },
    { t: C2 + 0.42, x: M, y: 760, r: 12 },
    { t: C.voce, x: M, y: 760, r: 12 },
    { t: C.voce + 0.43, x: 430, y: 470, r: 12 },
    { t: C.pesquisa, x: 430, y: 470, r: 12 },
    { t: C.pesquisa + 0.28, x: 430, y: vy(0), r: 12 },
    { t: C.cria, x: 430, y: vy(0), r: 12 },
    { t: C.cria + 0.28, x: 430, y: vy(1), r: 12 },
    { t: C.publica, x: 430, y: vy(1), r: 12 },
    { t: C.publica + 0.28, x: 430, y: vy(2), r: 12 },
    { t: C.opera, x: 430, y: vy(2), r: 12 },
    { t: C.opera + 0.28, x: 430, y: vy(3), r: 12 },
    { t: C.empresa, x: 430, y: vy(3), r: 12 },
    { t: C.empresa + 0.3, x: 430, y: 1186, r: 12 },
    { t: C.diferenca - 0.17, x: 430, y: 1186, r: 12 },
    { t: C.diferenca + 0.33, x: M, y: 1180, r: 12 },
    { t: C.cofundador + 0.1, x: M, y: 1180, r: 12 },
    { t: C.contexto, x: 330, y: 1180, r: 12 },
    { t: C.contexto + 0.3, x: 330, y: 1180, r: 12 },
    { t: C.entrega, x: 760, y: 1180, r: 14 },
    { t: C.entrega + 0.35, x: 760, y: 1180, r: 14 },
    { t: PAN1, x: 1200, y: 1180, r: 12 },
    { t: PAN1 + 0.7, x: 1200, y: 400, r: 12 },
    { t: C.msg2a - 0.1, x: 1200, y: 400, r: 12 },
    { t: C.msg2a + 0.25, x: 1200, y: msgY.m2 + 36, r: 12 },
    { t: C.msg4 - 0.1, x: 1200, y: msgY.m2 + 36, r: 12 },
    { t: C.msg4 + 0.3, x: 1200, y: msgY.m4 + 36, r: 12 },
    { t: NOAR, x: 1200, y: msgY.m4 + 36, r: 12 },
    { t: NOAR + 0.65, x: 1080 + M + 8, y: 262, r: 9 },
    { t: C.continua + 0.58, x: 1080 + M + 8, y: 262, r: 9 },
    { t: C.continua + 1.08, x: 1200, y: 690, r: 12 },
    { t: C.it1, x: 1200, y: 690, r: 12 },
    { t: C.it1 + 0.28, x: 1200, y: itY(0), r: 12 },
    { t: C.it2, x: 1200, y: itY(0), r: 12 },
    { t: C.it2 + 0.28, x: 1200, y: itY(1), r: 12 },
    { t: C.it3, x: 1200, y: itY(1), r: 12 },
    { t: C.it3 + 0.28, x: 1200, y: itY(2), r: 12 },
    { t: C.it4, x: 1200, y: itY(2), r: 12 },
    { t: C.it4 + 0.28, x: 1200, y: itY(3), r: 12 },
    { t: C.cuida + 0.05, x: 1200, y: itY(3), r: 12 },
    { t: C.cuida + 0.45, x: 1200, y: itY(0), r: 12 },
    { t: C.cuida + 1.75, x: 1200, y: itY(3), r: 12 },
    { t: FIM0 + 0.05, x: 1200, y: itY(3), r: 12 },
    { t: FIM0 + 0.6, x: 1200, y: 980, r: 12 },
    { t: C.wordmark - 0.45, x: 1200, y: 980, r: 12 },
    { t: C.wordmark + 0.05, x: wmX, y: wmY, r: 169.5 * (640 / 7812) },
  ];
  const p = path(t, keys);
  return { x: p.x - cam, y: p.y, r: p.r };
}

// ---------- cenas ----------
function Abertura({ t }: { t: number }) {
  const sai = k(t, C.nao - 0.02, 0.22);
  const typed = "chat de IA?";
  const n = Math.round(interpolate(t, [C.typeStart, C.typeEnd], [0, typed.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const caretOn = t < C.typeStart ? Math.floor(t / 0.45) % 2 === 0 : true;
  const regua = interpolate(t, [0, 0.45], [0.35, 1], { extrapolateRight: "clamp", easing: FIRME }) * (1 - k(t, C.nao, 0.24));
  const nao = k(t, C.nao + 0.1, 0.38);
  const naoSai = k(t, C2 - 0.3, 0.3, SUAVE);
  if (t > C2 + 0.2) return null;
  return (
    <>
      <div style={abs(M, 300, { ...mono(22, PAPEL), opacity: 0.55 * (1 - sai) })}>Nova conversa</div>
      <div style={abs(M, 560 - sai * 140, { ...serif(150, PAPEL), opacity: 1 - sai })}>Mais um</div>
      <div style={abs(M, 860 - sai * 140, { ...sans(80, PAPEL, { whiteSpace: "nowrap" }), opacity: 1 - sai })}>
        {typed.slice(0, n)}
        <span style={{ display: "inline-block", width: 5, height: 78, marginLeft: 8, verticalAlign: "-12px", background: AMANHECER, opacity: caretOn ? 1 : 0 }} />
      </div>
      <Rule x={M} y={980} w={(W - 2 * M) * regua} color={PAPEL} h={2} />
      <Mask x={M} y={560} inK={nao} outK={naoSai} size={NAO_SIZE}>
        <div style={{ ...serif(NAO_SIZE, PAPEL), lineHeight: `${NAO_LINE}px`, height: NAO_LINE }}>Não</div>
      </Mask>
      {/* Mono pequena: o registro do que foi apagado. */}
      <div style={abs(M, 1010, { ...mono(20, PAPEL), opacity: 0.45 * k(t, C.nao + 0.15, 0.3) * (1 - naoSai) })}>Chat · descartado</div>
    </>
  );
}

function Cofundador({ t }: { t: number }) {
  if (t < C2 - 0.1 || t > C.diferenca + 0.68) return null;
  const c = NOITE;
  const reorg = k(t, C.voce, 0.55); // o título encolhe e sobe; a régua vira divisão de colunas
  const sai = k(t, C.diferenca - 0.27, 0.4, SUAVE);
  const titleY = lerp(330, 196, reorg);
  const sc = lerp(1, 0.56, reorg);
  const reguaY = lerp(760, 470, reorg);
  const nasce = k(t, C2 - 0.25, 0.4); // a régua nasce do ponto, no centro, e se abre para as margens
  const reguaW = (W - 2 * M) * nasce;
  const reguaX = lerp(540, M, nasce);
  const vert = (1250 - 470) * k(t, C.voce + 0.2, 0.55) * (1 - k(t, C.diferenca - 0.32, 0.45, SUAVE));
  const verbos = ["pesquisa", "cria", "publica", "opera"];
  const vt = [C.pesquisa, C.cria, C.publica, C.opera];
  return (
    <>
      <div style={abs(M, 0, { transformOrigin: "0 0", transform: `translateY(${titleY}px) scale(${sc})` })}>
        <div style={{ ...mono(24, c), opacity: 0.6 * k(t, C.kicker, 0.4) * (1 - reorg), position: "absolute", top: -56 }}>O Adremai</div>
        <Mask x={0} y={0} inK={k(t, C.seu + 0.05, 0.45)} outK={sai} size={128}>
          <div style={serif(128, c)}>Seu cofundador</div>
        </Mask>
        <Mask x={0} y={140} inK={k(t, C.deIA, 0.45)} outK={sai} size={128}>
          <div style={italic(128, AMANHECER)}>de IA.</div>
        </Mask>
      </div>
      {t < C.diferenca - 0.22 && <Rule x={reguaX} y={reguaY} w={reguaW} color={t < C2 - 0.1 ? PAPEL : c} />}
      <Rule x={430} y={470} w={2} h={vert} color={c} />
      {/* Coluna da esquerda: você, em repouso. */}
      <Mask x={M} y={520} inK={k(t, C.voce, 0.45)} outK={sai} size={104}>
        <div style={serif(104, c)}>Você</div>
      </Mask>
      <Mask x={M} y={655} inK={k(t, C.voce + 0.35, 0.45)} outK={sai} size={44}>
        <div style={sans(44, c)}>conta a ideia.</div>
      </Mask>
      {/* Coluna da direita: ele, que se organiza em entregas. */}
      <Mask x={480} y={520} inK={k(t, C.ele, 0.4)} outK={sai} size={104}>
        <div style={serif(104, c)}>Ele</div>
      </Mask>
      {verbos.map((v, i) => {
        const kk = k(t, vt[i], 0.42);
        const y = 690 + i * 110;
        return (
          <div key={v} style={{ opacity: 1 - sai, transform: `translateX(${-sai * 60}px)` }}>
            <div style={abs(480, y + 30, { ...mono(22, AMANHECER), opacity: kk })}>{String(i + 1).padStart(2, "0")}</div>
            <Wipe x={540} y={y} k={kk}>
              <div style={serif(80, c)}>{v}</div>
            </Wipe>
          </div>
        );
      })}
      <Mask x={480} y={1140} inK={k(t, C.empresa, 0.45)} outK={sai} size={80}>
        <div style={italic(80, AMANHECER)}>a empresa.</div>
      </Mask>
    </>
  );
}

function Diferenca({ t }: { t: number }) {
  if (t < C.diferenca - 0.22 || t > PAN1 + 0.4) return null;
  const c = NOITE;
  const sai = k(t, PAN0 - 0.05, 0.6, SUAVE); // a câmera leva tudo para a esquerda; aqui só o título some antes
  const chatLinha = interpolate(t, [C.chat, C.esquece + 0.2], [0, 600], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.quad) });
  const apaga = k(t, C.esquece + 0.25, 0.75, SUAVE); // o chat esquece: a linha e a frase se apagam da esquerda
  const clip = `inset(-30% 0 -30% ${apaga * 100}%)`;
  const reguaY = lerp(470, 560, k(t, C.diferenca - 0.22, 0.5));
  return (
    <>
      <Mask x={M} y={250} inK={k(t, C.diferenca, 0.45)} outK={sai} size={112}>
        <div style={serif(112, c)}>Qual é a</div>
      </Mask>
      <Mask x={M} y={375} inK={k(t, C.diferenca + 0.22, 0.45)} outK={sai} size={112}>
        <div style={italic(112, AMANHECER)}>diferença?</div>
      </Mask>
      <Rule x={M} y={reguaY} w={W - 2 * M} color={c} />
      {/* Linha 1: o chat responde e esquece. */}
      <div style={abs(M, 640, { ...mono(22, c), opacity: k(t, C.chat - 0.2, 0.3) })}>Chat</div>
      <div style={abs(0, 0, { width: W, height: H, clipPath: clip, WebkitClipPath: clip })}>
        <Wipe x={M} y={690} k={k(t, C.chat + 0.05, 0.5)}>
          <div style={sans(64, c, { whiteSpace: "nowrap" })}>
            responde <span style={{ opacity: k(t, C.esquece, 0.3) }}>e esquece.</span>
          </div>
        </Wipe>
        <Rule x={M} y={800} w={chatLinha} color={c} />
      </div>
      <Rule x={M} y={800} w={600} color={c} opacity={0.14 * apaga} />
      {/* Linha 2: o cofundador guarda o contexto e faz a próxima entrega (desenhada pelo ponto). */}
      <div style={abs(M, 1060, { ...mono(22, c), opacity: k(t, C.cofundador - 0.15, 0.3) })}>Cofundador</div>
      <div style={abs(300, 1100, { ...mono(20, c), opacity: k(t, C.contexto, 0.35), lineHeight: 1.3 })}>Contexto<br />do negócio</div>
      <div style={abs(730, 1100, { ...mono(20, AMANHECER), opacity: k(t, C.entrega, 0.35), lineHeight: 1.3 })}>Próximo<br />passo</div>
      {t > C.contexto && <div style={abs(330 - 8, 1180 - 8 + 1, { width: 16, height: 16, borderRadius: 8, background: c })} />}
      {t > C.entrega + 0.35 && <div style={abs(760 - 10, 1180 - 10 + 1, { width: 20, height: 20, borderRadius: 10, background: AMANHECER })} />}
    </>
  );
}

/** Trilho desenhado pelo ponto (mundo): horizontal na cena 3, dobra para cima e vira a régua da conversa. */
function Trilho({ t, m, cam }: { t: number; m: Medidas; cam: number }) {
  if (t < C.cofundador || t > NOAR + 0.65) return null;
  const p = pontoEm(t, m, 0);
  const horizFim = t < PAN1 ? p.x : 1200;
  const horizIni = lerp(M, 1200, k(t, PAN1 + 0.2, 0.8, SUAVE));
  const vertTopo = t < PAN1 ? 1180 : t < PAN1 + 0.7 ? Math.min(1180, p.y) : 400;
  const some = 1 - k(t, NOAR, 0.55, SUAVE);
  const vertBase = lerp(1180, 1340, k(t, C.msg4, 0.6));
  const c = NOITE;
  return (
    <div style={abs(-cam, 0, { width: 2 * W + 200, height: H, opacity: some })}>
      <Rule x={horizIni} y={1179} w={horizFim - horizIni} color={c} />
      {t >= PAN1 && <Rule x={1199} y={vertTopo} w={2} h={vertBase - vertTopo} color={c} />}
    </div>
  );
}

function Conversa({ t, m }: { t: number; m: Medidas }) {
  if (t < PAN0 || t > C.continua + 0.38) return null;
  const c = NOITE;
  const head = k(t, C.msg1 - 0.2, 0.6); // "Nuvio" grande encolhe para cabeçalho quando a conversa começa
  const sai = k(t, NOAR, 0.35, SUAVE);
  // Aproximação em "com as fontes": a conversa inteira cresce em torno do trecho e volta.
  const zoom = k(t, C.fontes - 0.05, 0.55, SUAVE) * (1 - k(t, C.msg3a - 0.37, 0.5, SUAVE));
  const sc = 1 + 0.1 * zoom; // aproxima pouco e apaga o resto: o foco é o trecho, não a moldura
  const ox = 585, oy = 760;
  const dim = 1 - 0.75 * zoom;
  const msg = (who: string, y: number, at: number, children: React.ReactNode, ad = false, op = 1) => (
    <div style={{ opacity: op }}>
      <div style={abs(170, y, { ...mono(20, ad ? AMANHECER : c), opacity: k(t, at - 0.1, 0.3) })}>{who}</div>
      {!ad && <Rule x={120 - 7} y={y + 12} w={16} h={2} color={c} opacity={k(t, at, 0.3)} />}
      <Mask x={170} y={y + 44} inK={k(t, at, 0.5)} size={58}>
        {children}
      </Mask>
    </div>
  );
  const sub = (key: "nome" | "identidade" | "site" | "email", line: 0 | 1) => {
    const x = 170 + m.msg[key], w = m.msg[`${key}W`], y = 1080 + 44 + (line ? 70 : 0) + 64;
    return <Rule key={key} x={x} y={y} w={w * k(t, C[key], 0.3)} h={4} color={AMANHECER} opacity={1 - k(t, C.noar + 0.15, 0.3)} />;
  };
  return (
    <div style={abs(W - 0, 0, { width: W, height: H })}>
      {/* desloca com a câmera: o pai recebe translateX */}
      <div style={{ position: "absolute", inset: 0, opacity: 1 - sai, transform: `translateY(${-sai * 80}px)` }}>
        <div style={abs(lerp(170, M, head), lerp(440, 190, head), { ...mono(lerp(22, 20, head), AMANHECER), opacity: k(t, C.nuvio, 0.4) })}>
          <span style={{ border: `2px solid ${AMANHECER}`, padding: "6px 12px" }}>Demonstração</span>
          <span style={{ color: c, marginLeft: 20 }}>Startup fictícia</span>
        </div>
        <div style={abs(lerp(170, M, head), 0, { transformOrigin: "0 0", transform: `translateY(${lerp(520, 236, head)}px) scale(${lerp(1, 0.42, head)})` })}>
          <Mask x={0} y={0} inK={k(t, C.nuvio + 0.1, 0.5)} size={190}>
            <div style={serif(190, c)}>Nuvio</div>
          </Mask>
        </div>
        <div style={abs(0, 0, { width: W, height: H, transformOrigin: `${ox}px ${oy}px`, transform: `scale(${sc})` })}>
          {msg("Você", 440, C.msg1, <div style={sans(54, c, { width: 820 })}>Quero criar uma agenda para clínicas.</div>, false, dim)}
          {msg("Adremai", 640, C.msg2a, (
            <div style={serif(58, c, { whiteSpace: "normal", width: 830, lineHeight: 1.2 })}>
              Pesquisei o mercado.{" "}
              <span style={{ opacity: k(t, C.msg2b, 0.35) }}>
                A oferta está pronta, <span style={{ position: "relative" }}>com as fontes.<span style={{ position: "absolute", left: 0, bottom: -2, height: 4, width: `${k(t, C.fontes, 0.45) * 100}%`, background: AMANHECER }} /></span>
              </span>
            </div>
          ), true)}
          {msg("Você", 930, C.msg3a, <div style={sans(54, c)}>Gostei. <span style={{ opacity: k(t, C.msg3b, 0.25) }}>Segue.</span></div>, false, dim)}
          {msg("Adremai", 1080, C.msg4, (
            <div style={serif(MSG_SIZE, c, { lineHeight: "70px", opacity: 1 - k(t, NOAR, 0.06) })}>
              <div>{MSG_L1}</div>
              <div>
                e-mail já estão <span style={{ color: t > C.noar ? AMANHECER : c }}>no ar.</span>
              </div>
            </div>
          ), true)}
          {sub("nome", 0)}
          {sub("identidade", 0)}
          {sub("site", 0)}
          {sub("email", 1)}
        </div>
      </div>
    </div>
  );
}

/** As quatro entregas saem da mensagem e viram a faixa "No ar" do topo da noite. */
function Entregas({ t, m }: { t: number; m: Medidas }) {
  if (t < C.noar + 0.1 || t > FIM0 + 0.6) return null;
  const voo = k(t, NOAR, 0.7, SUAVE);
  const corK = k(t, C.continua + 0.03, 0.25);
  const cor = corK > 0.5 ? PAPEL : NOITE;
  const sai = k(t, FIM0, 0.5, SUAVE);
  const src: { x: number; y: number }[] = [
    { x: 170 + m.msg.nome, y: 1124 },
    { x: 170 + m.msg.identidade, y: 1124 },
    { x: 170 + m.msg.site, y: 1124 },
    { x: 170 + m.msg.email, y: 1194 },
  ];
  const words = ["Nome", "identidade", "site", "e-mail"];
  return (
    <>
      <div style={abs(M + 26, 248, { ...mono(STRIP_SIZE, AMANHECER), opacity: k(t, NOAR + 0.45, 0.3) * (1 - sai) })}>No ar</div>
      {words.map((w, i) => {
        const x = lerp(src[i].x, m.strip[i], voo), y = lerp(src[i].y, 248, voo);
        return (
          <div key={w} style={abs(x, y - sai * 40, { opacity: 1 - sai })}>
            <div style={{ ...serif(MSG_SIZE, cor), position: "absolute", top: 0, lineHeight: "70px", opacity: 1 - voo, transformOrigin: "0 0", transform: `scale(${lerp(1, 0.45, voo)})` }}>{w}</div>
            <div style={{ ...mono(STRIP_SIZE, cor), position: "absolute", top: 0, opacity: voo * 0.8 }}>{STRIP[i]}</div>
          </div>
        );
      })}
    </>
  );
}

const ITENS = ["Prospecção fria por e-mail", "Tweets sobre a empresa", "Anúncios na Meta", "Tarefas no Turno da noite"];
const LIGA = [0, 1, 3]; // "Ligue o que fizer sentido": três ligados, anúncios ficam desligados
const LIGA_T = [C.ligue + 0.33, C.ligue + 0.73, C.ligue + 1.13];

function Continua({ t }: { t: number }) {
  if (t < NOITE0 + 0.25 || t > FIM0 + 0.9) return null;
  const c = PAPEL;
  const troca = k(t, C.ritmo - 0.1, 0.45);
  const sai = k(t, FIM0, 0.5, SUAVE);
  const itT = [C.it1, C.it2, C.it3, C.it4];
  const regua = (1150 - 690) * k(t, C.continua + 0.78, 0.6) * (1 - k(t, FIM0 + 0.05, 0.55, SUAVE));
  const reguaTopo = lerp(690, 980, k(t, FIM0 + 0.05, 0.55, SUAVE));
  return (
    <>
      <Mask x={M} y={380} inK={k(t, C.continua + 0.18, 0.45)} outK={troca} size={104}>
        <div style={serif(104, c)}>E ele continua</div>
      </Mask>
      <Mask x={M} y={500} inK={k(t, C.continua + 0.43, 0.45)} outK={troca} size={104}>
        <div style={italic(104, AMANHECER)}>trabalhando.</div>
      </Mask>
      <Mask x={M} y={380} inK={troca} outK={sai} size={104}>
        <div style={serif(104, c)}>Você escolhe</div>
      </Mask>
      <Mask x={M} y={500} inK={k(t, C.ritmo + 0.15, 0.45)} outK={sai} size={104}>
        <div style={italic(104, AMANHECER)}>o ritmo.</div>
      </Mask>
      <Rule x={M + 47} y={reguaTopo} w={2} h={regua} color={c} />
      {ITENS.map((txt, i) => {
        const y = 720 + i * 130;
        const kk = k(t, itT[i], 0.45);
        const li = LIGA.indexOf(i);
        const on = li >= 0 ? k(t, LIGA_T[li], 0.22) : 0;
        const sw = k(t, C.ritmo + 0.2 + i * 0.12, 0.4) * (1 - sai);
        const off = li < 0 ? k(t, C.ligue + 1.28, 0.5) : 0;
        const saiI = k(t, FIM0 + i * 0.05, 0.4, SUAVE);
        return (
          <div key={txt} style={{ opacity: 1 - saiI, transform: `translateX(${-saiI * 50}px)` }}>
            <Wipe x={170} y={y} k={kk}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 22, opacity: 1 - 0.55 * off }}>
                <span style={mono(20, AMANHECER)}>{String(i + 1).padStart(2, "0")}</span>
                <span style={sans(44, c, { whiteSpace: "nowrap" })}>{txt}</span>
              </div>
            </Wipe>
            {/* Interruptor: aparece em "Você escolhe o ritmo"; liga no clique. */}
            {sw > 0 && (
              <div style={abs(850, y + 2, { width: 104, height: 54, borderRadius: 27, border: `2px solid ${c}`, background: on > 0.5 ? AMANHECER : "transparent", borderColor: on > 0.5 ? AMANHECER : c, opacity: sw * (1 - 0.5 * off), transform: `translateX(${(1 - sw) * 30}px)` })}>
                <div style={abs(lerp(6, 54, on), 5, { width: 40, height: 40, borderRadius: 20, background: on > 0.5 ? NOITE : c })} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

function Fechamento({ t }: { t: number }) {
  if (t < C.fecho - 0.1) return null;
  const c = PAPEL;
  const wm = k(t, C.wordmark - 0.4, 0.65, SUAVE);
  const org = k(t, C.trabalha, 0.9); // a segunda frase "se organiza": entra solta e aperta o espaçamento
  return (
    <>
      <Mask x={M} y={560} inK={k(t, C.fecho + 0.05, 0.6)} size={92}>
        <div style={serif(92, c)}>Enquanto você vive,</div>
      </Mask>
      <Mask x={M} y={665} inK={k(t, C.trabalha - 0.1, 0.55)} size={92}>
        <div style={serif(92, c, { letterSpacing: `${lerp(0.08, -0.018, org)}em` })}>seu cofundador</div>
      </Mask>
      <Mask x={M} y={770} inK={k(t, C.trabalha + 0.25, 0.55)} size={92}>
        <div style={italic(92, AMANHECER, { letterSpacing: `${lerp(0.08, -0.02, org)}em` })}>trabalha.</div>
      </Mask>
      {/* Wordmark oficial: revelado da esquerda até o ponto, que já está lá. */}
      <div style={abs(M, 1110, { width: 640, height: 640 * (1665 / 7812), clipPath: `inset(-10% ${(1 - wm) * 100}% -10% 0)` })}>
        <Img src={staticFile("brand/wordmark.svg")} style={{ width: 640, height: 640 * (1665 / 7812) }} />
      </div>
      <Mask x={M} y={1290} inK={k(t, C.ideia, 0.5)} size={44}>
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
    <div style={abs(M, 1420, { width: 840, opacity: a, transform: `translateY(${(1 - a) * 8}px)` })}>
      <div style={sans(44, tinta(t), { lineHeight: 1.3 })}>{cue.text}</div>
    </div>
  );
}

/** Escala da câmera: sobe até +3,5% ao longo de cada bloco e volta a 1 nos primeiros 0,4 s do bloco seguinte. */
const BLOCOS = [0, C.kicker, C.diferenca, PAN0, C.msg1 - 0.3, NOITE0, FIM0, TL.duration];
function empurrao(t: number) {
  const A = 0.035, VOLTA = 0.4;
  let i = 0;
  while (i < BLOCOS.length - 2 && t >= BLOCOS[i + 1]) i++;
  const b0 = BLOCOS[i], b1 = BLOCOS[i + 1];
  const sobe = (x: number) => 1 + A * Easing.inOut(Easing.quad)(Math.min(1, Math.max(0, x)));
  if (i > 0 && t < b0 + VOLTA) {
    const fimAnterior = sobe(1);
    const q = Easing.inOut(Easing.cubic)((t - b0) / VOLTA);
    return fimAnterior + (1 - fimAnterior) * q;
  }
  return sobe((t - (i > 0 ? b0 + VOLTA : b0)) / (b1 - (i > 0 ? b0 + VOLTA : b0)));
}

export const EditorialCinetico = () => {
  const frame = useCurrentFrame();
  const t = frame / EC_FPS;
  const m = useEditorial();
  if (!m) return <AbsoluteFill style={{ background: NOITE }} />;
  const cam = interpolate(t, [PAN0, PAN1], [0, W], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: SUAVE });
  const p = pontoEm(t, m, cam);
  const pontoVisivel = 1 - k(t, C.wordmark + 0.05, 0.2);
  const pontoCor = AMANHECER;
  const z = empurrao(t);
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <Fundo t={t} />
      {/* Câmera viva: empurrão lento em cada bloco, que volta durante a transição seguinte (sem balanço). */}
      <AbsoluteFill style={{ transform: `scale(${z})`, transformOrigin: "50% 45%" }}>
      {/* Cenas 1–3 no mundo à esquerda; 4 em diante à direita (a panorâmica acontece em 19,0–19,8 s). */}
      <div style={abs(-cam, 0, { width: W, height: H })}>
        <Abertura t={t} />
        <Cofundador t={t} />
        <Diferenca t={t} />
      </div>
      <Trilho t={t} m={m} cam={cam} />
      <div style={abs(-cam, 0, { width: 2 * W, height: H })}>
        <Conversa t={t} m={m} />
      </div>
      <Entregas t={t} m={m} />
      <Continua t={t} />
      <Fechamento t={t} />
      {p.r > 0.5 && pontoVisivel > 0 && (
        <div style={abs(p.x - p.r, p.y - p.r, { width: 2 * p.r, height: 2 * p.r, borderRadius: p.r, background: pontoCor, opacity: pontoVisivel })} />
      )}
      </AbsoluteFill>
      <Legenda t={t} />
      <Audio src={staticFile("teste-editorial-cinetico/mix.wav")} />
    </AbsoluteFill>
  );
};

/** Capa tipográfica 1080×1920 (sem gravura), coerente com o vídeo: o "Não." e o ponto que vira assinatura. */
export const EditorialCineticoCapa = () => {
  const m = useEditorial();
  if (!m) return <AbsoluteFill style={{ background: NOITE }} />;
  return (
    <AbsoluteFill style={{ background: NOITE }}>
      <Img src={staticFile("carrossel/grao-claro.png")} style={abs(0, 0, { width: W, height: H, objectFit: "cover" })} />
      <div style={abs(M, 470, mono(24, PAPEL, { opacity: 0.6 }))}>Comece por aqui</div>
      <div style={abs(M, 530, serif(150, PAPEL))}>O que é</div>
      <div style={abs(M, 690, italic(150, AMANHECER))}>o Adremai.</div>
      <Rule x={M} y={940} w={W - 2 * M} color={PAPEL} />
      <div style={abs(M - PONTO_R, 940 - PONTO_R + 1, { width: 2 * PONTO_R, height: 2 * PONTO_R, borderRadius: PONTO_R, background: AMANHECER })} />
      <div style={abs(M, 990, sans(44, PAPEL, { width: 860, opacity: 0.85 }))}>Seu cofundador de IA.<br />Da ideia à empresa no ar.</div>
      <div style={abs(M, 1290, { width: 420, height: 420 * (1665 / 7812) })}>
        <Img src={staticFile("brand/wordmark.svg")} style={{ width: 420, height: 420 * (1665 / 7812) }} />
      </div>
    </AbsoluteFill>
  );
};
