// Peça central do teaser 2: à esquerda, a conversa — o pedido é digitado e enviado, uma faixa escura mostra o
// trabalho andando e chega a resposta; à direita, a entrega aparece pronta e recebe o carimbo "Entregue".
import type React from "react";
import { OfficialSymbol } from "../../editorial/marks";
import { type Cue, Cursor, Kicker, LightBg, lerp, Mono, outro, Plane, pop, prog, Typing, typingCues, useT } from "../kit";
import { C, SANS } from "../theme";
import { type PedidoCopy, UI } from "./copy";

const CPS = 24;
const TYPE_AT = 0.9;
const STEP = 0.8;
const P = { x: 130, y: 250, w: 680, h: 660 };

/** Tempos de um pedido: envio, entrega e carimbo. */
export function pedidoTimes(c: PedidoCopy) {
  const send = TYPE_AT + c.ask.length / CPS + 0.35;
  const work0 = send + 0.3;
  const reply = work0 + c.work.length * STEP + 0.2;
  const approveAt = c.approve ? reply + 0.5 : -1;
  const click = c.approve ? approveAt + 1.5 : -1;
  const deliver = c.approve ? click + 0.35 : reply + 0.3;
  const stamp = deliver + 1.1;
  return { send, work0, reply, approveAt, click, deliver, stamp };
}

export function pedidoCues(c: PedidoCopy, D: number): Cue[] {
  const t = pedidoTimes(c);
  return [
    { t: 0.4, sfx: "pop-low.wav", volume: 0.4 },
    ...typingCues(c.ask, TYPE_AT, CPS, 2, 0.2),
    { t: t.send, sfx: "send.wav", volume: 0.5 },
    ...c.work.map((_, i) => ({ t: t.work0 + i * STEP, sfx: "tap-small.wav", volume: 0.3 })),
    { t: t.reply, sfx: "receive.wav", volume: 0.5 },
    ...(c.approve ? [{ t: t.approveAt, sfx: "pop.wav", volume: 0.4 }, { t: t.click, sfx: "click.wav", volume: 0.7 }, { t: t.click + 0.1, sfx: "ding.wav", volume: 0.4 }] : []),
    { t: t.deliver, sfx: "whoosh.wav", volume: 0.35 },
    { t: t.stamp, sfx: "stamp.wav", volume: 0.6 },
    { t: D - 0.65, sfx: "fwip.wav", volume: 0.3 },
  ];
}

