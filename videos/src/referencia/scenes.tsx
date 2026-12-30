// Heróis do visual "referencia" (um por tipo de cena do roteiro, alguns com mais de um visual para o rodízio
// diário). Cada acontecimento entra no tempo do beat (`at`), que já vem sincronizado com a voz.
import type React from "react";
import { quoteGroups } from "../../../src/lib/content/beats";
import type { Scene } from "../../../src/lib/content/script";
import { OfficialSymbol } from "../editorial/marks";
import { Check, Dot, ease, fitTo, In, lerp, Lit, NameCursor, NameTag, OLIVE, ORANGE, prog, RP, type RefTheme, SANS, SERIF, SOFT, Tag, Typed, typedDone, Win, WW, X0 } from "./kit";

export type RefProps<K extends Scene["tipo"]> = { scene: Extract<Scene, { tipo: K }>; u: number; duration: number; at: Record<string, number>; seed: string; theme: RefTheme };

/** Topo para centralizar um bloco de altura `h` na faixa útil (entre o topo seguro e a legenda). */
const mid = (h: number) => Math.max(260, Math.round(850 - h / 2));
const ink = (t: RefTheme) => RP[t].ink;
const sub = (t: RefTheme) => RP[t].sub;

/** Avatar do Adremai (símbolo oficial num círculo branco). */
const Avatar = ({ size = 64 }: { size?: number }) => (
  <span style={{ width: size, height: size, borderRadius: 99, overflow: "hidden", backgroundColor: "#121310", border: `3px solid ${ORANGE}`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><OfficialSymbol width={size * 1.15} /></span>
);

// ------------------------------------------------------------------ gancho

/** Gancho A: título serifado digitado, com a etiqueta "Adremai" no cursor (cartão de título das referências). */
const GanchoTitulo = ({ scene, u, at, theme }: RefProps<"gancho">) => {
  const text = scene.linhas.join(" ");
  const size = fitTo(text, WW, Math.max(2, scene.linhas.length), 124);
  const typing = scene.linhas.findIndex((l, i) => u < typedDone(l, at[`linha${i}`] ?? 0) + 0.2);
  const h = (scene.rotulo ? 100 : 0) + scene.linhas.length * size * 1.08;
  return (
    <div style={{ position: "absolute", left: X0, width: WW, top: mid(h), fontFamily: SERIF, fontSize: size, lineHeight: 1.08, color: ink(theme), letterSpacing: "-0.01em" }}>
      {scene.rotulo ? <In u={u} t={0.05} style={{ position: "relative", marginBottom: 34 }}><Tag tone="neutro" theme={theme} size={30}>{scene.rotulo}</Tag></In> : null}
      {scene.linhas.map((l, i) => (
        <div key={i} style={{ position: "relative", minHeight: size * 1.08 }}>
          {u >= (at[`linha${i}`] ?? 0) + typedDone(l, 0) ? <Lit text={l} enfase={scene.enfase} u={u} at={at.enfase} /> : <Typed text={l} u={u} at={at[`linha${i}`]} />}
          {typing === i && u >= (at[`linha${i}`] ?? 0) ? <span style={{ position: "relative", top: -size * 0.55, marginLeft: 10 }}><NameTag name="Adremai" size={26} /></span> : null}
        </div>
      ))}
    </div>
  );
};

/** Gancho B: a pergunta digitada numa caixa de comentário para o Adremai (como o "@Claude" das referências). */
const GanchoPergunta = ({ scene, u, at, theme }: RefProps<"gancho">) => {
  const text = scene.linhas.join(" ");
  const size = fitTo(text, WW - 120, 3, 66, false);
  const sendAt = at.enfase ?? 99;
  const top = mid(250 + size * 1.25 * 2.6);
  const btn = { x: X0 + WW - 110, y: top + 250 + size * 1.25 * 2.6 - 80 };
  return (
    <>
      <In u={u} t={0} style={{ left: X0, top }}>
        <div style={{ width: WW, borderRadius: 34, backgroundColor: RP[theme].card, border: `2px solid ${RP[theme].border}`, boxShadow: RP[theme].shadow, padding: "34px 40px", fontFamily: SANS, color: ink(theme) }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 28, fontWeight: 650, color: sub(theme) }}>
            <span style={{ width: 54, height: 54, borderRadius: 99, backgroundColor: RP[theme].faint, display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, color: ink(theme) }}>V</span>
            {scene.rotulo ?? "Pergunta"}
          </div>
          <div style={{ marginTop: 26, fontSize: size, fontWeight: 600, lineHeight: 1.25, minHeight: size * 2.6 }}>
            <span style={{ color: ORANGE, fontWeight: 800 }}>@Adremai </span>
            {u >= typedDone(text, at.linha0 ?? 0) ? <Lit text={text} enfase={scene.enfase} u={u} at={sendAt} /> : <Typed text={text} u={u} at={at.linha0} />}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 24, fontSize: 28, color: sub(theme) }}>
            <Check on size={36} tone="laranja" theme={theme} /> Enviar ao Adremai
            <span style={{ marginLeft: "auto", width: 70, height: 70, borderRadius: 18, backgroundColor: u >= sendAt ? OLIVE : ORANGE, color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 36, fontWeight: 800 }}>{u >= sendAt ? "✓" : "↑"}</span>
          </div>
        </div>
      </In>
      <NameCursor u={u} name="Você" tone="tinta" path={[[sendAt - 0.9, 900, 1300], [sendAt, btn.x + 10, btn.y + 8], [sendAt + 0.8, btn.x + 30, btn.y + 60]]} clicks={[sendAt]} />
    </>
  );
};

