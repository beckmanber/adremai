// Cena 4 (13 s): meio do funil — no site da Sondo, e-mails são digitados no formulário um atrás do outro; cada
// envio vira "Novo contato" e entra na lista; pontos descem para o meio do funil; contador de contatos sobe.
import { Badge, countUp, type Cue, Kicker, LightBg, Mono, outro, Plane, pop, prog, Title, Typing, typingCues, useT } from "../../kit";
import { C, SANS, SONDO } from "../../theme";
import { COPY, UI } from "../copy";
import { band, Drops, Funnel, MINI, Stream } from "../funnel";
import { secondsOf } from "../timeline";

const OUT = secondsOf("meio") - 0.65;
const E0 = 1.0;
const E_STEP = 2.6;
const CPS = 26;
const SITE = { x: 820, y: 130, w: 600, h: 470 };
const LIST = { x: 820, y: 630, w: 600, h: 320 };
const EMAILS = UI.meio.emails.slice(0, 4);
const subAt = (i: number) => E0 + i * E_STEP + EMAILS[i].length / CPS + 0.15;

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.4 },
  ...EMAILS.flatMap((m, i) => [...typingCues(m, E0 + i * E_STEP, CPS, 3, 0.14), { t: subAt(i), sfx: "click.wav", volume: 0.5 }, { t: subAt(i) + 0.15, sfx: "pop.wav", volume: 0.35 }]),
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

export const Meio = () => {
  const u = useT();
  const e = outro(u, OUT);
  const cur = Math.max(0, Math.min(EMAILS.length - 1, Math.floor((u - E0) / E_STEP)));
  const sent = EMAILS.map((_, i) => i).filter((i) => u >= subAt(i));
  const b = band(MINI, 1);
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.05, 1050, 520], [3, 1.0, 960, 540], [14, 1.04, 1000, 540]]}>
        <Title copy={COPY.meio[0]} u={u} at={0.3} out={OUT} x={130} y={330} />
        <div style={{ position: "absolute", left: 132, top: 560, opacity: prog(u, E0, 0.4) * (1 - e) }}>
          <div style={{ fontFamily: SANS, fontSize: 110, fontWeight: 700, letterSpacing: "-0.06em", color: C.ember, lineHeight: 1 }}>{countUp(u, E0, OUT - E0 - 0.4, 186)}</div>
          <div style={{ fontFamily: SANS, fontSize: 24, fontWeight: 600, color: C.muted, marginTop: 6 }}>{UI.meio.contacts}</div>
        </div>
        <div style={{ opacity: 1 - e }}>
          <Funnel u={u} at={[0.3, 0.4, 0.5]} g={MINI} compact focus={1} />
          <Drops u={u} from={0} rate={4} g={MINI} size={12} spread={0.7} />
          <div style={{ position: "absolute", left: SITE.x, top: SITE.y, width: SITE.w, height: SITE.h, borderRadius: 18, overflow: "hidden", backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 30px 70px rgba(25,27,24,0.1)", opacity: prog(u, 0.4, 0.4) }}>
            <div style={{ height: 44, display: "flex", alignItems: "center", gap: 8, padding: "0 16px", backgroundColor: C.paper, borderBottom: `1.5px solid ${C.line}` }}>
              {[0, 1, 2].map((i) => <span key={i} style={{ width: 11, height: 11, borderRadius: 9, backgroundColor: i === 0 ? C.ember : C.line }} />)}
              <Mono size={15} color={C.inkSoft} style={{ marginLeft: 10 }}>{UI.meio.url}</Mono>
            </div>
            <div style={{ height: SITE.h - 44, backgroundColor: SONDO.sand, padding: 36 }}>
              <div style={{ fontFamily: SANS, fontSize: 42, fontWeight: 700, letterSpacing: "-0.05em", color: SONDO.petrol, lineHeight: 1.05 }}>{UI.meio.hero}</div>
              <div style={{ marginTop: 30, display: "flex", gap: 12 }}>
                <div style={{ flex: 1, height: 64, borderRadius: 12, backgroundColor: "#fff", border: `2px solid ${SONDO.petrol}`, display: "flex", alignItems: "center", padding: "0 18px", fontFamily: SANS, fontSize: 22, color: SONDO.ink }}>
                  {u < E0 ? <span style={{ color: "#9aa3a7" }}>{UI.meio.field}</span> : u < subAt(cur) ? <Typing text={EMAILS[cur]} u={u} at={E0 + cur * E_STEP} cps={CPS} caretColor={SONDO.petrol} /> : null}
                </div>
                <div style={{ height: 64, padding: "0 22px", borderRadius: 12, backgroundColor: SONDO.petrol, color: "#fff", fontFamily: SANS, fontWeight: 650, fontSize: 20, display: "flex", alignItems: "center", scale: sent.length && u - subAt(sent[sent.length - 1]) < 0.15 ? 0.95 : 1 }}>{UI.meio.cta}</div>
              </div>
              {sent.length ? <div style={{ marginTop: 18, opacity: Math.min(1, pop(u, subAt(sent[sent.length - 1]), 12)) * (1 - prog(u, subAt(sent[sent.length - 1]) + 0.9, 0.3)) }}><Badge label={`✓ ${UI.meio.newContact}`} tone="olive" size={17} /></div> : null}
            </div>
          </div>
          <div style={{ position: "absolute", left: LIST.x, top: LIST.y, width: LIST.w, height: LIST.h, borderRadius: 18, backgroundColor: C.ink, padding: 22, overflow: "hidden", opacity: prog(u, 0.6, 0.4) }}>
            <Kicker text={UI.meio.contacts} size={13} color={C.onDarkMuted} />
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              {[...sent].reverse().slice(0, 5).map((i) => {
                const k = Math.min(1, pop(u, subAt(i) + 0.1, 14));
                return (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, height: 44, padding: "0 14px", borderRadius: 10, backgroundColor: C.darkRaised, opacity: k, translate: `${(1 - k) * -40}px 0` }}>
                    <span style={{ width: 10, height: 10, borderRadius: 99, backgroundColor: "#8fb07a" }} />
                    <Mono size={18} color={C.onDark}>{EMAILS[i]}</Mono>
                  </div>
                );
              })}
            </div>
          </div>
          {EMAILS.map((_, i) => <Stream key={i} u={u} from={subAt(i)} until={subAt(i) + 0.5} a={[SITE.x + SITE.w, SITE.y + 250]} b={[MINI.cx, b.mid]} every={0.1} />)}
        </div>
      </Plane>
    </LightBg>
  );
};
