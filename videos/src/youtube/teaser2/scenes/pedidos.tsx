// Cenas 2–5 (pedidos): cada uma é um Pedido com a sua entrega pronta à direita.
import { Badge, Kicker, Mono, pop, prog } from "../../kit";
import { C, SANS, SONDO } from "../../theme";
import { PEDIDOS, UI } from "../copy";
import { Pedido, pedidoCues } from "../pedido";
import { secondsOf } from "../timeline";

const box = { position: "absolute", inset: 0, borderRadius: 24, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 40px 90px rgba(25,27,24,0.12)", overflow: "hidden" } as const;

export const siteCues = pedidoCues(PEDIDOS.site, secondsOf("site"));
export const PedidoSite = () => (
  <Pedido c={PEDIDOS.site} D={secondsOf("site")} delivery={(u, at) => (
    <div style={box}>
      <div style={{ height: 56, display: "flex", alignItems: "center", gap: 10, padding: "0 22px", backgroundColor: C.paper, borderBottom: `1.5px solid ${C.line}` }}>
        {[0, 1, 2].map((i) => <span key={i} style={{ width: 13, height: 13, borderRadius: 9, backgroundColor: i === 0 ? C.ember : C.line }} />)}
        <Mono size={19} color={C.inkSoft} style={{ marginLeft: 12 }}>{UI.site.url}</Mono>
        <span style={{ marginLeft: "auto" }}><Badge label={UI.site.live} tone="olive" size={16} pulse={((u - at) % 1.4) / 1.4} /></span>
      </div>
      <div style={{ height: 420, backgroundColor: SONDO.sand, padding: 54, clipPath: `inset(0 0 ${(1 - prog(u, at + 0.2, 0.6)) * 100}% 0)` }}>
        <div style={{ fontFamily: SANS, fontSize: 66, fontWeight: 700, letterSpacing: "-0.05em", color: SONDO.petrol, lineHeight: 1.02, maxWidth: 700 }}>{UI.site.hero}</div>
        <div style={{ marginTop: 34, display: "inline-block", padding: "18px 30px", borderRadius: 14, backgroundColor: SONDO.petrol, color: "#fff", fontFamily: SANS, fontWeight: 650, fontSize: 24 }}>{UI.site.cta}</div>
      </div>
      <div style={{ display: "flex", gap: 18, padding: 34 }}>
        {[0, 1, 2].map((i) => <div key={i} style={{ flex: 1, height: 170, borderRadius: 16, border: `1.5px solid #e6e2d8`, padding: 20, opacity: prog(u, at + 0.7 + i * 0.25, 0.4) }}><div style={{ width: 46, height: 46, borderRadius: 12, backgroundColor: SONDO.mint }} /><div style={{ marginTop: 16, height: 14, width: "80%", borderRadius: 9, backgroundColor: C.sunken }} /><div style={{ marginTop: 10, height: 14, width: "60%", borderRadius: 9, backgroundColor: C.sunken }} /></div>)}
      </div>
    </div>
  )} />
);

export const clientesCues = [...pedidoCues(PEDIDOS.clientes, secondsOf("clientes")), ...[0, 1, 2].map((i) => ({ t: 6.4 + i * 0.9, sfx: "ding.wav", volume: 0.3 }))];
export const PedidoClientes = () => (
  <Pedido c={PEDIDOS.clientes} D={secondsOf("clientes")} delivery={(u, at) => (
    <div style={{ ...box, padding: 36 }}>
      <Kicker text={UI.clientes.agenda} size={16} />
      <div style={{ display: "flex", gap: 12, marginTop: 18, height: 470 }}>
        {UI.clientes.days.map((d) => {
          const m = UI.clientes.meetings.findIndex(([day]) => day === d);
          const mAt = at + 0.6 + m * 0.9;
          const k = m >= 0 ? Math.min(1.1, pop(u, mAt, 10)) : 0;
          return (
            <div key={d} style={{ flex: 1, borderRadius: 14, backgroundColor: C.paper, padding: 12 }}>
              <div style={{ fontFamily: SANS, fontSize: 18, fontWeight: 700, color: C.muted }}>{d}</div>
              {m >= 0 && u >= mAt ? (
                <div style={{ marginTop: 40 + m * 90, padding: 12, borderRadius: 12, backgroundColor: C.emberTint, border: `2px solid ${C.ember}`, scale: k, transformOrigin: "50% 0" }}>
                  <Mono size={16} color={C.emberStrong}>{UI.clientes.meetings[m][1]}</Mono>
                  <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.ink, marginTop: 4, lineHeight: 1.2 }}>★ {UI.clientes.meetings[m][2]}</div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 22, display: "flex", alignItems: "baseline", gap: 12, opacity: prog(u, at + 3.2, 0.4) }}>
        <span style={{ fontFamily: SANS, fontSize: 54, fontWeight: 700, letterSpacing: "-0.05em", color: C.olive }}>{Math.round(Math.min(1, prog(u, at + 3.2, 1.5)) * 23)}</span>
        <span style={{ fontFamily: SANS, fontSize: 22, color: C.muted }}>{UI.clientes.replies}</span>
      </div>
    </div>
  )} />
);

export const postCues = pedidoCues(PEDIDOS.post, secondsOf("post"));
export const PedidoPost = () => (
  <Pedido c={PEDIDOS.post} D={secondsOf("post")} delivery={(u, at) => {
    const pub = at + 3.0;
    return (
      <div style={{ ...box, padding: 44, top: 90, bottom: 150 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <span style={{ width: 64, height: 64, borderRadius: 99, backgroundColor: SONDO.petrol }} />
          <span style={{ fontFamily: SANS, fontSize: 28, fontWeight: 700, color: C.ink }}>{UI.post.company}</span>
          <span style={{ marginLeft: "auto" }}>{u >= pub ? <Badge label={UI.post.published} tone="olive" size={18} style={{ scale: Math.min(1.1, pop(u, pub, 9)) }} /> : <Badge label={UI.post.scheduled} tone="muted" size={18} />}</span>
        </div>
        <div style={{ fontFamily: SANS, fontSize: 40, lineHeight: 1.3, color: C.ink, marginTop: 28, letterSpacing: "-0.01em", opacity: prog(u, at + 0.3, 0.5) }}>{UI.post.text}</div>
        <div style={{ display: "flex", gap: 40, marginTop: 34, fontFamily: SANS, fontSize: 24, color: C.muted, opacity: prog(u, pub + 0.3, 0.5) }}>
          {UI.post.stats.map(([l, n]) => <span key={l}><b style={{ color: C.ink }}>{Math.round(n * prog(u, pub + 0.3, 2.5))}</b> {l}</span>)}
        </div>
      </div>
    );
  }} />
);

export const semanaCues = pedidoCues(PEDIDOS.semana, secondsOf("semana"));
export const PedidoSemana = () => (
  <Pedido c={PEDIDOS.semana} D={secondsOf("semana")} delivery={(u, at) => (
    <div style={{ ...box, padding: 40 }}>
      <div style={{ fontFamily: SANS, fontSize: 40, fontWeight: 700, letterSpacing: "-0.04em", color: C.ink }}>{UI.semana.title}</div>
      <div style={{ display: "flex", gap: 18, marginTop: 24 }}>
        {UI.semana.metrics.map(([l, v], i) => (
          <div key={l} style={{ flex: 1, borderRadius: 16, backgroundColor: C.paper, padding: "20px 22px", opacity: prog(u, at + 0.3 + i * 0.3, 0.4) }}>
            <Kicker text={l} size={14} />
            <div style={{ fontFamily: SANS, fontSize: 48, fontWeight: 700, letterSpacing: "-0.05em", color: C.ink, marginTop: 6 }}>{v}</div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 26, display: "flex", flexDirection: "column", gap: 14 }}>
        {UI.semana.notes.map((n, i) => <div key={n} style={{ fontFamily: SANS, fontSize: 25, color: C.inkSoft, opacity: prog(u, at + 1.5 + i * 0.7, 0.4) }}>• {n}</div>)}
      </div>
      <div style={{ marginTop: 26, padding: "18px 22px", borderRadius: 14, backgroundColor: C.ink, color: C.onDark, fontFamily: SANS, fontSize: 23, fontWeight: 620, opacity: prog(u, at + 3.8, 0.4) }}>→ {UI.semana.next}</div>
    </div>
  )} />
);