// ------------------------------------------------------------------ afirmação

/** Afirmação A: nota numa janela, frase serifada digitada e o trecho da ênfase marcado. */
const AfirmacaoNota = ({ scene, u, at, theme }: RefProps<"afirmacao">) => {
  const size = Math.min(96, Math.floor((WW - 100) / (Math.max(...scene.linhas.map((l) => l.length)) * 0.47)));
  const h = 78 + 100 + scene.linhas.length * size * 1.12 + (scene.apoio ? 34 + Math.ceil(scene.apoio.length / 38) * 49 : 0);
  return (
    <In u={u} t={at.rotulo ?? 0} style={{ left: X0, top: mid(h) }}>
      <Win theme={theme} title={scene.rotulo}>
        <div style={{ padding: "46px 50px 54px" }}>
          <div style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1.12, color: ink(theme) }}>
            {scene.linhas.map((l, i) => (
              <div key={i} style={{ minHeight: size * 1.12 }}>{u >= typedDone(l, at[`linha${i}`] ?? 0) ? <Lit text={l} enfase={scene.enfase} u={u} at={at.enfase} /> : <Typed text={l} u={u} at={at[`linha${i}`]} caret />}</div>
            ))}
          </div>
          {scene.apoio ? <div style={{ marginTop: 34, fontFamily: SANS, fontSize: 36, lineHeight: 1.35, color: sub(theme), opacity: prog(u, at.apoio, 0.4) }}>{scene.apoio}</div> : null}
        </div>
      </Win>
    </In>
  );
};

/** Afirmação B: frase grande sem janela, com barra laranja e rótulo em cima; apoio num cartão com o Adremai. */
const AfirmacaoFrase = ({ scene, u, at, theme }: RefProps<"afirmacao">) => {
  const size = Math.min(112, Math.floor((WW - 60) / (Math.max(...scene.linhas.map((l) => l.length)) * 0.47)));
  const h = 90 + scene.linhas.length * size * 1.1 + (scene.apoio ? 50 + 52 + Math.ceil(scene.apoio.length / 40) * 46 : 0);
  return (
    <div style={{ position: "absolute", left: X0, width: WW, top: mid(h) }}>
      <In u={u} t={at.rotulo ?? 0} style={{ position: "relative", marginBottom: 30 }}><Tag tone="laranja" theme={theme} size={30}>{scene.rotulo}</Tag></In>
      <div style={{ display: "flex", gap: 34 }}>
        <div style={{ width: 10, borderRadius: 9, backgroundColor: ORANGE, transformOrigin: "0 0", transform: `scaleY(${prog(u, at.linha0, 0.8, ease)})` }} />
        <div style={{ flex: 1, fontFamily: SERIF, fontSize: size, lineHeight: 1.1, color: ink(theme) }}>
          {scene.linhas.map((l, i) => <div key={i} style={{ minHeight: size * 1.1 }}>{u >= typedDone(l, at[`linha${i}`] ?? 0) ? <Lit text={l} enfase={scene.enfase} u={u} at={at.enfase} /> : <Typed text={l} u={u} at={at[`linha${i}`]} />}</div>)}
        </div>
      </div>
      {scene.apoio ? (
        <In u={u} t={at.apoio} style={{ position: "relative", marginTop: 50 }}>
          <div style={{ display: "flex", gap: 20, alignItems: "flex-start", padding: "26px 30px", borderRadius: 26, backgroundColor: RP[theme].card, border: `2px solid ${RP[theme].border}`, fontFamily: SANS, fontSize: 34, lineHeight: 1.35, color: ink(theme) }}><Avatar size={56} />{scene.apoio}</div>
        </In>
      ) : null}
    </div>
  );
};

