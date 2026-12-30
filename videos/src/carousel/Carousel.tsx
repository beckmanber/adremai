// Carrossel do Instagram (1080×1350, 4:5) no kit visual v3 (fundador, 07/12/2026): UMA capa editorial (gravura
// da biblioteca, só na tela 1) + miolo suíço (fundo plano, tipografia, grid de 72 px, filetes, numeração mono e
// geometria vetorial abstrata). Zero imagens no miolo, inclusive no fechamento. Sem barra de progresso, seta,
// gradiente ou faixa de logo: @ADREMAI em mono é a identificação. Regras puras em ./plan.ts.
import { useEffect, useState } from "react";
import { AbsoluteFill, continueRender, delayRender, Img, staticFile } from "remotion";
import { MONO, SANS, useFonts } from "../reels/kit";
import { AMANHECER, CAPAS, capaValida, corDoIndice, corDoTexto, type Fundo, NOITE, PAPEL, planoDeFundos, tamanhoQueCabe } from "./plan";

import type { CarouselSlide } from "../../../src/lib/content/carousel";
export type { CarouselSlide };

/** `capa`: gravura 1–7 de videos/public/carrossel (rodízio `carouselCoverFor`). Padrão: 7. */
export type CarouselProps = { slides: CarouselSlide[]; index: number; handle: string; capa?: number };

const W = 1080;
const H = 1350;
const M = 72; // margem-base
const LARGURA = W - 2 * M; // 936: as 6 colunas
const TOPO = 185; // título do miolo (layouts.json)
const BASE_CONTEUDO = 1210; // acima do filete do rodapé (1252)

// Títulos: a instância estática do kit (Fraunces 400, opsz 100, SOFT 10, WONK 0). A variável do bundle dos
// Reels não fixa o opsz e sai pesada demais para o carrossel.
const SERIF_CARROSSEL = "Fraunces Carrossel";
const serif: React.CSSProperties = { fontFamily: `"${SERIF_CARROSSEL}", "Fraunces", serif`, fontWeight: 400, letterSpacing: "-0.015em" };

function useSerifDoKit() {
  const [handle] = useState(() => delayRender("Fraunces opsz100 do carrossel"));
  useEffect(() => {
    const face = new FontFace(SERIF_CARROSSEL, `url(${staticFile("fonts/fraunces-400-opsz100.ttf")})`, { weight: "400" });
    face.load()
      .then((f) => document.fonts.add(f))
      .catch((err) => console.error(err))
      .finally(() => continueRender(handle));
  }, [handle]);
}
const sans: React.CSSProperties = { fontFamily: `"${SANS}"`, fontWeight: 400 };
const mono: React.CSSProperties = { fontFamily: `"${MONO}"`, fontWeight: 400, textTransform: "uppercase", letterSpacing: "0.02em" };
const abs = (left: number, top: number, extra: React.CSSProperties = {}): React.CSSProperties => ({ position: "absolute", left, top, ...extra });

/** Linhas que um texto corrido ocupa (estimativa: ~0,5 em por caractere na sans). */
const linhasDe = (texto: string, largura: number, size: number) => Math.max(1, Math.ceil((texto.length * size * 0.5) / largura));
const dois = (n: number) => String(n).padStart(2, "0");

const Filete = ({ x = M, y, w = LARGURA, c, peso = 0.9 }: { x?: number; y: number; w?: number; c: string; peso?: number }) => (
  <div style={abs(x, y, { width: w, borderTop: `${peso}px solid ${c}` })} />
);

const Cabecalho = ({ n, rotulo, c }: { n: number; rotulo: string; c: string }) => (
  <>
    <div style={abs(M, 67, { ...mono, fontSize: 20, color: c })}>{dois(n)}{rotulo ? ` / ${rotulo}` : ""}</div>
    <div style={{ ...mono, position: "absolute", right: M, top: 67, fontSize: 20, color: c }}>@ADREMAI</div>
    <Filete y={112} c={c} peso={1} />
  </>
);

const Rodape = ({ n, total, c }: { n: number; total: number; c: string }) => (
  <>
    <Filete y={1252} c={c} peso={0.8} />
    <div style={abs(M, 1280, { ...mono, fontSize: 18, color: c })}>ADREMAI / DA IDEIA À EMPRESA NO AR</div>
    <div style={{ ...mono, position: "absolute", right: M, top: 1280, fontSize: 18, color: c }}>{dois(n)} / {dois(total)}</div>
  </>
);

