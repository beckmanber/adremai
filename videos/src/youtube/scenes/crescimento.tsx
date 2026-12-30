// Cena 7 (15 s): montagem em faixa — post no X, e-mail empresarial, prospecção com respostas e campanha de Meta
// Ads com mídia. A câmera passa de cartão em cartão e recua no fim para mostrar tudo junto.
import { COPY, UI } from "../copy";
import { Badge, countUp, type Cue, DrawPath, Kicker, LightBg, Mono, Panel, Plane, pop, prog, Title, Typing, typingCues, useT } from "../kit";
import { C, SANS, SONDO } from "../theme";

const CW = 780;
const CH = 600;
const GAP = 120;
const CX = (i: number) => 960 + i * (CW + GAP);
const TOP = 330;
const STOP = [0.2, 3.5, 6.8, 10.1];
const ZOOM_OUT = 13.0;
const POST_AT = 0.9;
const POST_CPS = 52;
const POSTED = POST_AT + UI.crescimento.post.length / POST_CPS + 0.25;
const MAIL_AT = STOP[1] + 0.7;
const MAIL_CPS = 55;
const SENT = MAIL_AT + UI.crescimento.body.length / MAIL_CPS + 0.3;
const REPLIES = [STOP[2] + 1.1, STOP[2] + 1.9];
const OPENED = STOP[2] + 1.5;
const CHART = STOP[3] + 0.5;

export const cues: Cue[] = [
  ...typingCues(UI.crescimento.post, POST_AT, POST_CPS, 3, 0.18),
  { t: POSTED, sfx: "stamp.wav", volume: 0.5 },
  { t: STOP[1], sfx: "fwip.wav", volume: 0.35 },
  ...typingCues(UI.crescimento.body, MAIL_AT, MAIL_CPS, 3, 0.16),
  { t: SENT, sfx: "send.wav", volume: 0.55 },
  { t: STOP[2], sfx: "fwip.wav", volume: 0.35 },
  ...REPLIES.map((t) => ({ t, sfx: "receive.wav", volume: 0.5 })),
  { t: OPENED, sfx: "tap-small.wav", volume: 0.35 },
  { t: STOP[3], sfx: "fwip.wav", volume: 0.35 },
  { t: CHART + 0.2, sfx: "scribble.wav", volume: 0.3 },
  { t: CHART + 1.9, sfx: "ding.wav", volume: 0.5 },
  { t: ZOOM_OUT, sfx: "swell.wav", volume: 0.35 },
];