// ------------------------------------------------------------------ lista

const ListaJanela = ({ scene, u, at, theme }: RefProps<"lista">) => {
  const n = scene.itens.length;
  const count = scene.itens.reduce((c, _, i) => (u >= (at[`item${i}`] ?? 99) ? i + 1 : c), 0);
  const rowH = (i: number) => (scene.itens[i].detalhe ? 150 : 108);
  const tops = scene.itens.map((_, i) => scene.itens.slice(0, i).reduce((s, _x, j) => s + rowH(j), 0));
  const y0 = mid(78 + 46 + tops[n - 1] + rowH(n - 1));
  const bodyTop = y0 + 78 + 20;
  const recap = at.recapitula ?? 99;
  return (
    <>
      <In u={u} t={at.titulo ?? 0} style={{ left: X0, top: y0 }}>
        <Win theme={theme} title={scene.titulo} right={<span style={{ fontSize: 30, fontWeight: 800, color: count === n && u >= recap ? OLIVE : ink(theme) }}>{count}/{n}</span>}>
          <div style={{ padding: "20px 34px 26px" }}>
            {scene.itens.map((it, i) => {
              const t = at[`item${i}`];
              const on = t !== undefined && u >= t;
              return (
                <div key={i} style={{ height: rowH(i), display: "flex", alignItems: "center", gap: 24, borderBottom: i < n - 1 ? `2px solid ${RP[theme].border}` : "none", opacity: on ? prog(u, t, 0.3) : 0.16 }}>
                  <Check on={u >= recap + i * 0.12} theme={theme} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 42, fontWeight: 750, color: ink(theme) }}>{on ? <Typed text={it.rotulo} u={u} at={t} cps={40} caret={false} /> : it.rotulo}</div>
                    {it.detalhe ? <div style={{ fontSize: 30, lineHeight: 1.3, color: sub(theme), marginTop: 4, opacity: on ? prog(u, (t ?? 0) + 0.3, 0.3) : 1 }}>{it.detalhe}</div> : null}
                  </div>
                </div>
              );
            })}
          </div>
        </Win>
      </In>
      <NameCursor u={u} name="Adremai" path={scene.itens.map((_, i) => [at[`item${i}`] ?? 99, X0 + WW - 150, bodyTop + tops[i] + rowH(i) / 2] as [number, number, number])} out={recap} />
    </>
  );
};

// ------------------------------------------------------------------ contraste

const ContrasteJanela = ({ scene, u, at, theme }: RefProps<"contraste">) => {
  const off = prog(u, at.descarta, 0.5, ease);
  const card = (on: boolean): React.CSSProperties => ({ position: "relative", borderRadius: 26, padding: "30px 34px", backgroundColor: on ? SOFT : RP[theme].faint, border: `3px solid ${on ? ORANGE : "transparent"}` });
  return (
    <In u={u} t={at.titulo ?? 0} style={{ left: X0, top: mid(660) }}>
      <Win theme={theme} title={scene.titulo}>
        <div style={{ padding: 34, display: "flex", flexDirection: "column", gap: 26 }}>
          <div style={{ ...card(false), opacity: u >= (at.antes ?? 99) ? prog(u, at.antes, 0.35) * (1 - 0.5 * off) : 0 }}>
            <Tag tone="neutro" theme={theme}>{scene.antes.rotulo}</Tag>
            <div style={{ position: "relative", marginTop: 16, fontSize: 42, lineHeight: 1.3, color: ink(theme) }}>
              {scene.antes.texto}
              <div style={{ position: "absolute", left: -6, right: -6, top: "50%", height: 6, borderRadius: 9, backgroundColor: ORANGE, transformOrigin: "0 50%", transform: `scaleX(${off})` }} />
            </div>
          </div>
          <div style={{ ...card(u >= (at.enfase ?? 99)), opacity: u >= (at.depois ?? 99) ? prog(u, at.depois, 0.35) : 0 }}>
            <Tag tone="laranja" theme={theme}>{scene.depois.rotulo}</Tag>
            <div style={{ marginTop: 16, fontSize: 44, fontWeight: 700, lineHeight: 1.3, color: ink(theme), minHeight: 116 }}><Typed text={scene.depois.texto} u={u} at={at.depois} cps={40} caret={u < (at.enfase ?? 99)} /></div>
          </div>
        </div>
      </Win>
    </In>
  );
};

