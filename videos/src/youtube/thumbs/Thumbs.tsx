// Capas dos vídeos do YouTube (29/11/2026): thumbnail 1280×720 e capa do Instagram 1080×1920 (o essencial dentro
// da área central 3:4, que é o recorte do perfil). Mesma estética dos vídeos (docs/growth/youtube/ESTETICA-TEASER.md),
// reaproveitando peças reais de cada um. Texto curto e grande, ênfase em DM Serif itálico.
import type React from "react";
import { AbsoluteFill } from "remotion";
import { OfficialLogotype } from "../../editorial/marks";
import { useFonts } from "../../reels/kit";
import { ToolIcon } from "../dores/icons";
import { Drops, Funnel, type Geo } from "../funil/funnel";
import { Badge, Mono } from "../kit";
import { NUVIO } from "../apresentacao/nuvio";
import { C, SANS, SERIF, SONDO } from "../theme";

export type ThumbVideo = "teaser" | "dores" | "escala" | "funil" | "tempo" | "teaser2" | "anuncios" | "apresentacao";
export type ThumbProps = { video: ThumbVideo };

/** Título curto de cada capa: linha normal + linha de ênfase. */
export const THUMB_TEXT: Record<ThumbVideo, { kicker: string; line: string; emphasis: string; dark: boolean; scale?: number }> = {
  teaser: { kicker: "Adremai", line: "Seu cofundador", emphasis: "de IA.", dark: false },
  dores: { kicker: "Menos ferramentas", line: "12 ferramentas.", emphasis: "Uma.", dark: false },
  escala: { kicker: "Escalabilidade", line: "O gargalo", emphasis: "é você.", dark: true },
  funil: { kicker: "Funil de vendas", line: "Seu funil no", emphasis: "automático.", dark: true },
  tempo: { kicker: "Tempo", line: "Tempo para", emphasis: "o que importa.", dark: false },
  teaser2: { kicker: "Adremai", line: "Você pede.", emphasis: "Ele entrega.", dark: false },
  anuncios: { kicker: "Anúncios", line: "Você aprova.", emphasis: "Ele cuida do resto.", dark: true, scale: 0.78 },
  apresentacao: { kicker: "Apresentação completa", line: "Eu sou o", emphasis: "Adremai.", dark: true },
};

const Headline = ({ video, size: base, align = "left" }: { video: ThumbVideo; size: number; align?: "left" | "center" }) => {
  const t = THUMB_TEXT[video];
  const size = base * (t.scale ?? 1);
  return (
    <div style={{ textAlign: align }}>
      <div style={{ fontFamily: SANS, fontSize: size * 0.2, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: t.dark ? C.copper : C.ember, marginBottom: size * 0.18 }}>{t.kicker}</div>
      <div style={{ fontFamily: SANS, fontSize: size, fontWeight: 700, letterSpacing: "-0.055em", lineHeight: 0.98, color: t.dark ? C.onDark : C.ink }}>{t.line}</div>
      <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: size * 1.12, lineHeight: 1.05, letterSpacing: "-0.02em", color: t.dark ? C.copper : C.ember }}>{t.emphasis}</div>
    </div>
  );
};

const Logo = ({ width }: { width: number }) => (
  <div style={{ display: "inline-block", backgroundColor: "#fff", borderRadius: width * 0.08, padding: `0 ${width * 0.06}px`, boxShadow: "0 10px 30px rgba(0,0,0,0.18)" }}>
    <OfficialLogotype width={width} />
  </div>
);

const card: React.CSSProperties = { position: "absolute", borderRadius: 22, backgroundColor: "#fff", border: `2px solid ${C.line}`, boxShadow: "0 30px 70px rgba(25,27,24,0.16)", overflow: "hidden" };

