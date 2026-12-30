// Cena 3 (15 s): o site da Sondo se constrói e entra no ar; depois o editor incluso no Adremai troca o título,
// duplica um bloco e publica a nova versão; o endereço vira o domínio próprio.
import type React from "react";
import { COPY, UI } from "../copy";
import { Badge, type Cue, Cursor, enter, LightBg, Mono, outro, pop, prog, pulseOf, Title, typedCount, Typing, typingCues, useT } from "../kit";
import { secondsOf } from "../timeline";
import { C, SANS, SONDO } from "../theme";

const F = { x: 880, y: 125, w: 930, h: 776 };
const BAR = 58;
const TB = { x: F.x + 24, y: F.y + BAR + 14, w: F.w - 48, h: 58 };
const TOOL0 = TB.x + 12 + 176 + 12;
const toolX = (i: number) => TOOL0 + i * 100 + 48;
const PUB_X = TB.x + TB.w - 12 - 64;
const MID_Y = TB.y + TB.h / 2;

const LIVE = 3.4;
const TITLE2 = 6.4;
const EDIT = 6.2;
const SELECT = 7.3;
const TYPE_AT = 7.95;
const CARD_CLICK = 9.75;
const DUP_CLICK = 10.45;
const PUB_CLICK = 11.55;
const PUBLISHED = 12.25;
const DOMAIN = 13.0;
const OUT = secondsOf("site") - 0.7;
const CPS = 30;

export const cues: Cue[] = [
  { t: 0.5, sfx: "pop-low.wav", volume: 0.45 },
  { t: 1.0, sfx: "tap-small.wav", volume: 0.3 },
  { t: 1.4, sfx: "pop.wav", volume: 0.35 },
  { t: 2.2, sfx: "pop.wav", volume: 0.3 },
  { t: 2.8, sfx: "tap-small.wav", volume: 0.3 },
  { t: LIVE, sfx: "ding.wav", volume: 0.6 },
  { t: EDIT, sfx: "fwip.wav", volume: 0.35 },
  { t: SELECT, sfx: "click.wav", volume: 0.7 },
  ...typingCues(UI.site.heroEdited, TYPE_AT, CPS),
  { t: CARD_CLICK, sfx: "click.wav", volume: 0.6 },
  { t: DUP_CLICK, sfx: "click.wav", volume: 0.7 },
  { t: DUP_CLICK + 0.1, sfx: "pop.wav", volume: 0.45 },
  { t: PUB_CLICK, sfx: "click.wav", volume: 0.7 },
  { t: PUBLISHED, sfx: "ding.wav", volume: 0.6 },
  { t: DOMAIN, sfx: "stamp.wav", volume: 0.4 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

const Section = ({ u, at, children, style }: { u: number; at: number; children: React.ReactNode; style?: React.CSSProperties }) => {
  const k = prog(u, at, 0.6);
  return <div style={{ opacity: k, translate: `0 ${(1 - k) * 40}px`, clipPath: `inset(0 0 ${(1 - k) * 100}% 0)`, ...style }}>{children}</div>;
};

const Hero = ({ u }: { u: number }) => {
  const editing = u >= TYPE_AT - 0.5;
  const erase = editing && u < TYPE_AT ? 1 - prog(u, TYPE_AT - 0.5, 0.45) : 1;
  const original = UI.site.hero.slice(0, Math.round(UI.site.hero.length * erase));
  const selected = u >= SELECT && u < TYPE_AT + 1.6;
  return (
    <Section u={u} at={1.0} style={{ backgroundColor: SONDO.sand, padding: "26px 48px 46px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: SANS, fontWeight: 700, fontSize: 24, color: SONDO.ink, letterSpacing: "-0.04em" }}>
          <svg width={28} height={28} viewBox="0 0 200 200"><path d="M140 52 C 120 36, 70 34, 60 62 C 50 92, 140 96, 142 132 C 144 166, 84 172, 56 146" fill="none" stroke={SONDO.petrol} strokeWidth={30} strokeLinecap="round" /><circle cx={152} cy={160} r={18} fill={SONDO.mint} /></svg>
          Sondo
        </div>
        <div style={{ display: "flex", gap: 26, fontFamily: SANS, fontSize: 16, color: SONDO.ink, opacity: 0.75 }}>{UI.site.nav.map((n) => <span key={n}>{n}</span>)}</div>
      </div>
      <Section u={u} at={1.4} style={{ marginTop: 46 }}>
        <div style={{ position: "relative", display: "inline-block", maxWidth: 680 }}>
          <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: 56, lineHeight: 1.04, letterSpacing: "-0.05em", color: SONDO.petrol, minHeight: 116 }}>
            {u < TYPE_AT ? original : <Typing text={UI.site.heroEdited} u={u} at={TYPE_AT} cps={CPS} caret={typedCount(UI.site.heroEdited, u, TYPE_AT, CPS) < UI.site.heroEdited.length} caretColor={C.ember} />}
          </div>
          {selected ? <div style={{ position: "absolute", inset: "-10px -14px", border: `2.5px dashed ${C.ember}`, borderRadius: 10, opacity: prog(u, SELECT, 0.2) }} /> : null}
        </div>
        <div style={{ fontFamily: SANS, fontSize: 20, color: SONDO.ink, opacity: 0.72, marginTop: 18, maxWidth: 560, lineHeight: 1.4 }}>{UI.site.sub}</div>
        <div style={{ display: "inline-block", marginTop: 26, padding: "14px 24px", borderRadius: 12, backgroundColor: SONDO.petrol, color: "#fff", fontFamily: SANS, fontWeight: 650, fontSize: 18 }}>{UI.site.cta}</div>
      </Section>
    </Section>
  );
};

const Benefits = ({ u }: { u: number }) => {
  const dup = prog(u, DUP_CLICK + 0.05, 0.55);
  const cardSel = u >= CARD_CLICK && u < DUP_CLICK + 1.2;
  const items = [...UI.site.benefits, ...(u >= DUP_CLICK ? [UI.site.benefits[2]] : [])];
  return (
    <Section u={u} at={2.2} style={{ backgroundColor: "#fff", padding: "34px 40px", display: "flex", gap: 16 }}>
      {items.map(([t, d], i) => {
        const isNew = i === 3;
        const sel = (i === 2 && cardSel) || (isNew && u < DUP_CLICK + 1.2);
        return (
          <div key={i} style={{ flex: isNew ? dup : 1, minWidth: 0, overflow: "hidden", borderRadius: 14, border: `1.5px solid ${sel ? C.ember : "#e6e2d8"}`, outline: sel ? `3px solid ${C.emberTint}` : "none", padding: isNew && dup < 0.2 ? 0 : "20px 20px", opacity: isNew ? dup : 1 }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: SONDO.mint, marginBottom: 14 }} />
            <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: 19, color: SONDO.ink, whiteSpace: "nowrap", letterSpacing: "-0.02em" }}>{t}</div>
            <div style={{ fontFamily: SANS, fontSize: 15, color: SONDO.ink, opacity: 0.65, marginTop: 6, lineHeight: 1.35 }}>{d}</div>
          </div>
        );
      })}
    </Section>
  );
};