// ------------------------------------------------------------------ conversa

const ConversaJanela = ({ scene, u, at, theme }: RefProps<"conversa">) => (
  <In u={u} t={0} style={{ left: X0, top: mid(78 + 640) }}>
    <Win theme={theme} title="Conversa com o Adremai" right={<Avatar size={48} />}>
      <div style={{ padding: "30px 30px 40px", display: "flex", flexDirection: "column", gap: 22, minHeight: 640 }}>
        {scene.mensagens.map((m, i) => {
          const t = at[`msg${i}`] ?? 99;
          const prev = i ? at[`msg${i - 1}`] ?? 0 : 0;
          if (m.de === "adremai" && u >= Math.max(prev + 0.3, t - 0.8) && u < t) {
            return <div key={i} style={{ alignSelf: "flex-start", display: "flex", gap: 14, alignItems: "center" }}><Avatar size={56} /><span style={{ padding: "20px 26px", borderRadius: 26, backgroundColor: RP[theme].faint, fontSize: 40, letterSpacing: 6, color: sub(theme) }}>{"•••".slice(0, 1 + (Math.floor(u * 4) % 3))}</span></div>;
          }
          if (u < t) return null;
          const k = prog(u, t, 0.35);
          return m.de === "fundador" ? (
            <div key={i} style={{ alignSelf: "flex-end", maxWidth: 680, padding: "22px 28px", borderRadius: "30px 30px 8px 30px", backgroundColor: SOFT, border: `2px solid rgba(217,119,87,0.35)`, fontSize: 38, lineHeight: 1.32, color: ink(theme), opacity: k, transform: `translateY(${(1 - k) * 16}px)` }}>{m.texto}</div>
          ) : (
            <div key={i} style={{ alignSelf: "flex-start", display: "flex", gap: 14, maxWidth: 780, opacity: k, transform: `translateY(${(1 - k) * 16}px)` }}>
              <Avatar size={56} />
              <div style={{ padding: "22px 28px", borderRadius: "30px 30px 30px 8px", backgroundColor: RP[theme].card, border: `2px solid ${RP[theme].border}`, fontSize: 38, lineHeight: 1.32, color: ink(theme) }}>{m.texto}</div>
            </div>
          );
        })}
      </div>
    </Win>
  </In>
);

// ------------------------------------------------------------------ documento