/** Título do miolo: devolve o elemento e onde ele termina. */
function titulo(linhas: string[], c: string, max = 96, largura = LARGURA, topo = TOPO) {
  const size = tamanhoQueCabe(linhas, largura, max);
  const lead = Math.round(size * 1.08);
  const el = (
    <div style={abs(M, topo, { ...serif, width: largura, fontSize: size, lineHeight: `${lead}px`, color: c })}>
      {linhas.map((l, i) => <div key={i}>{l}</div>)}
    </div>
  );
  return { el, fim: topo + linhas.length * lead, altura: linhas.length * lead };
}

const alturaApoio = (texto: string | undefined, largura = 780, size = 33) => (texto ? linhasDe(texto, largura, size) * Math.round(size * 1.33) : 0);

function apoio(texto: string | undefined, top: number, c: string, largura = 780, size = 33) {
  if (!texto) return { el: null, fim: top };
  const lead = Math.round(size * 1.33);
  return {
    el: <div style={abs(M, top, { ...sans, width: largura, fontSize: size, lineHeight: `${lead}px`, color: c })}>{texto}</div>,
    fim: top + alturaApoio(texto, largura, size),
  };
}

/** Lista editorial (Miolo_03): filete, índice mono, título serif, apoio sans. */
function ListaEditorial({ itens, top, bg }: { itens: { title: string; text: string }[]; top: number; bg: Fundo }) {
  const c = corDoTexto(bg);
  const temTexto = itens.some((i) => i.text);
  const altura = Math.min(temTexto ? 186 : 128, Math.floor((BASE_CONTEUDO - top) / Math.max(1, itens.length)));
  return (
    <>
      {itens.map((it, i) => {
        const y = top + i * altura;
        const ts = Math.min(tamanhoQueCabe([it.title], 768, 47, 30), Math.floor(altura * (temTexto ? 0.24 : 0.4)));
        const ultimo = i === itens.length - 1;
        return (
          <div key={i}>
            <Filete y={y} c={c} />
            <div style={abs(M, y + 32, { ...mono, fontSize: 22, color: ultimo && bg === NOITE ? AMANHECER : c })}>{dois(i + 1)}</div>
            <div style={abs(240, y + 24, { ...serif, width: 768, fontSize: ts, lineHeight: `${Math.round(ts * 1.2)}px`, color: c, whiteSpace: "nowrap" })}>{it.title}</div>
            {it.text && (
              <div style={abs(240, y + 24 + Math.round(ts * 1.2) + 10, { ...sans, width: 768, fontSize: altura < 170 ? 26 : 29, lineHeight: 1.22, color: c })}>{it.text}</div>
            )}
          </div>
        );
      })}
    </>
  );
}

/** Dois eixos (Miolo_04): grade 2×N ancorada no rodapé. */
function DoisEixos({ itens, bg, minTop }: { itens: { title: string; text: string }[]; bg: Fundo; minTop: number }) {
  const c = corDoTexto(bg);
  const linhas = Math.ceil(itens.length / 2);
  const passo = Math.min(290, Math.floor((BASE_CONTEUDO - minTop) / linhas));
  const top = BASE_CONTEUDO - linhas * passo;
  return (
    <>
      {itens.map((it, i) => {
        const x = M + (i % 2) * 480;
        const y = top + Math.floor(i / 2) * passo;
        const ts = tamanhoQueCabe([it.title], 432, 44, 30);
        return (
          <div key={i}>
            <Filete x={x} y={y} w={432} c={c} />
            <div style={abs(x, y + 28, { ...mono, fontSize: 20, color: corDoIndice(bg) })}>{dois(i + 1)}</div>
            <div style={abs(x, y + 76, { ...serif, width: 432, fontSize: ts, lineHeight: `${Math.round(ts * 1.18)}px`, color: c, whiteSpace: "nowrap" })}>{it.title}</div>
            {it.text && <div style={abs(x, y + 145, { ...sans, width: 410, fontSize: 27, lineHeight: "35px", color: c })}>{it.text}</div>}
          </div>
        );
      })}
    </>
  );
}