const Avatar = ({ size = 52 }: { size?: number }) => (
  <span style={{ width: size, height: size, borderRadius: 99, backgroundColor: SONDO.petrol, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
    <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 200 200"><path d="M140 52 C 120 36, 70 34, 60 62 C 50 92, 140 96, 142 132 C 144 166, 84 172, 56 146" fill="none" stroke="#fff" strokeWidth={30} strokeLinecap="round" /><circle cx={152} cy={160} r={18} fill={SONDO.mint} /></svg>
  </span>
);

const XCard = ({ u }: { u: number }) => (
  <Panel u={u} at={0.1} x={CX(0) - CW / 2} y={TOP} w={CW} h={CH} title={UI.crescimento.x} right={u >= POSTED ? <Badge label={UI.crescimento.posted} tone="olive" size={16} style={{ scale: Math.min(1.1, pop(u, POSTED, 9)) }} /> : null} pad={36}>
    <div style={{ display: "flex", gap: 18 }}>
      <Avatar />
      <div style={{ flex: 1 }}>
        <div style={{ fontFamily: SANS, fontSize: 22, fontWeight: 700, color: C.ink }}>Sondo <span style={{ fontWeight: 400, color: C.muted }}>{UI.crescimento.now}</span></div>
        <div style={{ fontFamily: SANS, fontSize: 31, lineHeight: 1.32, color: C.ink, marginTop: 10, minHeight: 250, letterSpacing: "-0.01em" }}>
          <Typing text={UI.crescimento.post} u={u} at={POST_AT} cps={POST_CPS} caret={u < POSTED} />
        </div>
        <div style={{ display: "flex", gap: 40, marginTop: 22, fontFamily: SANS, fontSize: 20, color: C.muted, opacity: prog(u, POSTED, 0.4) }}>
          {[7, 18, 64].map((n, i) => (
            <span key={i}><b style={{ color: C.ink }}>{countUp(u, POSTED + 0.2, 2.5, n)}</b> {UI.crescimento.stats[i]}</span>
          ))}
        </div>
      </div>
    </div>
  </Panel>
);

const MailCard = ({ u }: { u: number }) => {
  const fly = prog(u, SENT, 0.6);
  return (
    <Panel u={u} at={0.15} x={CX(1) - CW / 2} y={TOP} w={CW} h={CH} title={UI.crescimento.email} right={u >= SENT ? <Badge label={`✓ ${UI.crescimento.sent}`} tone="olive" size={16} /> : null} pad={36}>
      <div style={{ fontFamily: SANS, fontSize: 19, color: C.muted, display: "flex", flexDirection: "column", gap: 12 }}>
        <div>{UI.crescimento.fromLabel} <Mono size={19} color={C.ink} style={{ fontWeight: 600 }}>{UI.crescimento.from}</Mono></div>
        <div>{UI.crescimento.toLabel} <span style={{ color: C.ink, fontWeight: 600 }}>{UI.crescimento.leads[0][0]} · {UI.crescimento.leads[0][1]}</span></div>
        <div style={{ height: 1.5, backgroundColor: C.line }} />
        <div style={{ fontSize: 26, fontWeight: 700, color: C.ink, letterSpacing: "-0.02em" }}>{UI.crescimento.subject}</div>
      </div>
      <div style={{ fontFamily: SANS, fontSize: 24, lineHeight: 1.45, color: C.inkSoft, marginTop: 18, minHeight: 140 }}>
        <Typing text={UI.crescimento.body} u={u} at={MAIL_AT} cps={MAIL_CPS} caret={u < SENT} />
      </div>
      <div style={{ position: "absolute", right: 36, bottom: 32, display: "flex", alignItems: "center", gap: 10, padding: "14px 24px", borderRadius: 12, backgroundColor: u >= SENT ? C.olive : C.ember, color: "#fff", fontFamily: SANS, fontWeight: 650, fontSize: 19 }}>
        <span style={{ display: "inline-block", translate: `${fly * 160}px ${-fly * 90}px`, opacity: 1 - fly * 0.9, rotate: "-20deg" }}>➤</span>
        {u >= SENT ? UI.crescimento.sent : UI.crescimento.send}
      </div>
    </Panel>
  );
};

const OutreachCard = ({ u }: { u: number }) => (
  <Panel u={u} at={0.2} x={CX(2) - CW / 2} y={TOP} w={CW} h={CH} title={UI.crescimento.outreach} right={<Kicker text={`${UI.crescimento.replies} ${REPLIES.filter((t) => u >= t).length}`} size={14} color={C.olive} />} pad={28}>
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {UI.crescimento.leads.map(([name, company], i) => {
        const status = i === 0 && u >= REPLIES[0] ? 1 : i === 3 && u >= REPLIES[1] ? 1 : i === 1 && u >= OPENED ? 2 : 0;
        const tone = status === 1 ? "olive" : status === 2 ? "ember" : "muted";
        const at = [REPLIES[0], OPENED, 0, REPLIES[1]][i] ?? 0;
        return (
          <div key={name} style={{ display: "flex", alignItems: "center", gap: 16, padding: "12px 14px", borderRadius: 12, backgroundColor: status === 1 ? C.oliveTint : "transparent", opacity: prog(u, STOP[2] + 0.1 + i * 0.07, 0.35) }}>
            <span style={{ width: 42, height: 42, borderRadius: 99, backgroundColor: [C.beige, C.emberTint, C.oliveTint, C.sunken][i % 4], display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontWeight: 700, fontSize: 17, color: C.inkSoft }}>{name.split(" ").map((p) => p[0]).join("")}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontFamily: SANS, fontSize: 21, fontWeight: 650, color: C.ink }}>{name}</div>
              <div style={{ fontFamily: SANS, fontSize: 16, color: C.muted }}>{company}</div>
            </div>
            <Badge label={UI.crescimento.statuses[status]} tone={tone} size={15} style={{ scale: status > 0 ? Math.min(1.1, pop(u, at, 10)) : 1 }} />
          </div>
        );
      })}
    </div>
  </Panel>
);