const DocumentoJanela = ({ scene, u, at, theme }: RefProps<"documento">) => (
  <In u={u} t={at.cartao ?? 0} style={{ left: X0, top: mid(78 + 40 + 80 + 30 + scene.linhas.length * 96 + 46) }}>
    <Win theme={theme} title={scene.rotulo} right={u >= (at.fecha ?? 99) ? <Tag tone="oliva" theme={theme} size={24}>✓ salvo</Tag> : null}>
      <div style={{ padding: "40px 46px 46px" }}>
        <div style={{ fontFamily: SERIF, fontSize: 72, lineHeight: 1.08, color: ink(theme), minHeight: 80 }}><Typed text={scene.titulo} u={u} at={at.titulo} cps={22} caret={u < (at.linha0 ?? 99)} /></div>
        <div style={{ marginTop: 30 }}>
          {scene.linhas.map((l, i) => {
            const t = at[`linha${i}`];
            return (
              <div key={i} style={{ display: "flex", alignItems: "baseline", gap: 26, padding: "22px 0", borderTop: `2px solid ${RP[theme].border}`, opacity: t !== undefined && u >= t ? prog(u, t, 0.3) : 0.12 }}>
                <span style={{ width: 230, flexShrink: 0, fontSize: 24, fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase", color: sub(theme) }}>{l.chave}</span>
                <span style={{ fontSize: 40, fontWeight: 650, color: ink(theme) }}>{l.valor}</span>
              </div>
            );
          })}
        </div>
      </div>
    </Win>
  </In>
);

/**
 * Documento como SITE no ar (só por escolha no roteiro, `visual: 1`; fora do rodízio): moldura de navegador com o
 * endereço (`titulo`) digitado; linha 0 = marca (chave) e promessa (valor) no topo; linhas do meio = blocos de
 * benefício; última = botão de chamada, que o cursor "Você" clica. Selo "No ar" no fim. `rotulo` vai acima da moldura
 * (ex.: "Startup fictícia"). Cores próprias da startup de exemplo, não as do Adremai.
 */
const SITE = { petrol: "#1f4e5f", mint: "#b9e3d0", sand: "#f6f1e6" };
const DocumentoSite = ({ scene, u, at, theme }: RefProps<"documento">) => {
  const [head, ...rest] = scene.linhas;
  const cta = rest.length > 1 ? rest[rest.length - 1] : undefined;
  const feats = cta ? rest.slice(0, -1) : rest;
  const H = 78 + 60 + 300 + feats.length * 112 + (cta ? 150 : 0) + 40;
  const top = mid(H + 90);
  // O site aparece assim que o endereço termina de ser digitado (ou na fala da marca, se vier antes): moldura nunca vazia.
  const tHero = Math.min(at.linha0 ?? 99, typedDone(scene.titulo, at.titulo ?? 0, 24) + 0.25);
  const tLive = tHero + 0.4;
  const live = u >= tLive;
  const tCta = cta ? at[`linha${scene.linhas.length - 1}`] : undefined;
  const ctaY = top + 90 + H - 40 - 130 + 50;
  return (
    <>
      <In u={u} t={at.cartao ?? 0} style={{ left: X0, top }}>
        <div style={{ marginBottom: 28 }}><Tag tone="neutro" theme={theme} size={28}>{scene.rotulo}</Tag></div>
        <div style={{ width: WW, borderRadius: 34, overflow: "hidden", backgroundColor: "#fff", border: `2px solid ${RP[theme].border}`, boxShadow: RP[theme].shadow, fontFamily: SANS }}>
          <div style={{ height: 78, display: "flex", alignItems: "center", gap: 12, padding: "0 24px", backgroundColor: RP[theme].bar, borderBottom: `2px solid ${RP[theme].border}` }}>
            {[0, 1, 2].map((i) => <span key={i} style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: i === 0 ? ORANGE : RP[theme].border }} />)}
            <span style={{ marginLeft: 14, flex: 1, height: 48, borderRadius: 24, backgroundColor: RP[theme].faint, display: "flex", alignItems: "center", padding: "0 22px", fontSize: 26, fontWeight: 650, color: ink(theme) }}>
              <span style={{ color: OLIVE, marginRight: 10 }}>●</span><Typed text={scene.titulo} u={u} at={at.titulo} cps={24} caret={u < tHero} />
            </span>
            <span style={{ opacity: live ? prog(u, tLive, 0.3) : 0, scale: live ? lerp(0.7, 1, prog(u, tLive, 0.3)) : 0.7 }}><Tag tone="oliva" theme={theme} size={24}>No ar</Tag></span>
          </div>
          <div style={{ backgroundColor: SITE.sand, padding: "44px 48px 48px", minHeight: H - 78 - 40 }}>
            <div style={{ opacity: head && u >= tHero ? prog(u, tHero, 0.4) : 0, transform: `translateY(${(1 - prog(u, tHero, 0.4)) * 20}px)` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 30, fontWeight: 800, color: SITE.petrol }}>
                <span style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: SITE.petrol, display: "inline-block" }} />{head?.chave}
              </div>
              <div style={{ marginTop: 34, fontSize: 76, fontWeight: 750, letterSpacing: "-0.04em", lineHeight: 1.02, color: SITE.petrol }}>{head?.valor}</div>
            </div>
            <div style={{ marginTop: 40 }}>
              {feats.map((l, j) => {
                const t = at[`linha${j + 1}`];
                return (
                  <div key={j} style={{ height: 96, marginBottom: 16, borderRadius: 20, backgroundColor: "#fff", display: "flex", alignItems: "center", gap: 22, padding: "0 28px", opacity: t !== undefined && u >= t ? prog(u, t, 0.3) : 0, transform: `translateX(${(1 - prog(u, t ?? 99, 0.35)) * -30}px)` }}>
                    <span style={{ width: 46, height: 46, borderRadius: 99, backgroundColor: SITE.mint, flexShrink: 0 }} />
                    <span style={{ fontSize: 24, fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: SITE.petrol, width: 170, flexShrink: 0 }}>{l.chave}</span>
                    <span style={{ fontSize: 34, fontWeight: 650, color: "#14181a" }}>{l.valor}</span>
                  </div>
                );
              })}
            </div>
            {cta ? (
              <div style={{ marginTop: 30, opacity: tCta !== undefined && u >= tCta ? prog(u, tCta, 0.3) : 0 }}>
                <span style={{ display: "inline-block", padding: "26px 44px", borderRadius: 18, backgroundColor: SITE.petrol, color: "#fff", fontSize: 34, fontWeight: 700, scale: at.fecha !== undefined && u >= at.fecha && u < at.fecha + 0.16 ? 0.95 : 1 }}>{cta.valor}</span>
              </div>
            ) : null}
          </div>
        </div>
      </In>
      {cta && tCta !== undefined ? <NameCursor u={u} name="Você" tone="tinta" path={[[tCta, X0 + WW - 160, ctaY + 160], [at.fecha ?? tCta + 1, X0 + 260, ctaY]]} clicks={at.fecha !== undefined ? [at.fecha] : []} /> : null}
    </>
  );
};

