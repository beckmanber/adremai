// Visuais alternativos do estilo "cinético" (fundador, 18/11/2026: "todo dia está se repetindo o mesmo template
// de vídeo... temos que variar diariamente"). Cada tipo de cena com mais de um visual troca de visual a cada dia
// (rodízio pela data do post, `lookIndex`), então dois Reels seguidos nunca abrem nem contrastam do mesmo jeito.
// Mesmas regras de marca dos heróis de `scenes.tsx`: laranja como único acento, sem degradê, sem número
// inventado, frase sempre inteira na tela.
import { Easing } from "remotion";
import type { Scene } from "../../../src/lib/content/script";
import {
  AfirmacaoGigante, ContrasteMedidor, CINE_SCENES, Dot, fitSans, fitSerif, fullText, GanchoParede, HEADER_H, markWords, PassosEsteira,
  wrapMarked, type HeroProps,
} from "./scenes";
import { AppCard, AppIcon, Burst, CheckDot, GLOW, HERO_TOP, HERO_W, HERO_X, INK, lerp, Notice, ORANGE, ORANGE_SOFT, PALETTE, Pill, pop, prog, SANS, SERIF, wrap } from "./kit";

const plainOf = (lines: { w: string }[][]) => lines.map((l) => l.map((x) => x.w).join(" "));

// ------------------------------------------------------------------ gancho: tipografia gigante, palavra a palavra

const GanchoTipografia = ({ scene, u, at, theme }: HeroProps<"gancho">) => {
  const p = PALETTE[theme];
  const text = fullText(scene.linhas);
  const enf = at.enfase ?? 1;
  const lines = wrapMarked(markWords(text, scene.enfase), text.length <= 30 ? 12 : text.length <= 56 ? 16 : 20);
  const size = Math.min(fitSerif(plainOf(lines), 150, 920), Math.floor(720 / (lines.length * 1.02)));
  const lh = Math.round(size * 1.02);
  const top = 880 - (lines.length * lh) / 2;
  const lit = prog(u, enf, 0.3);
  const mark = /\?["”]?$/.test(text) ? "?" : "“";
  let n = 0;
  return (
    <>
      {/* sinal gigante ao fundo (pergunta ou fala), só textura */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 260, textAlign: "center", fontFamily: SERIF, fontSize: 1100, lineHeight: "1100px", color: theme === "claro" ? "#EFE9E2" : "#1C1A18", scale: lerp(1.15, 1, prog(u, 0, 1.6, Easing.out(Easing.cubic))) }}>{mark}</div>
      {scene.rotulo && (
        <div style={{ position: "absolute", left: 0, right: 0, top: top - 110, display: "flex", justifyContent: "center" }}>
          <Pill u={u} at={0.1} text={scene.rotulo} tone="contorno" size={30} />
        </div>
      )}
      <div style={{ position: "absolute", left: 0, right: 0, top, textAlign: "center", fontFamily: SERIF, fontSize: size, lineHeight: `${lh}px`, color: p.ink }}>
        {lines.map((l, i) => (
          <div key={i} style={{ whiteSpace: "nowrap" }}>
            {l.map((x, j) => {
              const k = pop(u, 0.12 + n++ * 0.07, 13);
              return (
                <span key={j} style={{
                  display: "inline-block", whiteSpace: "pre", opacity: Math.min(1, k * 2), translate: `0px ${(1 - Math.min(1, k)) * -60}px`,
                  color: x.key && lit > 0 ? ORANGE : p.ink, textShadow: x.key && lit > 0 ? GLOW : undefined, scale: x.key ? 1 + 0.08 * Math.sin(Math.PI * lit) : 1,
                }}>{j ? " " : ""}{x.key ? x.w : <Dot text={x.w} />}</span>
              );
            })}
          </div>
        ))}
      </div>
      {/* traço que sublinha a frase quando a ênfase acende */}
      <div style={{ position: "absolute", left: 540 - 180, top: top + lines.length * lh + 36, width: 360 * prog(u, enf, 0.5, Easing.inOut(Easing.cubic)), height: 14, borderRadius: 7, backgroundColor: ORANGE }} />
      <Burst u={u} at={enf} x={540} y={top + lines.length * lh + 42} n={12} r={160} />
    </>
  );
};