/** Peça visual de cada vídeo, desenhada numa caixa 900×900 (escalada pelo formato). */
const Visual = ({ video }: { video: ThumbVideo }) => {
  if (video === "teaser" || video === "apresentacao") {
    // O vídeo longo usa a Nuvio (fundador, 01/12/2026); o teaser continua com a Sondo.
    const nu = video === "apresentacao";
    const site = nu ? { url: "nuvio.adremai.site", bg: NUVIO.cream, fg: NUVIO.ink, btn: NUVIO.blue, title: "Sua agenda se organiza sozinha.", cta: "Testar grátis", name: "Nuvio" } : { url: "sondo.adremai.site", bg: SONDO.sand, fg: SONDO.petrol, btn: SONDO.petrol, title: "Entenda seus clientes sem marcar reunião.", cta: "Começar grátis", name: "Sondo" };
    return (
      <div style={{ position: "relative", width: 900, height: 900 }}>
        <div style={{ ...card, left: 80, top: 140, width: 720, height: 470, rotate: "-4deg" }}>
          <div style={{ height: 52, display: "flex", alignItems: "center", gap: 10, padding: "0 20px", backgroundColor: C.paper, borderBottom: `2px solid ${C.line}` }}>
            {[0, 1, 2].map((i) => <span key={i} style={{ width: 14, height: 14, borderRadius: 9, backgroundColor: i === 0 ? C.ember : C.line }} />)}
            <Mono size={20} color={C.inkSoft} style={{ marginLeft: 12 }}>{site.url}</Mono>
          </div>
          <div style={{ height: 418, backgroundColor: site.bg, padding: 44 }}>
            <div style={{ fontFamily: SANS, fontSize: 60, fontWeight: 700, letterSpacing: "-0.05em", color: site.fg, lineHeight: 1.02 }}>{site.title}</div>
            <div style={{ marginTop: 30, display: "inline-block", padding: "16px 28px", borderRadius: 14, backgroundColor: site.btn, color: "#fff", fontFamily: SANS, fontWeight: 650, fontSize: 24 }}>{site.cta}</div>
          </div>
        </div>
        <div style={{ ...card, left: 300, top: 560, width: 560, height: 250, backgroundColor: C.dark, border: `2px solid ${C.darkLine}`, rotate: "3deg", padding: 28 }}>
          <div style={{ fontFamily: SANS, fontSize: 22, fontWeight: 650, color: C.onDark, marginBottom: 14 }}>Atividade do cofundador</div>
          {["Pesquisa: 14 fontes lidas", `Nome escolhido: ${site.name}`, "Site publicado"].map((l) => <div key={l} style={{ height: 44, display: "flex", alignItems: "center", gap: 12 }}><span style={{ color: "#8fb07a", fontSize: 22 }}>✓</span><Mono size={24} color={C.onDark}>{l}</Mono></div>)}
        </div>
        <div style={{ position: "absolute", left: 600, top: 90, rotate: "6deg" }}><Badge label="No ar" tone="olive" size={34} /></div>
      </div>
    );
  }
  if (video === "dores")
    return (
      <div style={{ position: "relative", width: 900, height: 900 }}>
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2;
          const r = 330 + (i % 3) * 30;
          return (
            <div key={i} style={{ position: "absolute", left: 450 + Math.cos(a) * r - 60, top: 450 + Math.sin(a) * r - 60, rotate: `${((i * 23) % 21) - 10}deg` }}>
              <ToolIcon i={i} size={120} />
              <span style={{ position: "absolute", right: -12, top: -12, minWidth: 46, height: 46, borderRadius: 99, backgroundColor: "#e5392f", color: "#fff", fontFamily: SANS, fontSize: 24, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", border: "4px solid #fff" }}>{[9, 14, 3, 22, 7, 11, 5, 18, 2, 16, 8, 12][i]}</span>
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 450 - 150, top: 450 - 150, width: 300, height: 300, borderRadius: 99, backgroundColor: C.ember, boxShadow: "0 0 0 30px rgba(189,98,70,0.15), 0 0 0 70px rgba(189,98,70,0.07)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 170, fontWeight: 700, letterSpacing: "-0.06em", color: "#fff" }}>1</div>
      </div>
    );
  if (video === "escala")
    return (
      <div style={{ position: "relative", width: 900, height: 900 }}>
        {["Site novo", "Responder cliente", "Proposta comercial", "Post de lançamento", "Análise de concorrentes", "E-mail para leads", "Relatório da semana"].map((l, i) => (
          <div key={l} style={{ position: "absolute", left: 20 + (i % 2) * 40, top: 70 + i * 108, width: 470, height: 86, borderRadius: 16, backgroundColor: C.darkRaised, border: `2px solid ${C.darkLine}`, display: "flex", alignItems: "center", gap: 16, padding: "0 20px", opacity: 1 - i * 0.08, boxShadow: "0 16px 36px rgba(0,0,0,0.5)" }}>
            <ToolIcon i={i} size={50} style={{ borderRadius: 12, boxShadow: "none" }} />
            <span style={{ fontFamily: SANS, fontSize: 30, fontWeight: 620, color: C.onDark, whiteSpace: "nowrap" }}>{l}</span>
          </div>
        ))}
        <div style={{ position: "absolute", left: 600, top: 330, width: 240, height: 240, borderRadius: 99, backgroundColor: C.darkRaised, border: "6px solid #c2412f", boxShadow: "0 0 0 26px rgba(194,65,47,0.2)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 56, fontWeight: 700, color: C.onDark }}>Você</div>
        <div style={{ position: "absolute", left: 620, top: 620, textAlign: "center", width: 200 }}>
          <div style={{ fontFamily: SANS, fontSize: 110, fontWeight: 700, letterSpacing: "-0.05em", color: C.copper, lineHeight: 1 }}>38</div>
          <div style={{ fontFamily: SANS, fontSize: 28, color: C.onDarkMuted }}>na fila</div>
        </div>
      </div>
    );
  if (video === "funil") {
    const G: Geo = { cx: 450, top: 110, h: 560, topW: 760, botW: 150, spout: 80 };
    return (
      <div style={{ position: "relative", width: 900, height: 900 }}>
        <Funnel u={10} at={[0, 0, 0]} g={G} dark labels={false} />
        <Drops u={9.3} from={0} rate={7} g={G} dark size={30} />
        <div style={{ position: "absolute", left: 450 - 170, top: 790, rotate: "-3deg" }}><Badge label="★ 6 reuniões" tone="olive" size={40} /></div>
      </div>
    );
  }
  if (video === "anuncios")
    return (
      <div style={{ position: "relative", width: 900, height: 900 }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ position: "absolute", left: 60 + i * 260, top: 160 + (i === 1 ? -40 : 30), width: 300, height: 300, borderRadius: 24, backgroundColor: [SONDO.petrol, SONDO.sand, SONDO.mint][i], rotate: `${(i - 1) * 7}deg`, boxShadow: "0 30px 60px rgba(0,0,0,0.45)", padding: 26, fontFamily: SANS, fontWeight: 750, fontSize: 36, lineHeight: 1.05, letterSpacing: "-0.04em", color: ["#fff", SONDO.petrol, SONDO.ink][i] }}>{["Ouça seus clientes em escala.", "Uma pesquisa. Todas as vozes.", "Pare de adivinhar."][i]}</div>
        ))}
        <div style={{ position: "absolute", left: 140, top: 560, width: 620, padding: "26px 30px", borderRadius: 20, backgroundColor: "#fff", display: "flex", alignItems: "center", gap: 20, boxShadow: "0 30px 70px rgba(0,0,0,0.45)" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: SANS, fontSize: 34, fontWeight: 700, color: C.ink }}>Ativar campanha</div>
            <div style={{ fontFamily: SANS, fontSize: 22, color: C.muted, marginTop: 4 }}>Teto diário aprovado por você</div>
          </div>
          <span style={{ padding: "16px 26px", borderRadius: 14, backgroundColor: C.olive, color: "#fff", fontFamily: SANS, fontSize: 28, fontWeight: 700 }}>✓ Aprovado</span>
        </div>
      </div>
    );
  if (video === "teaser2")
    return (
      <div style={{ position: "relative", width: 900, height: 900 }}>
        <div style={{ position: "absolute", left: 300, top: 170, maxWidth: 560, padding: "26px 32px", borderRadius: "30px 30px 8px 30px", backgroundColor: C.emberTint, border: "2px solid #f0cdbd", fontFamily: SANS, fontSize: 44, fontWeight: 600, color: C.ink, lineHeight: 1.2 }}>Preciso de um site para a Sondo.</div>
        <div style={{ ...card, left: 60, top: 400, width: 720, height: 400, rotate: "-3deg" }}>
          <div style={{ height: 50, backgroundColor: C.paper, borderBottom: `2px solid ${C.line}`, display: "flex", alignItems: "center", gap: 10, padding: "0 18px" }}>{[0, 1, 2].map((i) => <span key={i} style={{ width: 13, height: 13, borderRadius: 9, backgroundColor: i === 0 ? C.ember : C.line }} />)}</div>
          <div style={{ height: 350, backgroundColor: SONDO.sand, padding: 40, fontFamily: SANS, fontSize: 54, fontWeight: 700, letterSpacing: "-0.05em", color: SONDO.petrol, lineHeight: 1.02 }}>Entenda seus clientes sem marcar reunião.</div>
        </div>
        <div style={{ position: "absolute", left: 470, top: 360, padding: "16px 30px", borderRadius: 16, border: `6px solid ${C.olive}`, backgroundColor: C.oliveTint, color: C.olive, fontFamily: SANS, fontSize: 48, fontWeight: 800, letterSpacing: "0.04em", textTransform: "uppercase", rotate: "-8deg", boxShadow: "0 16px 34px rgba(70,82,56,0.3)" }}>✓ Entregue</div>
      </div>
    );
  const halves = [
    { bg: "#e6e4de", label: "Sozinho", time: "23:47", lines: ["Respondendo e-mails", "19 tarefas para hoje", "Cliente: cancelado"], tone: "#b3402f" },
    { bg: C.paper, label: "Com o Adremai", time: "19:30", lines: ["Jantar em casa", "Conversa com a Marina", "Pensando o produto"], tone: C.olive },
  ];
  return (
    <div style={{ position: "relative", width: 900, height: 900 }}>
      {halves.map((h, i) => (
        <div key={h.label} style={{ position: "absolute", left: 40 + i * 420, top: 110, width: 400, height: 680, borderRadius: 26, backgroundColor: h.bg, border: `2px solid ${C.line}`, boxShadow: "0 30px 70px rgba(25,27,24,0.14)", padding: 30, rotate: `${i ? 2.5 : -2.5}deg` }}>
          <div style={{ fontFamily: SANS, fontSize: 22, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: i ? C.ember : C.muted }}>{h.label}</div>
          <Mono size={74} color={C.ink} style={{ display: "block", fontWeight: 700, marginTop: 18, letterSpacing: "-0.04em" }}>{h.time}</Mono>
          <div style={{ marginTop: 26, display: "flex", flexDirection: "column", gap: 16 }}>
            {h.lines.map((l) => (
              <div key={l} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px", borderRadius: 14, backgroundColor: "#fff", border: `1.5px solid ${C.line}` }}>
                <span style={{ width: 14, height: 14, borderRadius: 99, backgroundColor: h.tone, flexShrink: 0 }} />
                <span style={{ fontFamily: SANS, fontSize: 24, fontWeight: 620, color: C.ink, lineHeight: 1.15 }}>{l}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

/** Thumbnail do YouTube, 1280×720. */
export const YoutubeThumb: React.FC<ThumbProps> = ({ video }) => {
  useFonts();
  const t = THUMB_TEXT[video];
  return (
    <AbsoluteFill style={{ backgroundColor: t.dark ? C.dark : C.paper, overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, background: t.dark ? "radial-gradient(700px 500px at 75% 55%, #3a2419 0%, rgba(18,19,16,0) 70%)" : `radial-gradient(700px 500px at 75% 50%, ${C.emberTint} 0%, rgba(247,247,243,0) 70%)` }} />
      <div style={{ position: "absolute", right: 30, top: 360 - 450, width: 900, height: 900, scale: 0.68, transformOrigin: "100% 50%" }}><Visual video={video} /></div>
      <div style={{ position: "absolute", left: 64, top: 170 }}><Headline video={video} size={86} /></div>
      <div style={{ position: "absolute", left: 64, bottom: 44 }}><Logo width={210} /></div>
    </AbsoluteFill>
  );
};

/** Capa do Instagram (Reels), 1080×1920; título e visual dentro da faixa central 1080×1440. */
export const InstagramCover: React.FC<ThumbProps> = ({ video }) => {
  useFonts();
  const t = THUMB_TEXT[video];
  return (
    <AbsoluteFill style={{ backgroundColor: t.dark ? C.dark : C.paper, overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, background: t.dark ? "radial-gradient(800px 700px at 50% 62%, #3a2419 0%, rgba(18,19,16,0) 70%)" : `radial-gradient(800px 700px at 50% 62%, ${C.emberTint} 0%, rgba(247,247,243,0) 70%)` }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 300, display: "flex", justifyContent: "center" }}><Headline video={video} size={118} align="center" /></div>
      <div style={{ position: "absolute", left: 90, top: 700, width: 900, height: 900 }}><Visual video={video} /></div>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 150, display: "flex", justifyContent: "center" }}><Logo width={240} /></div>
    </AbsoluteFill>
  );
};