// ------------------------------------------------------------------ passos

const PassosJanela = ({ scene, u, at, theme }: RefProps<"passos">) => {
  const n = scene.passos.length;
  const done = scene.passos.reduce((c, _, i) => (u >= (at[`passo${i}`] ?? 99) ? i + 1 : c), 0);
  const all = u >= (at.panorama ?? 99);
  return (
    <In u={u} t={at.titulo ?? 0} style={{ left: X0, top: mid(78 + 70 + 38 + n * 100) }}>
      <Win theme={theme} title={scene.titulo} right={<span style={{ fontSize: 28, fontWeight: 800, color: all ? OLIVE : sub(theme) }}>{all ? "pronto" : `${done} de ${n}`}</span>}>
        <div style={{ padding: "30px 40px 40px" }}>
          <div style={{ height: 14, borderRadius: 99, backgroundColor: RP[theme].faint, overflow: "hidden", marginBottom: 24 }}><div style={{ height: "100%", width: `${(done / n) * 100}%`, backgroundColor: all ? OLIVE : ORANGE, borderRadius: 99 }} /></div>
          {scene.passos.map((p, i) => {
            const t = at[`passo${i}`];
            const on = t !== undefined && u >= t;
            return (
              <div key={i} style={{ display: "flex", gap: 26, alignItems: "stretch" }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <span style={{ width: 60, height: 60, borderRadius: 99, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 28, fontWeight: 800, backgroundColor: all ? OLIVE : on ? ORANGE : RP[theme].faint, color: all || on ? "#fff" : sub(theme) }}>{all ? "✓" : i + 1}</span>
                  {i < n - 1 ? <span style={{ width: 4, flex: 1, minHeight: 40, backgroundColor: i < done - 1 ? ORANGE : RP[theme].border }} /> : null}
                </div>
                <div style={{ paddingTop: 8, paddingBottom: 40, fontSize: 42, fontWeight: 700, color: ink(theme), opacity: on ? prog(u, t, 0.3) : 0.2 }}>{p}</div>
              </div>
            );
          })}
        </div>
      </Win>
    </In>
  );
};

// ------------------------------------------------------------------ destaque

const DestaqueCitacao = ({ scene, u, at, theme }: RefProps<"destaque">) => {
  const groups = quoteGroups(scene.citacao);
  const size = fitTo(scene.citacao, WW - 60, 5, 82);
  return (
    <div style={{ position: "absolute", left: X0, width: WW, top: mid(120 + Math.ceil(scene.citacao.length / (WW / (size * 0.47))) * size * 1.16 + (scene.autoria ? 90 : 0)) }}>
      <In u={u} t={at.abre ?? 0} style={{ position: "relative" }}><div style={{ fontFamily: SERIF, fontSize: 200, lineHeight: 0.8, color: ORANGE, height: 120 }}>“</div></In>
      <div style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1.16, color: ink(theme) }}>
        {groups.map((g, i) => {
          const t = at[`trecho${i}`];
          const last = i === groups.length - 1;
          const lit = last && u >= (at.enfase ?? 99);
          return <span key={i} style={{ opacity: t !== undefined && u >= t ? prog(u, t, 0.35) : 0.1, backgroundColor: lit ? "rgba(217,119,87,0.22)" : "transparent", borderRadius: 10 }}>{g}{last ? "" : " "}</span>;
        })}
      </div>
      {scene.autoria ? <In u={u} t={at.autoria} style={{ position: "relative", marginTop: 44 }}><div style={{ display: "flex", alignItems: "center", gap: 18, fontFamily: SANS, fontSize: 34, fontWeight: 650, color: sub(theme) }}><span style={{ width: 40, height: 4, backgroundColor: ORANGE }} />{scene.autoria}</div></In> : null}
    </div>
  );
};