// ------------------------------------------------------------------ gancho: caixa de pergunta sendo digitada

const GanchoBusca = ({ scene, u, at, theme }: HeroProps<"gancho">) => {
  const p = PALETTE[theme];
  const text = fullText(scene.linhas);
  const enf = at.enfase ?? 1;
  const lines = wrapMarked(markWords(text, scene.enfase), 22);
  const size = Math.min(fitSans(plainOf(lines), 64, 760), Math.floor(380 / (lines.length * 1.2)));
  // Digitação rápida (termina antes da ênfase): quem assiste no mudo lê a frase inteira cedo.
  const typedChars = Math.floor(Math.max(0, u - 0.25) * Math.max(34, text.length / Math.max(0.6, enf - 0.45)));
  const lit = prog(u, enf, 0.3);
  const boxY = 600;
  const boxH = lines.length * size * 1.2 + 190;
  const k = pop(u, 0.05, 12);
  const sent = prog(u, enf, 0.3);
  // Posição de cada palavra no texto digitado (linha a linha), para mostrar só o que já foi digitado.
  const typed: { text: string; key: boolean; start: number }[][] = [];
  let total = 0;
  for (const l of lines) {
    const row: { text: string; key: boolean; start: number }[] = [];
    l.forEach((x, j) => { const text = (j ? " " : "") + x.w; row.push({ text, key: x.key, start: total }); total += text.length; });
    typed.push(row);
    total += 1; // quebra de linha conta como o espaço entre as palavras
  }
  total -= 1;
  const done = typedChars >= total;
  const cursorLine = Math.max(0, typed.findIndex((l) => l[l.length - 1].start + l[l.length - 1].text.length >= typedChars));
  return (
    <>
      {scene.rotulo && (
        <div style={{ position: "absolute", left: HERO_X, top: boxY - 90 }}>
          <Pill u={u} at={0.05} text={scene.rotulo} tone="tinta" size={28} />
        </div>
      )}
      <div style={{
        position: "absolute", left: HERO_X, top: boxY, width: HERO_W, height: boxH, boxSizing: "border-box", padding: "44px 48px", borderRadius: 44,
        backgroundColor: p.card, border: `3px solid ${lit > 0 ? ORANGE : p.border}`, boxShadow: lit > 0 ? `${p.shadow}, ${GLOW}` : p.shadow,
        opacity: Math.min(1, k * 2), scale: lerp(0.9, 1, Math.min(1, k)),
      }}>
        <div style={{ display: "flex", gap: 18, alignItems: "center", marginBottom: 24 }}>
          <AppIcon glyph="a" size={52} />
          <div style={{ display: "flex", gap: 10 }}>{[0, 1, 2].map((i) => <div key={i} style={{ width: 70 - i * 14, height: 12, borderRadius: 6, backgroundColor: p.faint }} />)}</div>
        </div>
        <div style={{ fontFamily: SANS, fontSize: size, lineHeight: `${Math.round(size * 1.2)}px`, fontWeight: 700, color: p.ink }}>
          {typed.map((l, i) => (
            <div key={i} style={{ whiteSpace: "pre" }}>
              {l.map((x, j) => {
                const shown = x.text.slice(0, Math.max(0, typedChars - x.start));
                return shown ? <span key={j} style={{ color: x.key && lit > 0 ? ORANGE : p.ink }}>{shown}</span> : null;
              })}
              {!done && i === cursorLine && <span style={{ display: "inline-block", width: 5, height: size, marginLeft: 4, verticalAlign: "middle", backgroundColor: ORANGE }} />}
            </div>
          ))}
        </div>
        {/* botão de enviar, pressionado na ênfase */}
        <div style={{
          position: "absolute", right: 34, bottom: 30, width: 76, height: 76, borderRadius: 38, backgroundColor: done ? ORANGE : p.faint, display: "flex", alignItems: "center", justifyContent: "center",
          scale: 1 - 0.18 * Math.sin(Math.PI * sent), boxShadow: done ? GLOW : undefined,
        }}>
          <svg width={36} height={36} viewBox="0 0 36 36"><path d="M18 30 L18 7 M8 16 L18 6 L28 16" fill="none" stroke={INK} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" /></svg>
        </div>
      </div>
      {/* respostas chegando (só forma, sem texto inventado) */}
      {[0, 1, 2].map((i) => {
        const kk = pop(u, enf + 0.25 + i * 0.16, 12);
        if (kk <= 0) return null;
        return (
          <div key={i} style={{
            position: "absolute", left: HERO_X + 40, width: HERO_W - 80, top: boxY + boxH + 44 + i * 120, height: 96, boxSizing: "border-box", padding: "0 30px", borderRadius: 28,
            backgroundColor: p.card, border: `2px solid ${i === 0 ? ORANGE : p.border}`, display: "flex", alignItems: "center", gap: 22, opacity: Math.min(1, kk * 2) * (1 - i * 0.18),
            translate: `0px ${(1 - Math.min(1, kk)) * 50}px`, boxShadow: p.shadow,
          }}>
            <div style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: i === 0 ? ORANGE : p.faint }} />
            <div style={{ flex: 1 }}>
              <div style={{ width: `${78 - i * 12}%`, height: 14, borderRadius: 7, backgroundColor: p.faint }} />
              <div style={{ width: `${52 - i * 8}%`, height: 14, borderRadius: 7, backgroundColor: p.faint, marginTop: 12 }} />
            </div>
          </div>
        );
      })}
    </>
  );
};