const CHART_PTS: [number, number][] = [[0, 150], [60, 140], [120, 146], [180, 118], [240, 104], [300, 110], [360, 76], [420, 60], [480, 44], [540, 30], [600, 14]];
const Creative = ({ i, u }: { i: number; u: number }) => {
  const k = Math.min(1, pop(u, CHART + 1.4 + i * 0.15, 13));
  const bg = [SONDO.petrol, SONDO.sand, SONDO.mint][i];
  return (
    <div style={{ width: 150, height: 150, borderRadius: 14, backgroundColor: bg, border: i === 1 ? `1.5px solid ${C.line}` : "none", overflow: "hidden", position: "relative", scale: k, rotate: `${(i - 1) * 6 * k}deg`, boxShadow: "0 12px 24px rgba(25,27,24,0.12)" }}>
      <div style={{ position: "absolute", width: 120, height: 120, borderRadius: 99, left: [40, -30, 60][i], top: [50, 60, -40][i], backgroundColor: [SONDO.mint, SONDO.petrol, SONDO.sand][i], opacity: 0.9 }} />
      <div style={{ position: "absolute", left: 14, bottom: 14, width: 70, height: 10, borderRadius: 9, backgroundColor: i === 0 ? "#fff" : SONDO.ink, opacity: 0.8 }} />
    </div>
  );
};

const AdsCard = ({ u }: { u: number }) => {
  const d = CHART_PTS.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
  return (
    <Panel u={u} at={0.25} x={CX(3) - CW / 2} y={TOP} w={CW} h={CH} title={UI.crescimento.ads} right={<Badge label={UI.crescimento.active} tone="olive" size={16} pulse={u >= CHART ? ((u - CHART) % 1.4) / 1.4 : 0} />} pad={32}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
        <div>
          <Kicker text={UI.crescimento.campaign} size={13} />
          <div style={{ fontFamily: SANS, fontSize: 64, fontWeight: 700, letterSpacing: "-0.05em", color: C.ink, marginTop: 6 }}>{countUp(u, CHART, 2.0, 412)}</div>
          <div style={{ fontFamily: SANS, fontSize: 18, color: C.muted }}>{UI.crescimento.clicks}</div>
        </div>
        <svg width={360} height={170} viewBox="-10 0 620 170" style={{ overflow: "visible" }}>
          <DrawPath d={d} progress={prog(u, CHART, 2.0)} color={C.ember} width={7} />
        </svg>
      </div>
      <div style={{ height: 1.5, backgroundColor: C.line, margin: "26px 0 20px" }} />
      <Kicker text={UI.crescimento.media} size={13} />
      <div style={{ display: "flex", gap: 22, marginTop: 16, paddingLeft: 8 }}>{[0, 1, 2].map((i) => <Creative key={i} i={i} u={u} />)}</div>
    </Panel>
  );
};

export const Crescimento = () => {
  const u = useT();
  const mid = (CX(0) + CX(3)) / 2;
  const keys: [number, number, number, number][] = [
    [0, 1, CX(0), 640], [STOP[1] - 0.45, 1, CX(0), 640], [STOP[1] + 0.15, 1, CX(1), 640], [STOP[2] - 0.45, 1, CX(1), 640],
    [STOP[2] + 0.15, 1, CX(2), 640], [STOP[3] - 0.45, 1, CX(2), 640], [STOP[3] + 0.15, 1, CX(3), 640], [ZOOM_OUT, 1, CX(3), 640],
    [ZOOM_OUT + 1.2, 0.52, mid, 610], [15, 0.5, mid, 610],
  ];
  return (
    <LightBg>
      <Plane u={u} keys={keys} width={CX(3) + CW} height={1400}>
        <XCard u={u} />
        <MailCard u={u} />
        <OutreachCard u={u} />
        <AdsCard u={u} />
      </Plane>
      <Title copy={COPY.crescimento[0]} u={u} at={0.25} align="center" x={0} y={70} />
    </LightBg>
  );
};