// ------------------------------------------------------------------ fechamento

const FechamentoFrase = ({ scene, u, at, theme }: RefProps<"fechamento">) => {
  const size = fitTo(scene.linha, WW, 3, 104);
  const t = at.linha ?? 0;
  return (
    <div style={{ position: "absolute", left: X0, width: WW, top: mid(Math.ceil(scene.linha.length / (WW / (size * 0.47))) * size * 1.1 + 90), textAlign: "center", fontFamily: SERIF, fontSize: size, lineHeight: 1.1, color: ink(theme) }}>
      {u >= typedDone(scene.linha, t) ? <Lit text={scene.linha} enfase={scene.enfase} u={u} at={at.enfase} /> : <Typed text={scene.linha} u={u} at={t} />}
      <div style={{ marginTop: 40, display: "flex", justifyContent: "center", opacity: prog(u, t, 0.3) }}><NameTag name="Adremai" size={28} /></div>
    </div>
  );
};

// ------------------------------------------------------------------ escolha

const EscolhaJanela = ({ scene, u, at, theme }: RefProps<"escolha">) => {
  const y0 = mid(78 + 64 + scene.opcoes.length * 118 + (scene.motivo ? 110 : 0));
  const rowTop = (i: number) => y0 + 78 + 30 + i * 118;
  const pick = at.escolhe ?? 99;
  const hover = (i: number) => (at.organiza ?? 0) + (i / Math.max(1, scene.opcoes.length)) * Math.max(0.6, pick - 0.5 - (at.organiza ?? 0));
  return (
    <>
      <In u={u} t={at.titulo ?? 0} style={{ left: X0, top: y0 }}>
        <Win theme={theme} title={scene.titulo}>
          <div style={{ padding: "30px 34px 34px" }}>
            {scene.opcoes.map((o, i) => {
              const chosen = i === scene.escolhida && u >= pick;
              const dim = i !== scene.escolhida && u >= (at.recuam ?? 99);
              return (
                <div key={i} style={{ height: 100, marginBottom: 18, borderRadius: 22, display: "flex", alignItems: "center", gap: 22, padding: "0 28px", fontSize: 40, fontWeight: 650, color: ink(theme), backgroundColor: chosen ? SOFT : RP[theme].faint, border: `3px solid ${chosen ? ORANGE : "transparent"}`, opacity: (u >= (at.surgem ?? 0) + i * 0.18 ? prog(u, (at.surgem ?? 0) + i * 0.18, 0.3) : 0) * (dim ? 0.35 : 1) }}>
                  <Check on={chosen} tone="laranja" theme={theme} />{o}
                </div>
              );
            })}
            {scene.motivo ? <div style={{ marginTop: 14, fontSize: 34, lineHeight: 1.35, color: sub(theme), opacity: prog(u, at.motivo, 0.4) }}>{scene.motivo}</div> : null}
          </div>
        </Win>
      </In>
      <NameCursor u={u} name="Você" tone="tinta" path={[...scene.opcoes.map((_, i) => [hover(i), X0 + WW - 220, rowTop(i) + 50] as [number, number, number]), [pick, X0 + WW - 220, rowTop(scene.escolhida) + 50]]} clicks={[pick]} out={(at.recuam ?? pick + 1) + 0.6} />
    </>
  );
};