/** Rótulos em grade (tipografia dominante): cada item com índice mono e palavra serif. */
function Rotulos({ itens, bg }: { itens: string[]; bg: Fundo }) {
  const c = corDoTexto(bg);
  const maior = Math.max(...itens.map((p) => p.length));
  const cols = maior <= 14 ? 3 : maior <= 24 ? 2 : 1;
  const largura = cols === 3 ? 296 : cols === 2 ? 456 : LARGURA;
  const passoX = largura + 24;
  const size = cols === 3 ? 42 : cols === 2 ? 38 : 34;
  const passoY = cols === 1 ? 104 : 168;
  const top = BASE_CONTEUDO - Math.ceil(itens.length / cols) * passoY;
  return (
    <>
      {itens.map((p, i) => {
        const x = M + (i % cols) * passoX;
        const y = top + Math.floor(i / cols) * passoY;
        return (
          <div key={i}>
            <Filete x={x} y={y} w={largura} c={c} />
            <div style={abs(x, y + 26, { ...mono, fontSize: 20, color: corDoIndice(bg) })}>{dois(i + 1)}</div>
            <div style={abs(cols === 1 ? x + 96 : x, cols === 1 ? y + 18 : y + 66, { ...serif, width: cols === 1 ? largura - 96 : largura, fontSize: size, lineHeight: 1.18, color: c })}>{p}</div>
          </div>
        );
      })}
    </>
  );
}

/** Elipses que crescem a partir de um ponto (Miolo_02), contidas entre o texto e o rodapé. */
function Elipses({ topoLivre }: { topoLivre: number }) {
  const cy = 940;
  const limite = Math.min(cy - topoLivre, BASE_CONTEUDO - 20 - cy);
  const aneis: number[] = [];
  for (let i = 0; 75 + i * 10 <= limite && i < 22; i++) aneis.push(i);
  if (aneis.length < 5) return null;
  return (
    <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
      {aneis.map((i) => <ellipse key={i} cx={708} cy={cy} rx={140 + i * 18} ry={75 + i * 10} fill="none" stroke={NOITE} strokeWidth={i % 4 === 0 ? 2 : 1} />)}
      <circle cx={708} cy={cy} r={35} fill={NOITE} />
    </svg>
  );
}

/** Limiar em linhas (Miolo_05): arcos concêntricos e um retângulo Amanhecer. Desenho abstrato, não logo. */
const Arco = () => (
  <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
    {Array.from({ length: 21 }, (_, i) => {
      const x0 = 72 + i * 8, x1 = 547 - i * 8, r = (x1 - x0) / 2, top = 734 + i * 8 + r;
      return <path key={i} d={`M${x0} 1200 L${x0} ${top} A${r} ${r} 0 0 1 ${x1} ${top} L${x1} 1200`} fill="none" stroke={NOITE} strokeWidth={i % 5 === 0 ? 1.7 : 1} />;
    })}
    <rect x={287} y={1051} width={40} height={149} fill={AMANHECER} />
  </svg>
);

/** Tela 1: a única gravura, em sangria integral, sem grão extra, texto na área vazia de capas.json. */
function Capa({ s, capa }: { s: CarouselSlide; capa: number }) {
  const c = CAPAS[capa];
  const corpo = "body" in s ? s.body : undefined;
  const limite = capa === 1 ? 490 : 560;
  const gap = c.bodyY - c.titleY - 2 * c.titleLead;
  const largCorpo = Math.min(c.width, capa === 1 ? 430 : 720);
  const corpoAltura = corpo ? linhasDe(corpo, largCorpo, c.bodySize) * Math.round(c.bodySize * 1.33) : 0;
  let size = tamanhoQueCabe(s.title, c.width, c.titleSize, 64);
  while (size > 64 && c.titleY + s.title.length * Math.round(size * 1.08) + (corpo ? gap + corpoAltura : 0) > limite) size -= 2;
  const lead = Math.round(size * 1.08);
  return (
    <AbsoluteFill>
      <Img src={staticFile(`carrossel/capa-${dois(capa)}.jpg`)} style={{ position: "absolute", inset: 0, width: W, height: H, objectFit: "cover" }} />
      <div style={abs(c.x, c.tagY, { ...mono, fontSize: capa === 1 ? 22 : 20, color: c.color })}>@ADREMAI</div>
      <div style={abs(c.x, c.titleY, { ...serif, width: c.width, fontSize: size, lineHeight: `${lead}px`, color: c.color })}>
        {s.title.map((l, i) => <div key={i}>{l}</div>)}
      </div>
      {corpo && (
        <div style={abs(c.x, c.titleY + s.title.length * lead + gap, { ...sans, width: largCorpo, fontSize: c.bodySize, lineHeight: `${Math.round(c.bodySize * 1.33)}px`, color: c.color })}>{corpo}</div>
      )}
    </AbsoluteFill>
  );
}

