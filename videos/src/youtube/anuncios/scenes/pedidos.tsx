// Cenas "pedido" (anunciar o lançamento, com aprovação do gasto) e "resumo" (como estão os anúncios).
import { Badge, Kicker, prog } from "../../kit";
import { C, SANS, SONDO } from "../../theme";
import { Pedido, pedidoCues } from "../../teaser2/pedido";
import { PEDIDO, RESUMO, UI } from "../copy";
import { secondsOf } from "../timeline";

const box = { position: "absolute", inset: 0, borderRadius: 24, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 40px 90px rgba(25,27,24,0.12)", overflow: "hidden", padding: 38 } as const;
const BG = [SONDO.petrol, SONDO.sand, SONDO.mint, SONDO.ink, SONDO.mint, SONDO.petrol];
const FG = ["#fff", SONDO.petrol, SONDO.ink, "#fff", SONDO.petrol, "#fff"];

/** Criativo da Sondo (quadrado com frase e forma), reaproveitado nas cenas. */
export const Creative = ({ i, size, k = 1 }: { i: number; size: number; k?: number }) => (
  <div style={{ width: size, height: size, borderRadius: size * 0.08, backgroundColor: BG[i % 6], position: "relative", overflow: "hidden", border: BG[i % 6] === SONDO.sand ? `1.5px solid ${C.line}` : "none", opacity: k, scale: 0.9 + 0.1 * k }}>
    <div style={{ position: "absolute", width: size * 0.7, height: size * 0.7, borderRadius: 99, right: -size * 0.18, bottom: -size * 0.22, backgroundColor: [SONDO.mint, SONDO.petrol, SONDO.sand, SONDO.mint, SONDO.ink, SONDO.sand][i % 6], opacity: 0.85 }} />
    <div style={{ position: "absolute", left: size * 0.08, top: size * 0.08, right: size * 0.12, fontFamily: SANS, fontWeight: 750, fontSize: size * 0.11, lineHeight: 1.05, letterSpacing: "-0.04em", color: FG[i % 6] }}>{UI.criativos.headlines[i % 6]}</div>
  </div>
);

export const pedidoCuesAds = pedidoCues(PEDIDO, secondsOf("pedido"));
export const PedidoAds = () => (
  <Pedido c={PEDIDO} D={secondsOf("pedido")} delivery={(u, at) => (
    <div style={box}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <Kicker text="Meta Ads" size={15} />
          <div style={{ fontFamily: SANS, fontSize: 38, fontWeight: 700, letterSpacing: "-0.04em", color: C.ink, marginTop: 6 }}>{UI.campaign.title}</div>
        </div>
        <Badge label={UI.campaign.active} tone="olive" size={20} pulse={((u - at) % 1.4) / 1.4} />
      </div>
      <div style={{ marginTop: 14, fontFamily: SANS, fontSize: 22, color: C.inkSoft }}>{UI.campaign.audience} · {UI.campaign.creatives}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 26 }}>
        {[0, 1, 2, 3, 4, 5].map((i) => <Creative key={i} i={i} size={262} k={prog(u, at + 0.3 + i * 0.15, 0.4)} />)}
      </div>
      <div style={{ position: "absolute", left: 38, bottom: 30 }}><Badge label={UI.campaign.cap} tone="muted" size={17} /></div>
    </div>
  )} />
);

export const resumoCues = pedidoCues(RESUMO, secondsOf("resumo"));
export const ResumoAds = () => (
  <Pedido c={RESUMO} D={secondsOf("resumo")} delivery={(u, at) => (
    <div style={box}>
      <div style={{ fontFamily: SANS, fontSize: 40, fontWeight: 700, letterSpacing: "-0.04em", color: C.ink }}>{UI.resumo.title}</div>
      <div style={{ display: "flex", gap: 18, marginTop: 24 }}>
        {UI.resumo.metrics.map(([l, v], i) => (
          <div key={l} style={{ flex: 1, borderRadius: 16, backgroundColor: i === 2 ? C.oliveTint : C.paper, padding: "20px 22px", opacity: prog(u, at + 0.3 + i * 0.3, 0.4) }}>
            <Kicker text={l} size={14} />
            <div style={{ fontFamily: SANS, fontSize: 48, fontWeight: 700, letterSpacing: "-0.05em", color: i === 2 ? C.olive : C.ink, marginTop: 6 }}>{v}</div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 26, display: "flex", flexDirection: "column", gap: 14 }}>
        {UI.resumo.notes.map((n, i) => <div key={n} style={{ fontFamily: SANS, fontSize: 25, color: C.inkSoft, opacity: prog(u, at + 1.5 + i * 0.7, 0.4) }}>• {n}</div>)}
      </div>
      <div style={{ marginTop: 26, padding: "18px 22px", borderRadius: 14, backgroundColor: C.ink, color: C.onDark, fontFamily: SANS, fontSize: 23, fontWeight: 620, opacity: prog(u, at + 3.8, 0.4) }}>→ {UI.resumo.next}</div>
    </div>
  )} />
);