// ------------------------------------------------------------------ contraste: duas fichas, uma sai e outra assume

const ContrasteCartas = ({ scene, u, at, theme }: HeroProps<"contraste">) => {
  const p = PALETTE[theme];
  const aLines = wrap(scene.antes.texto, 28);
  const bLines = wrap(scene.depois.texto, 28);
  const size = Math.min(fitSans([...aLines, ...bLines], 50, HERO_W - 120), 50);
  const lh = Math.round(size * 1.28);
  const aH = aLines.length * lh + 150;
  const aY = 590;
  const bY = aY + aH + 46;
  const ka = pop(u, at.antes, 12);
  const kb = pop(u, at.depois, 11);
  const out = prog(u, (at.descarta ?? 99) + 0.3, 0.45, Easing.inOut(Easing.cubic));
  const strike = prog(u, at.descarta, 0.4, Easing.inOut(Easing.cubic));
  const card = (y: number, k: number, lines: string[], label: string, good: boolean, extra: React.CSSProperties) => (
    <div style={{
      position: "absolute", left: HERO_X, width: HERO_W, top: y, boxSizing: "border-box", padding: "40px 48px", borderRadius: 38,
      backgroundColor: good ? (theme === "claro" ? "white" : p.card) : p.card, border: `${good ? 4 : 2}px solid ${good ? ORANGE : p.border}`,
      boxShadow: good ? `${p.shadow}, ${GLOW}` : p.shadow, opacity: Math.min(1, k * 2), ...extra,
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontFamily: SANS, fontSize: 26, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: good ? ORANGE : p.sub }}>{label}</div>
        {good ? <CheckDot u={u} at={(at.depois ?? 0) + 0.3} theme={theme} size={52} /> : <div style={{ width: 52, height: 52, borderRadius: 26, border: `3px solid ${p.border}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 30, fontWeight: 800, color: p.sub }}>×</div>}
      </div>
      <div style={{ fontFamily: SANS, fontSize: size, lineHeight: `${lh}px`, fontWeight: 700, color: p.ink, marginTop: 16 }}>
        {lines.map((l, i) => (
          <div key={i} style={{ position: "relative", display: "table" }}>
            {l}
            {!good && strike > 0 && <div style={{ position: "absolute", left: -6, top: "54%", height: 6, borderRadius: 3, width: `calc(${Math.max(0, Math.min(1, strike * lines.length - i)) * 100}% + 12px)`, backgroundColor: ORANGE }} />}
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <>
      <div style={{ position: "absolute", left: HERO_X, right: HERO_X, top: 470, fontFamily: SERIF, fontSize: 60, lineHeight: "66px", color: p.ink, opacity: prog(u, at.titulo, 0.4), translate: `0px ${(1 - prog(u, at.titulo, 0.4)) * 20}px` }}>
        <Dot text={scene.titulo} />
      </div>
      {card(aY, ka, aLines, scene.antes.rotulo, false, {
        translate: `0px ${(1 - Math.min(1, ka)) * 80 - out * 20}px`, scale: lerp(1, 0.9, out), rotate: `${-3 * out}deg`, filter: out > 0 ? `saturate(${1 - out})` : undefined,
        opacity: Math.min(1, ka * 2) * lerp(1, 0.5, out),
      })}
      {kb > 0 && card(bY - out * 40, kb, bLines, scene.depois.rotulo, true, { translate: `0px ${(1 - Math.min(1, kb)) * 160}px`, scale: lerp(0.92, 1.02, Math.min(1, kb)) })}
    </>
  );
};

// ------------------------------------------------------------------ contraste: texto reescrito no editor

const ContrasteEditor = ({ scene, u, at, theme }: HeroProps<"contraste">) => {
  const p = PALETTE[theme];
  const cardY = HERO_TOP + 60;
  const a = scene.antes.texto;
  const b = scene.depois.texto;
  const tA = at.antes ?? 0.5;
  const tD = at.descarta ?? 99;
  const tB = at.depois ?? 99;
  const typedA = Math.min(a.length, Math.floor(Math.max(0, u - tA) * 42));
  // O "antes" fica na tela (selecionado) até pouco antes do "depois": o cartão nunca fica vazio esperando a voz.
  const eraseAt = Math.max(tD + 0.3, tB - 0.35);
  const selecting = u >= tD && u < eraseAt;
  const erase = prog(u, eraseAt, 0.3);
  const typedB = Math.min(b.length, Math.floor(Math.max(0, u - tB) * 42));
  const showB = u >= tB;
  const current = showB ? b.slice(0, typedB) : a.slice(0, Math.round(typedA * (1 - erase)));
  const full = showB ? b : a;
  const lines = wrap(full, 26);
  const size = fitSans(lines, 56, HERO_W - 100);
  const lh = Math.round(size * 1.3);
  const shownLines = wrap(current, 26);
  const label = showB ? scene.depois.rotulo : scene.antes.rotulo;
  const textH = lines.length * lh;
  const cardH = HEADER_H + 120 + textH + 60;
  const ghost = prog(u, eraseAt + 0.1, 0.4);
  return (
    <>
      <AppCard theme={theme} u={u} at={0} y={cardY} h={cardH} title={scene.titulo} sub="reescrevendo" glyph="✎" right={<Pill u={u} at={showB ? tB : tA} text={label} tone={showB ? "laranja" : "contorno"} size={26} />}>
        <div style={{ position: "relative", fontFamily: SANS, fontSize: size, lineHeight: `${lh}px`, fontWeight: 700, color: p.ink, minHeight: textH }}>
          {shownLines.map((l, i) => (
            <div key={i} style={{ whiteSpace: "pre", display: "table", backgroundColor: selecting ? ORANGE_SOFT : undefined, outline: selecting ? `3px solid ${ORANGE}` : undefined, borderRadius: 6 }}>
              {showB ? <span style={{ color: typedB >= b.length ? ORANGE : p.ink }}>{l}</span> : l}
              {i === shownLines.length - 1 && Math.floor(u * 2.4) % 2 === 0 && <span style={{ display: "inline-block", width: 5, height: size, marginLeft: 4, verticalAlign: "middle", backgroundColor: ORANGE }} />}
            </div>
          ))}
        </div>
      </AppCard>
      {/* versão anterior fica registrada embaixo, riscada: no mudo, dá para ver as duas */}
      {ghost > 0 && (
        <div style={{ position: "absolute", left: HERO_X + 30, right: HERO_X + 30, top: cardY + cardH + 40, opacity: ghost * 0.9, translate: `0px ${(1 - ghost) * -30}px` }}>
          <div style={{ fontFamily: SANS, fontSize: 24, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: p.sub }}>versão anterior · {scene.antes.rotulo}</div>
          <div style={{ fontFamily: SANS, fontSize: 38, lineHeight: 1.3, fontWeight: 600, color: p.sub, textDecoration: "line-through", textDecorationColor: ORANGE, textDecorationThickness: 4, marginTop: 8 }}>{a}</div>
        </div>
      )}
    </>
  );
};

// ------------------------------------------------------------------ afirmação: frase inteira com marca-texto

const AfirmacaoMarcador = ({ scene, u, at, theme }: HeroProps<"afirmacao">) => {
  const p = PALETTE[theme];
  const text = fullText(scene.linhas);
  const lines = wrapMarked(markWords(text, scene.enfase), 20);
  const size = Math.min(fitSerif(plainOf(lines), 84, HERO_W - 120), Math.floor(560 / (lines.length * 1.2)));
  const lh = Math.round(size * 1.2);
  const cardY = 560;
  const cardH = lines.length * lh + 120;
  const kc = pop(u, (at.linha0 ?? 0), 12);
  const enf = at.enfase ?? 99;
  let keyIndex = 0;
  return (
    <>
      <div style={{ position: "absolute", left: HERO_X, top: 470, fontFamily: SANS, fontSize: 28, fontWeight: 800, letterSpacing: "0.16em", textTransform: "uppercase", color: ORANGE, opacity: prog(u, at.rotulo, 0.4) }}>
        {scene.rotulo}
      </div>
      <div style={{
        position: "absolute", left: HERO_X, width: HERO_W, top: cardY, height: cardH, boxSizing: "border-box", padding: "60px 56px", borderRadius: 30,
        backgroundColor: p.card, boxShadow: p.shadow, border: `2px solid ${p.border}`, opacity: Math.min(1, kc * 2), rotate: `${lerp(-2, -0.6, Math.min(1, kc))}deg`,
      }}>
        {/* margem de caderno */}
        <div style={{ position: "absolute", left: 30, top: 30, bottom: 30, width: 4, borderRadius: 2, backgroundColor: ORANGE, opacity: 0.6 }} />
        <div style={{ fontFamily: SERIF, fontSize: size, lineHeight: `${lh}px`, color: p.ink }}>
          {lines.map((l, i) => {
            const kl = prog(u, (at.linha0 ?? 0) + 0.1 + i * 0.12, 0.35, Easing.out(Easing.cubic));
            return (
              <div key={i} style={{ whiteSpace: "nowrap", opacity: kl, translate: `0px ${(1 - kl) * 24}px` }}>
                {l.map((x, j) => {
                  const sweep = x.key ? prog(u, enf + keyIndex++ * 0.12, 0.25) : 0;
                  return (
                    <span key={j} style={{ position: "relative", whiteSpace: "pre" }}>
                      {j ? " " : ""}
                      <span style={{ position: "relative" }}>
                        {sweep > 0 && <span style={{ position: "absolute", left: -6, top: "18%", height: "72%", width: `calc(${sweep * 100}% + 12px)`, backgroundColor: ORANGE, opacity: 0.55, borderRadius: 6 }} />}
                        <span style={{ position: "relative", color: x.key && sweep > 0 ? INK : p.ink }}>{x.key ? x.w : <Dot text={x.w} />}</span>
                      </span>
                    </span>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      {scene.apoio && <Notice theme={theme} u={u} at={at.apoio} title="Na prática" text={scene.apoio} y={cardY + cardH + 50} />}
    </>
  );
};

// ------------------------------------------------------------------ passos: trilha vertical

const PassosTrilha = ({ scene, u, at, theme }: HeroProps<"passos">) => {
  const p = PALETTE[theme];
  const n = scene.passos.length;
  const gap = Math.min(190, 820 / n);
  const railX = 170;
  const y0 = 650;
  const reached = scene.passos.reduce((c, _, i) => (u >= (at[`passo${i}`] ?? 99) ? i : c), -1);
  const pan = prog(u, at.panorama, 0.6, Easing.inOut(Easing.cubic));
  const fill = reached < 0 ? 0 : reached * gap + gap * 0.5 * prog(u, at[`passo${reached}`], 0.4);
  const kt = prog(u, at.titulo, 0.45, Easing.out(Easing.cubic));
  return (
    <>
      <div style={{ position: "absolute", left: HERO_X + 10, right: HERO_X, top: 450, opacity: kt, translate: `0px ${(1 - kt) * 24}px` }}>
        <div style={{ fontFamily: SANS, fontSize: 26, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: ORANGE }}>{n} etapas, em ordem</div>
        <div style={{ fontFamily: SERIF, fontSize: Math.min(72, fitSerif([scene.titulo], 72, HERO_W)), lineHeight: 1.05, color: p.ink, marginTop: 10 }}><Dot text={scene.titulo} /></div>
      </div>
      <div style={{ position: "absolute", left: railX - 4, top: y0, width: 8, height: (n - 1) * gap, borderRadius: 4, backgroundColor: p.faint }} />
      <div style={{ position: "absolute", left: railX - 4, top: y0, width: 8, height: Math.min((n - 1) * gap, lerp(fill, (n - 1) * gap, pan)), borderRadius: 4, backgroundColor: ORANGE }} />
      {scene.passos.map((step, i) => {
        const on = u >= (at[`passo${i}`] ?? 99) - 0.05;
        const k = pop(u, at[`passo${i}`], 12);
        const current = i === reached && pan < 0.5;
        const lines = wrap(step, 22);
        const size = fitSans(lines, 50, 700);
        return (
          <div key={i} style={{ position: "absolute", left: railX - 40, top: y0 + i * gap - 40, right: HERO_X, display: "flex", alignItems: "center", gap: 34 }}>
            <div style={{
              width: 80, height: 80, borderRadius: 40, flexShrink: 0, backgroundColor: on ? ORANGE : p.card, border: `3px solid ${on ? ORANGE : p.border}`,
              display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SERIF, fontSize: 42, color: on ? INK : p.sub, scale: on ? 0.9 + 0.1 * Math.min(1.2, k) : 0.9,
              boxShadow: current ? GLOW : undefined,
            }}>{pan > 0.5 ? "✓" : i + 1}</div>
            <div style={{
              fontFamily: SANS, fontSize: size, lineHeight: 1.15, fontWeight: 800, color: on ? p.ink : p.dim, opacity: on ? Math.min(1, k * 2) : 0.35,
              translate: `${(1 - Math.min(1, on ? k : 0)) * 60}px 0px`, scale: current ? 1.04 : 1, transformOrigin: "0% 50%",
            }}>
              {lines.map((l, j) => <div key={j}>{l}</div>)}
            </div>
          </div>
        );
      })}
    </>
  );
};

/** Visuais por tipo de cena. O primeiro é o original; os outros entram no rodízio diário. */
export const LOOKS: { [K in Scene["tipo"]]: ((p: HeroProps<K>) => React.ReactNode)[] } = {
  gancho: [GanchoParede, GanchoTipografia, GanchoBusca],
  afirmacao: [AfirmacaoGigante, AfirmacaoMarcador],
  contraste: [ContrasteMedidor, ContrasteCartas, ContrasteEditor],
  passos: [PassosEsteira, PassosTrilha],
  lista: [CINE_SCENES.lista], conversa: [CINE_SCENES.conversa], documento: [CINE_SCENES.documento], destaque: [CINE_SCENES.destaque],
  fechamento: [CINE_SCENES.fechamento], escolha: [CINE_SCENES.escolha], experimento: [CINE_SCENES.experimento],
};

/** Deslocamento por tipo: no mesmo dia, tipos diferentes não caem todos no "primeiro" visual. */
const OFFSET: Record<Scene["tipo"], number> = { gancho: 0, afirmacao: 1, contraste: 2, passos: 1, lista: 0, conversa: 0, documento: 0, destaque: 0, fechamento: 0, escolha: 0, experimento: 0 };

/**
 * Visual da cena: rodízio pela data do post (`rotacao` = dia), então o mesmo tipo de cena muda de visual de um
 * dia para o outro; a segunda cena do mesmo tipo no mesmo Reel também muda.
 */
export function lookIndex(tipo: Scene["tipo"], rotacao: number, occurrence: number): number {
  const n = LOOKS[tipo].length;
  return (((rotacao + OFFSET[tipo] + occurrence) % n) + n) % n;
}