export const CarouselSlideView = ({ slides, index, capa }: CarouselProps) => {
  useFonts();
  useSerifDoKit();
  const s = slides[index];
  if (index === 0) return <Capa s={s} capa={capaValida(capa)} />;

  const total = slides.length;
  const n = index + 1;
  const bg = planoDeFundos(slides)[index] ?? PAPEL;
  const c = corDoTexto(bg);
  const rotulo = "kicker" in s ? s.kicker.toUpperCase() : s.kind === "fechamento" ? "SEU PRÓXIMO PASSO" : "";

  const miolo = (() => {
    switch (s.kind) {
      case "gancho":
      case "afirmacao": {
        // Amanhecer: texto no alto e elipses embaixo. Papel/Noite sem forma: tipografia dominante ancorada
        // embaixo (pôster suíço), para a frase curta não deixar a metade de baixo vazia.
        const tag = s.kind === "afirmacao" ? s.tag : undefined;
        const max = bg === AMANHECER ? 100 : 105;
        const lead = Math.round(tamanhoQueCabe(s.title, LARGURA, max) * 1.08);
        const bloco = s.title.length * lead + (s.body ? 36 + alturaApoio(s.body, 760) : 0);
        const topo = bg === AMANHECER ? TOPO : Math.max(TOPO, (tag ? 1100 : 1190) - bloco);
        const t = titulo(s.title, c, max, LARGURA, topo);
        const a = apoio(s.body, t.fim + 36, c, 760);
        return (
          <>
            {bg === AMANHECER && <Elipses topoLivre={a.fim + 60} />}
            {t.el}
            {a.el}
            {tag && bg !== AMANHECER && (
              <>
                <Filete y={1150} c={c} />
                <div style={abs(M, 1172, { ...mono, fontSize: 20, color: corDoIndice(bg) })}>{tag}</div>
              </>
            )}
          </>
        );
      }
      case "problema": {
        const t = titulo(s.title, c, 100);
        const a = apoio(s.body, t.fim + 32, c);
        return (
          <>
            {t.el}
            {a.el}
            <Rotulos itens={s.pills} bg={bg} />
          </>
        );
      }
      case "passos": {
        const t = titulo(s.title, c, s.steps.length > 4 ? 80 : 96);
        return (
          <>
            {t.el}
            <ListaEditorial itens={s.steps} top={Math.max(t.fim + 56, 420)} bg={bg} />
          </>
        );
      }
      case "lista": {
        const t = titulo(s.title, c, s.items.length > 4 ? 80 : 96);
        const grade = s.items.length >= 2 && s.items.length <= 4 && s.items.every((i) => i.title.length <= 18 && i.text.length <= 60);
        return (
          <>
            {t.el}
            {grade ? <DoisEixos itens={s.items} bg={bg} minTop={t.fim + 80} /> : <ListaEditorial itens={s.items} top={Math.max(t.fim + 56, 420)} bg={bg} />}
          </>
        );
      }
      case "fechamento": {
        const t = titulo(s.title, c, 105);
        const ctaSize = Math.max(28, Math.min(43, Math.floor((386 * 2) / (s.cta.length * 0.5))));
        return (
          <>
            {t.el}
            <Arco />
            <Filete x={622} y={895} w={386} c={NOITE} />
            <div style={abs(622, 928, { ...serif, width: 386, fontSize: 43, lineHeight: "50px", color: NOITE })}>Da ideia<br />à empresa no ar.</div>
            <div style={abs(622, 1092, { ...mono, fontSize: 20, color: NOITE })}>Agora</div>
            <div style={abs(622, 1134, { ...sans, width: 386, fontSize: ctaSize, lineHeight: 1.2, color: NOITE })}>{s.cta}</div>
          </>
        );
      }
    }
  })();

  return (
    <AbsoluteFill style={{ backgroundColor: bg }}>
      {/* Manual v3, p. 10: grão escuro no Papel e no Amanhecer, claro na Noite; sempre abaixo do texto. */}
      <Img src={staticFile(bg === NOITE ? "carrossel/grao-claro.png" : "carrossel/grao-escuro.png")} style={{ position: "absolute", left: 0, top: 0, width: W, height: H }} />
      <Cabecalho n={n} rotulo={rotulo} c={c} />
      {miolo}
      <Rodape n={n} total={total} c={c} />
    </AbsoluteFill>
  );
};

export const CAROUSEL_SIZE = { width: W, height: H };