// ------------------------------------------------------------------ experimento

const ExperimentoJanela = ({ scene, u, at, theme }: RefProps<"experimento">) => {
  const test = u >= (at.vira_teste ?? 99);
  return (
    <div style={{ position: "absolute", left: X0, width: WW, top: mid(200 + 78 + 38 + scene.passos.length * 92 + 170 + 52), display: "flex", flexDirection: "column", gap: 26 }}>
      <In u={u} t={at.hipotese ?? 0} style={{ position: "relative" }}>
        <div style={{ borderRadius: 28, border: `3px dashed ${test ? ORANGE : "#C99A3C"}`, backgroundColor: test ? SOFT : "rgba(201,154,60,0.10)", padding: "30px 34px", fontFamily: SANS }}>
          <Tag tone={test ? "laranja" : "ambar"} theme={theme}>{test ? "Teste" : "Hipótese"}</Tag>
          <div style={{ marginTop: 16, fontSize: 44, fontWeight: 700, lineHeight: 1.28, color: ink(theme) }}>{scene.hipotese}</div>
        </div>
      </In>
      <In u={u} t={at.vira_teste} style={{ position: "relative" }}>
        <Win theme={theme} title="Como vamos testar">
          <div style={{ padding: "16px 34px 22px" }}>
            {scene.passos.map((p, i) => {
              const t = at[`passo${i}`];
              return <div key={i} style={{ height: 92, display: "flex", alignItems: "center", gap: 22, fontSize: 38, fontWeight: 600, color: ink(theme), borderBottom: i < scene.passos.length - 1 ? `2px solid ${RP[theme].border}` : "none", opacity: t !== undefined && u >= t ? 1 : 0.25 }}><Check on={t !== undefined && u >= t + 0.35} theme={theme} />{p}</div>;
            })}
          </div>
        </Win>
      </In>
      <In u={u} t={at.resultado} style={{ position: "relative" }}>
        <div style={{ borderRadius: 28, backgroundColor: theme === "claro" ? "rgba(79,107,58,0.10)" : "rgba(157,187,132,0.12)", border: `3px solid ${OLIVE}`, padding: "26px 34px", fontFamily: SANS }}>
          <Tag tone="oliva" theme={theme}>{scene.resultado.rotulo}</Tag>
          <div style={{ marginTop: 12, fontSize: 40, fontWeight: 700, color: ink(theme) }}><Dot text={scene.resultado.texto} /></div>
        </div>
      </In>
    </div>
  );
};

/** Visuais por tipo (o rodízio diário escolhe entre eles quando há mais de um). */
export const REF_LOOKS: { [K in Scene["tipo"]]: ((p: RefProps<K>) => React.ReactNode)[] } = {
  gancho: [GanchoTitulo, GanchoPergunta],
  afirmacao: [AfirmacaoNota, AfirmacaoFrase],
  lista: [ListaJanela],
  contraste: [ContrasteJanela],
  conversa: [ConversaJanela],
  documento: [DocumentoJanela, DocumentoSite],
  passos: [PassosJanela],
  destaque: [DestaqueCitacao],
  fechamento: [FechamentoFrase],
  escolha: [EscolhaJanela],
  experimento: [ExperimentoJanela],
};

/** Visual da cena: fixo no roteiro, senão o rodízio pelo dia (dias seguidos alternam) e pela ocorrência. */
/** Visuais que só entram por escolha no roteiro (`visual`), nunca pelo rodízio: o site do documento. */
const FIXED_ONLY: Partial<Record<Scene["tipo"], number>> = { documento: 1 };
export function refLookIndex(tipo: Scene["tipo"], rotacao: number, occurrence: number, fixed?: number): number {
  const n = REF_LOOKS[tipo].length;
  return fixed !== undefined ? fixed % n : (rotacao + occurrence) % (FIXED_ONLY[tipo] ?? n);
}

/** Tema da cena (identidade v2, 06/12/2026): o fundo da marca é a Noite; o Papel fica nos cartões de demonstração. */
export function refThemeOf(...args: [scene: Scene, index: number, flip: boolean]): RefTheme {
  void args;
  return "escuro";
}