const Bubble = ({ children, mine, k }: { children: React.ReactNode; mine?: boolean; k: number }) => (
  <div style={{ display: "flex", justifyContent: mine ? "flex-end" : "flex-start", alignItems: "flex-end", gap: 12, opacity: k, translate: `0 ${(1 - k) * 24}px` }}>
    {mine ? null : (
      <span style={{ width: 44, height: 44, borderRadius: 99, backgroundColor: "#fff", border: `2px solid ${C.ember}`, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <OfficialSymbol width={58} />
      </span>
    )}
    <div style={{ maxWidth: 470, padding: "14px 20px", borderRadius: mine ? "20px 20px 6px 20px" : "20px 20px 20px 6px", backgroundColor: mine ? C.emberTint : C.paper, border: `1.5px solid ${mine ? "#f0cdbd" : C.line}`, fontFamily: SANS, fontSize: 26, fontWeight: 560, lineHeight: 1.3, color: C.ink }}>{children}</div>
  </div>
);

export const Pedido = ({ c, D, delivery }: { c: PedidoCopy; D: number; delivery: (u: number, at: number) => React.ReactNode }) => {
  const u = useT();
  const t = pedidoTimes(c);
  const e = outro(u, D - 0.65);
  const sent = u >= t.send;
  const stamp = Math.min(1.15, pop(u, t.stamp, 8));
  const deliverK = Math.min(1, pop(u, t.deliver, 14));
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.04, 760, 540], [t.deliver, 1.0, 960, 540], [D, 1.03, 1040, 540]]}>
        <div style={{ opacity: 1 - e }}>
          <Kicker text={c.n} size={17} color={C.ember} style={{ position: "absolute", left: P.x + 4, top: 196, opacity: prog(u, 0.3, 0.4) }} />
          <div style={{ position: "absolute", left: P.x, top: P.y, width: P.w, height: P.h, borderRadius: 24, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 30px 70px rgba(25,27,24,0.09)", opacity: prog(u, 0.4, 0.4), translate: `0 ${(1 - prog(u, 0.4, 0.4)) * 30}px` }}>
            <div style={{ position: "absolute", left: 28, right: 28, top: 28, display: "flex", flexDirection: "column", gap: 18 }}>
              {sent ? <Bubble mine k={prog(u, t.send, 0.35)}>{c.ask}</Bubble> : null}
              {u >= t.work0 ? (
                <div style={{ borderRadius: 16, backgroundColor: C.ink, padding: "16px 20px", opacity: prog(u, t.work0, 0.3) }}>
                  {c.work.map((w, i) => {
                    const at = t.work0 + i * STEP;
                    if (u < at) return null;
                    const done = u >= at + STEP;
                    return (
                      <div key={w} style={{ display: "flex", alignItems: "center", gap: 12, height: 38, opacity: prog(u, at, 0.25) }}>
                        {done ? <span style={{ color: "#8fb07a", fontSize: 18, width: 20 }}>✓</span> : <span style={{ width: 16, height: 16, borderRadius: 99, border: `2.5px solid ${C.onDarkMuted}`, borderTopColor: C.copper, rotate: `${u * 540}deg`, marginRight: 4 }} />}
                        <Mono size={20} color={done ? C.onDarkMuted : C.onDark}>{w}</Mono>
                      </div>
                    );
                  })}
                </div>
              ) : null}
              {u >= t.reply ? <Bubble k={prog(u, t.reply, 0.35)}>{c.reply}</Bubble> : null}
              {c.approve && u >= t.approveAt ? (
                <div style={{ marginLeft: 56, padding: "18px 20px", borderRadius: 16, border: `2px solid ${u >= t.click ? C.olive : C.ember}`, backgroundColor: u >= t.click ? C.oliveTint : "#fff", opacity: prog(u, t.approveAt, 0.35), display: "flex", alignItems: "center", gap: 16 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontFamily: SANS, fontSize: 22, fontWeight: 700, color: C.ink }}>{c.approve.title}</div>
                    <div style={{ fontFamily: SANS, fontSize: 17, color: C.muted, marginTop: 4 }}>{c.approve.detail}</div>
                  </div>
                  <span style={{ padding: "12px 22px", borderRadius: 12, backgroundColor: u >= t.click ? C.olive : C.ember, color: "#fff", fontFamily: SANS, fontSize: 20, fontWeight: 700, scale: u >= t.click && u < t.click + 0.15 ? 0.92 : 1 }}>{u >= t.click ? `✓ ${c.approve.done}` : c.approve.button}</span>
                </div>
              ) : null}
            </div>
            <div style={{ position: "absolute", left: 24, right: 24, bottom: 24, height: 84, borderRadius: 18, border: `2px solid ${!sent && u > TYPE_AT - 0.3 ? C.ember : C.line}`, backgroundColor: C.paper, display: "flex", alignItems: "center", padding: "0 14px 0 24px", gap: 12 }}>
              <div style={{ flex: 1, fontFamily: SANS, fontSize: 28, fontWeight: 550, color: sent || u < TYPE_AT ? "#9aa09a" : C.ink, whiteSpace: "nowrap", overflow: "hidden" }}>
                {sent || u < TYPE_AT ? UI.composer : <Typing text={c.ask} u={u} at={TYPE_AT} cps={CPS} />}
              </div>
              <span style={{ width: 56, height: 56, borderRadius: 99, backgroundColor: C.ember, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, scale: u >= t.send && u < t.send + 0.15 ? 0.88 : 1 }}>↑</span>
            </div>
          </div>
          <div style={{ position: "absolute", left: 880, top: 150, width: 920, height: 780, opacity: deliverK, translate: `${(1 - deliverK) * 80}px 0`, scale: lerp(0.94, 1, deliverK) }}>
            {u >= t.deliver - 0.1 ? delivery(u, t.deliver) : null}
            {u >= t.stamp ? (
              <div style={{ position: "absolute", right: 10, top: -26, padding: "12px 26px", borderRadius: 14, border: `4px solid ${C.olive}`, backgroundColor: C.oliveTint, color: C.olive, fontFamily: SANS, fontSize: 34, fontWeight: 800, letterSpacing: "0.04em", textTransform: "uppercase", rotate: "-6deg", scale: stamp, opacity: Math.min(1, stamp * 2), boxShadow: "0 14px 30px rgba(70,82,56,0.25)", zIndex: 20 }}>✓ {UI.delivered}</div>
            ) : null}
          </div>
        </div>
        {c.approve ? <Cursor u={u} path={[[t.approveAt + 0.3, 760, 1000], [t.click - 0.05, 660, 680], [t.click + 0.8, 740, 790]]} clicks={[t.click]} /> : null}
      </Plane>
    </LightBg>
  );
};