const Toolbar = ({ u }: { u: number }) => {
  if (u < EDIT) return null;
  const k = pop(u, EDIT, 15);
  const publishing = u >= PUB_CLICK && u < PUBLISHED;
  return (
    <div style={{ position: "absolute", left: TB.x, top: TB.y, width: TB.w, height: TB.h, borderRadius: 14, backgroundColor: C.ink, display: "flex", alignItems: "center", padding: "0 12px", gap: 12, boxShadow: "0 18px 40px rgba(25,27,24,0.28)", opacity: Math.min(1, k), translate: `0 ${(1 - Math.min(1, k)) * -30}px`, zIndex: 20 }}>
      <div style={{ width: 176, display: "flex", justifyContent: "center" }}><Badge label={UI.site.included} tone="dark" size={16} /></div>
      <div style={{ display: "flex", gap: 4 }}>
        {UI.site.editorTools.map((tool, i) => {
          const active = (i === 0 && u >= SELECT && u < CARD_CLICK) || (i === 2 && u >= DUP_CLICK && u < DUP_CLICK + 0.5);
          return <div key={tool} style={{ width: 96, height: 38, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 15, fontWeight: 600, color: active ? C.ink : C.onDark, backgroundColor: active ? C.copper : "transparent" }}>{tool}</div>;
        })}
      </div>
      <div style={{ position: "absolute", right: 12, width: 128, height: 40, borderRadius: 10, backgroundColor: u >= PUBLISHED ? C.olive : C.ember, color: "#fff", fontFamily: SANS, fontWeight: 650, fontSize: 16, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, scale: u >= PUB_CLICK && u < PUB_CLICK + 0.15 ? 0.95 : 1 }}>
        {publishing ? <span style={{ width: 16, height: 16, borderRadius: 99, border: "2.5px solid rgba(255,255,255,0.35)", borderTopColor: "#fff", rotate: `${u * 720}deg` }} /> : null}
        {u >= PUBLISHED ? "✓ " : ""}
        {UI.site.publish}
      </div>
    </div>
  );
};

const Toast = ({ u, at, until, text, x, y }: { u: number; at: number; until: number; text: string; x: number; y: number }) => {
  if (u < at || u > until + 0.4) return null;
  const k = Math.min(1, pop(u, at, 14)) * (1 - outro(u, until, 0.3));
  return <div style={{ position: "absolute", left: x, top: y, zIndex: 30, opacity: k, translate: `0 ${(1 - k) * 16}px` }}><Badge label={text} tone="olive" size={18} /></div>;
};

export const Site = () => {
  const u = useT();
  const frame = enter(u, 0.5, OUT, "zoom");
  const urlFlip = prog(u, DOMAIN, 0.5);
  return (
    <LightBg>
      <Title copy={COPY.site[0]} u={u} at={0.3} out={TITLE2 - 0.45} x={130} y={400} />
      <Title copy={COPY.site[1]} u={u} at={TITLE2} out={OUT} x={130} y={400} />
      <div style={{ position: "absolute", left: F.x, top: F.y, width: F.w, height: F.h, ...frame }}>
        <div style={{ height: "100%", borderRadius: 18, overflow: "hidden", backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 40px 90px rgba(25,27,24,0.12)" }}>
          <div style={{ height: BAR, display: "flex", alignItems: "center", gap: 14, padding: "0 20px", borderBottom: `1.5px solid ${C.line}`, backgroundColor: C.paper }}>
            {[0, 1, 2].map((i) => <span key={i} style={{ width: 13, height: 13, borderRadius: 9, backgroundColor: i === 0 ? C.ember : C.line }} />)}
            <div style={{ marginLeft: 14, flex: 1, height: 34, borderRadius: 9, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, display: "flex", alignItems: "center", padding: "0 14px", overflow: "hidden" }}>
              <span style={{ color: C.olive, marginRight: 8, fontSize: 14 }}>●</span>
              <div style={{ position: "relative", height: 22, flex: 1 }}>
                <Mono size={17} color={C.inkSoft} style={{ position: "absolute", top: 0, translate: `0 ${-urlFlip * 26}px`, opacity: 1 - urlFlip }}>{UI.site.url}</Mono>
                <Mono size={17} color={C.ink} style={{ position: "absolute", top: 0, translate: `0 ${(1 - urlFlip) * 26}px`, opacity: urlFlip, fontWeight: 700 }}>{UI.site.domain}</Mono>
              </div>
            </div>
          </div>
          <Hero u={u} />
          <Benefits u={u} />
          <Section u={u} at={2.8} style={{ backgroundColor: SONDO.ink, padding: "22px 48px", display: "flex", justifyContent: "space-between" }}>
            <span style={{ fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.7)" }}>{UI.site.copyright}</span>
            <span style={{ fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.7)" }}>{UI.site.footer}</span>
          </Section>
        </div>
      </div>
      <div style={{ position: "absolute", left: F.x + F.w - 150, top: F.y - 22, zIndex: 25, ...enter(u, LIVE, OUT, "zoom") }}>
        <Badge label={u >= PUBLISHED ? UI.site.newVersion : UI.site.live} tone="olive" size={22} pulse={pulseOf(u, LIVE)} style={{ boxShadow: "0 10px 26px rgba(70,82,56,0.25)", translate: u >= PUBLISHED ? `${-110}px 0` : "0 0" }} />
      </div>
      <div style={{ position: "absolute", left: F.x, top: F.y + F.h + 24, zIndex: 25, ...enter(u, DOMAIN + 0.2, OUT, "zoom") }}>
        <Badge label={UI.site.ownDomain} tone="ember" size={21} />
      </div>
      <Toolbar u={u} />
      <Toast u={u} at={DUP_CLICK + 0.25} until={DUP_CLICK + 1.3} text={UI.site.duplicated} x={toolX(2) - 70} y={TB.y + 70} />
      <Cursor
        u={u}
        path={[[EDIT + 0.3, 1720, 1000], [SELECT - 0.05, 1140, 360], [TYPE_AT + 1.3, 1160, 380], [CARD_CLICK - 0.05, 1650, 700], [DUP_CLICK - 0.05, toolX(2), MID_Y + 4], [PUB_CLICK - 0.05, PUB_X, MID_Y + 4], [PUBLISHED + 0.6, PUB_X + 20, MID_Y + 60], [DOMAIN + 0.4, 1500, 960]]}
        clicks={[SELECT, CARD_CLICK, DUP_CLICK, PUB_CLICK]}
      />
    </LightBg>
  );
};
