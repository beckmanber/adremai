// Capítulos 6 (crescer: Twitter, e-mail, prospecção, anúncios com aprovação, resumo), 7 (trabalhar comigo) e 8 (fecho).
import { OfficialLogotype } from "../../../editorial/marks";
import { DotWipe, Plane, prog, Typing, useT } from "../../kit";
import { C, MONO, SANS, SERIF } from "../../theme";
import { NUVIO, NuvioMark } from "../nuvio";
import { CHAPTERS, cue, paraSpan } from "../timeline";
import { AdremaiAvatar, AppWindow, At, Box, Bubble, Check, ease, fade, GridPaper, Label, MAIN, NameCursor, PageHead, Tag, TitleCard } from "./ui";

const LEADS: [string, string, string][] = [["Dra. Bianca", "Clínica Lumo", "Bianca, as faltas de segunda-feira"], ["Dr. Diego", "Vetra Saúde", "Diego, confirmação sem ligar para ninguém"], ["Helena", "Pilota Odonto", "Helena, 3 horários perdidos por semana"]];
const CREATIVES: [string, string, string][] = [["Menos faltas na sua agenda.", NUVIO.blue, NUVIO.cream], ["Confirmação automática.", NUVIO.cream, NUVIO.ink], ["Sua agenda, sem ligações.", NUVIO.sky, NUVIO.ink]];

/** 6 · "Crescer". */
export const Cap6 = () => {
  const u = useT();
  const D = CHAPTERS[5].seconds;
  const [p1] = paraSpan(6, 1);
  const [p2] = paraSpan(6, 2);
  const [p3] = paraSpan(6, 3);
  const envio = cue(6, 1, "envio");
  const pub = cue(6, 1, "twitter") - 0.2;
  const responde = cue(6, 1, "responde");
  const gasto = cue(6, 2, "gasto");
  const aprova = cue(6, 2, "aprova");
  const testo = cue(6, 2, "testo");
  const pauso = cue(6, 2, "pauso");
  const reforco = cue(6, 2, "reforco");
  const nav = u >= p3 - 0.3 ? "agora" : u >= p2 - 0.3 ? "anuncios" : u >= envio - 0.3 ? "email" : u >= p1 - 0.3 ? "twitter" : "agora";
  const post = "Faltas custam caro para uma clínica pequena. A Nuvio confirma cada consulta sozinha.";
  const modal = prog(u, gasto - 0.2, 0.35) * (1 - prog(u, aprova + 0.6, 0.35));
  const series = (k: number, x: number) => {
    const growth = [0.3, 0.62, 0.26][k];
    const boost = k === 1 ? prog(u, reforco, 1.4) * 0.25 : 0;
    const paused = k !== 1 && u >= pauso;
    return 330 - 300 * Math.min(0.95, x * (growth + boost) * (paused ? Math.min(1, (pauso - testo) / 4) : 1));
  };
  const reveal = prog(u, testo, 2.4);
  return (
    <GridPaper>
      <TitleCard u={u} text="Hora de crescer." out={p1 - 0.6} />
      <Plane u={u} keys={[[0, 1, 960, 540], [D, 1, 960, 540]]}>
        <At u={u} t={p1 - 0.5} from="up" style={{ left: 0, top: 0 }}>
          <AppWindow nav={nav}>
            {/* Twitter */}
            <At u={u} t={0} out={envio - 0.4} from="fade" style={{ inset: 0 }}>
              <PageHead title="Twitter" sub="Posts na voz da Nuvio" />
              <div style={{ position: "absolute", left: 48, top: 170, display: "flex", gap: 10 }}>
                {([["twitter", "Twitter"], ["instagram", "Instagram"], ["linkedin", "LinkedIn"], ["mais", "+ mais canais"]] as [string, string][]).map(([w, l], i) => (
                  <span key={w} style={{ padding: "10px 18px", borderRadius: 10, fontSize: 21, fontWeight: 650, backgroundColor: i === 0 ? C.ink : C.paper, color: i === 0 ? C.onDark : C.inkSoft, border: `2px solid ${i === 0 ? C.ink : C.line}`, opacity: i === 0 ? 1 : fade(u, cue(6, 1, w), 0.3) }}>{l}</span>
                ))}
              </div>
              <Box style={{ position: "absolute", left: 48, top: 250, width: 900, padding: 34 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}><NuvioMark size={56} /><div><div style={{ fontSize: 25, fontWeight: 700 }}>Nuvio</div><div style={{ fontSize: 18, color: C.muted }}>@nuvio</div></div><span style={{ marginLeft: "auto" }}>{u >= pub ? <Tag>Publicado</Tag> : <Tag tone="muted">Rascunho</Tag>}</span></div>
                <div style={{ fontSize: 34, lineHeight: 1.35, marginTop: 22, minHeight: 140 }}><Typing text={post} u={u} at={cue(6, 1, "escrevo")} cps={post.length / (pub - cue(6, 1, "escrevo") - 0.2)} /></div>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 18, opacity: fade(u, cue(6, 1, "voz")) }}><Check on size={24} /><span style={{ fontSize: 20, color: C.inkSoft }}>Na voz da marca: acolhedor e claro</span></div>
              </Box>
            </At>
            {/* E-mail e prospecção */}
            <At u={u} t={envio - 0.3} out={p2 - 0.4} from="fade" style={{ inset: 0 }}>
              <PageHead title="E-mail" sub="Prospecção com mensagens pensadas para cada pessoa" />
              <Box style={{ position: "absolute", left: 48, top: 170, width: 940, display: "flex", alignItems: "center", gap: 16, padding: "18px 26px" }}>
                <span style={{ fontSize: 20, color: C.muted }}>De</span>
                <span style={{ fontFamily: MONO, fontSize: 26, fontWeight: 700, padding: "4px 10px", borderRadius: 8, backgroundColor: u >= cue(6, 1, "empresa") && u < cue(6, 1, "comeco") + 1 ? C.emberTint : "transparent" }}>nuvio@adremai.com</span>
                {u >= cue(6, 1, "criei") ? <span style={{ marginLeft: "auto", opacity: fade(u, cue(6, 1, "criei")) }}><Tag tone="ember">criado pelo Adremai no começo</Tag></span> : null}
              </Box>
              <Box style={{ position: "absolute", left: 48, top: 280, width: 940, padding: "4px 26px" }}>
                {LEADS.map(([n, co, subj], i) => {
                  const t = cue(6, 1, "procuro") + i * 0.35;
                  const replied = i === 0 && u >= responde;
                  return u >= t ? (
                    <div key={n} style={{ height: 112, display: "flex", alignItems: "center", gap: 18, borderBottom: i < 2 ? `1.5px solid ${C.line}` : "none", opacity: fade(u, t, 0.25) }}>
                      <span style={{ width: 48, height: 48, borderRadius: 99, backgroundColor: C.beige, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 20 }}>{n.replace(/^Dr[a]?\. /, "")[0]}</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 23, fontWeight: 700 }}>{n} · <span style={{ fontWeight: 500, color: C.muted }}>{co}</span></div>
                        <div style={{ fontSize: 20, color: C.inkSoft, marginTop: 4 }}><Typing text={subj} u={u} at={cue(6, 1, "mensagens") + i * 0.4} cps={40} caret={false} /></div>
                      </div>
                      {replied ? <Tag>Respondeu</Tag> : <Tag tone="muted">Enviado</Tag>}
                    </div>
                  ) : null;
                })}
              </Box>
              <At u={u} t={cue(6, 1, "sabendo")} from="right" style={{ left: 1020, top: 170 }}>
                <Box style={{ width: 412, padding: 22, border: `2px solid ${C.ember}` }}>
                  <div style={{ fontSize: 17, fontWeight: 700, color: C.emberStrong }}>Nova resposta</div>
                  <div style={{ fontSize: 22, marginTop: 8, lineHeight: 1.35 }}>“Oi! Faz sentido. Podemos conversar terça?”</div>
                  <div style={{ fontSize: 17, color: C.muted, marginTop: 6 }}>Dra. Bianca · Clínica Lumo</div>
                </Box>
              </At>
              <At u={u} t={cue(6, 1, "reuniao")} from="right" style={{ left: 1020, top: 400 }}>
                <Box style={{ width: 412, padding: 22 }}>
                  <Label>Agenda</Label>
                  <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 12 }}>
                    <div style={{ width: 70, textAlign: "center", borderRadius: 12, border: `2px solid ${C.line}`, padding: "6px 0" }}><div style={{ fontSize: 15, color: C.ember, fontWeight: 700 }}>TER</div><div style={{ fontSize: 30, fontWeight: 750 }}>14</div></div>
                    <div><div style={{ fontSize: 23, fontWeight: 700 }}>Conversa com Bianca</div><div style={{ fontSize: 19, color: C.muted }}>10:00 · 30 min</div></div>
                  </div>
                </Box>
              </At>
            </At>
            {/* Anúncios: preparo, aprovação, testes dentro do limite */}
            <At u={u} t={p2 - 0.3} out={p3 - 0.4} from="fade" style={{ inset: 0 }}>
              <PageHead title="Anúncios" sub="Campanha · Nuvio" right={u >= aprova ? <Tag>Ativa · teto diário aprovado</Tag> : <Tag tone="muted">Aguardando sua aprovação</Tag>} />
              <At u={u} t={0} out={testo - 0.4} from="fade" style={{ inset: 0 }}>
                <Box style={{ position: "absolute", left: 48, top: 170, width: 1384, padding: "8px 28px" }}>
                  <div style={{ height: 86, display: "flex", alignItems: "center", gap: 24, borderBottom: `1.5px solid ${C.line}`, opacity: fade(u, cue(6, 2, "publico")) }}><span style={{ width: 160, fontSize: 18, fontWeight: 700, letterSpacing: "0.1em", color: C.muted }}>PÚBLICO</span><span style={{ fontSize: 25 }}>Donos e gestores de clínicas pequenas</span></div>
                  <div style={{ height: 300, display: "flex", alignItems: "center", gap: 24, borderBottom: `1.5px solid ${C.line}` }}>
                    <span style={{ width: 160, fontSize: 18, fontWeight: 700, letterSpacing: "0.1em", color: C.muted, opacity: fade(u, cue(6, 2, "criativos")) }}>CRIATIVOS</span>
                    {CREATIVES.map(([t, bg, fg], i) => (
                      <div key={t} style={{ width: 250, height: 250, borderRadius: 18, backgroundColor: bg, border: bg === NUVIO.cream ? `2px solid ${C.line}` : "none", position: "relative", overflow: "hidden", opacity: fade(u, cue(6, 2, "criativos") + i * 0.2, 0.3) }}>
                        <div style={{ position: "absolute", left: 22, top: 22, right: 22, fontSize: 32, fontWeight: 750, letterSpacing: "-0.04em", lineHeight: 1.05, color: fg }}>{t}</div>
                        <div style={{ position: "absolute", left: 22, bottom: 22 }}><NuvioMark size={44} /></div>
                      </div>
                    ))}
                  </div>
                  <div style={{ height: 86, display: "flex", alignItems: "center", gap: 24, opacity: fade(u, cue(6, 2, "textos")) }}><span style={{ width: 160, fontSize: 18, fontWeight: 700, letterSpacing: "0.1em", color: C.muted }}>TEXTOS</span><span style={{ fontSize: 25 }}>“Sua clínica perde horários com faltas? A Nuvio confirma por você.”</span></div>
                </Box>
              </At>
              <At u={u} t={testo - 0.2} from="fade" style={{ inset: 0 }}>
                <Box style={{ position: "absolute", left: 48, top: 170, width: 1000, height: 560 }}>
                  <Label>Resultados por versão</Label>
                  <svg width={950} height={420} style={{ marginTop: 20 }}>
                    <line x1={0} y1={95} x2={950} y2={95} stroke={C.ember} strokeWidth={3} strokeDasharray="10 8" opacity={fade(u, cue(6, 2, "limite"))} />
                    {[0, 1, 2].map((k) => {
                      const pts = Array.from({ length: 30 }, (_, i) => i / 29).filter((x) => x <= reveal).map((x) => `${x * 900},${series(k, x)}`).join(" ");
                      return <polyline key={k} points={pts} fill="none" stroke={k === 1 ? C.olive : u >= pauso ? C.lineStrong : C.copper} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />;
                    })}
                  </svg>
                  <div style={{ position: "absolute", right: 30, top: 108, fontSize: 18, fontWeight: 650, color: C.emberStrong, opacity: fade(u, cue(6, 2, "limite")) }}>teto diário que você aprovou</div>
                </Box>
                <Box style={{ position: "absolute", left: 1072, top: 170, width: 360, height: 560, padding: "16px 22px" }}>
                  {["A", "B", "C"].map((v, k) => (
                    <div key={v} style={{ height: 120, display: "flex", alignItems: "center", gap: 16, borderBottom: `1.5px solid ${C.line}`, fontSize: 25, fontWeight: 650, opacity: fade(u, testo + k * 0.2) }}>
                      <span style={{ width: 16, height: 16, borderRadius: 99, backgroundColor: k === 1 ? C.olive : u >= pauso ? C.lineStrong : C.copper }} />Versão {v}
                      <span style={{ marginLeft: "auto" }}>{k === 1 ? (u >= reforco ? <Tag>+ verba</Tag> : <Tag tone="muted">testando</Tag>) : u >= pauso ? <Tag tone="muted">pausada</Tag> : <Tag tone="muted">testando</Tag>}</span>
                    </div>
                  ))}
                  {u >= cue(6, 2, "madrugada") ? <div style={{ marginTop: 18, fontSize: 19, lineHeight: 1.4, opacity: fade(u, cue(6, 2, "madrugada")) }}><span style={{ fontFamily: MONO, color: C.muted }}>03:12</span> verba movida para a versão B, dentro do teto</div> : null}
                </Box>
              </At>
              {/* Aprovação do teto diário */}
              {modal > 0 ? (
                <div style={{ position: "absolute", inset: 0, backgroundColor: `rgba(25,27,24,${0.28 * modal})` }}>
                  <div style={{ position: "absolute", left: 390, top: 210, width: 700, opacity: modal, transform: `translateY(${(1 - modal) * 20}px)` }}>
                    <Box style={{ padding: 34, boxShadow: "0 30px 80px rgba(0,0,0,0.25)" }}>
                      <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: "-0.03em" }}>Ativar campanha</div>
                      <div style={{ fontSize: 22, color: C.inkSoft, marginTop: 8 }}>Eu não gasto nada sem você. Defina o teto diário:</div>
                      <div style={{ marginTop: 22, height: 70, borderRadius: 14, border: `2px solid ${C.ember}`, display: "flex", alignItems: "center", padding: "0 22px", fontSize: 26, fontWeight: 650 }}>Teto diário<span style={{ marginLeft: "auto", fontFamily: MONO, color: C.inkSoft }}>definido por você</span></div>
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 14, marginTop: 24 }}>
                        <span style={{ padding: "14px 24px", borderRadius: 12, border: `2px solid ${C.line}`, fontSize: 22, fontWeight: 650 }}>Agora não</span>
                        <span style={{ padding: "14px 28px", borderRadius: 12, backgroundColor: u >= aprova ? C.olive : C.ember, color: "#fff", fontSize: 22, fontWeight: 700 }}>{u >= aprova ? "✓ Aprovado" : "Aprovar e ativar"}</span>
                      </div>
                    </Box>
                  </div>
                </div>
              ) : null}
            </At>
            {/* Resumo da semana */}
            <At u={u} t={p3 - 0.3} from="fade" style={{ inset: 0 }}>
              <PageHead title="Resumo da semana" sub="Toda segunda, no seu e-mail e aqui" />
              <div style={{ position: "absolute", left: 48, top: 170, display: "flex", gap: 22 }}>
                {[["Visitas no site", "1.240"], ["Respostas", "18"], ["Reuniões marcadas", "6"]].map(([l, v], i) => (
                  <Box key={l} style={{ width: 446, opacity: fade(u, cue(6, 3, "aconteceu") + i * 0.2) }}><Label>{l}</Label><div style={{ fontSize: 72, fontWeight: 750, letterSpacing: "-0.05em", marginTop: 8 }}>{v}</div></Box>
                ))}
              </div>
              <At u={u} t={cue(6, 3, "proximo")} style={{ left: 48, top: 420 }}>
                <div style={{ width: 1384, padding: "30px 34px", borderRadius: 18, backgroundColor: C.ink, color: C.onDark, display: "flex", alignItems: "center", gap: 20 }}>
                  <AdremaiAvatar size={52} />
                  <div><div style={{ fontSize: 18, fontWeight: 700, letterSpacing: "0.1em", color: C.copper }}>PRÓXIMO PASSO QUE EU RECOMENDO</div><div style={{ fontSize: 30, fontWeight: 650, marginTop: 6 }}>Levar a versão B dos anúncios para clínicas odontológicas.</div></div>
                </div>
              </At>
            </At>
          </AppWindow>
        </At>
        <NameCursor u={u} name="Adremai" tone="ember" path={[[pub - 0.8, 1300, 900], [pub, 1180, 330], [pub + 0.8, 1300, 700]]} clicks={[pub]} out={pub + 0.6} />
        <NameCursor u={u} name="Você" path={[[aprova - 1.0, 1500, 950], [aprova, MAIN.x + 390 + 560, MAIN.y + 210 + 270], [aprova + 0.8, 1600, 980]]} clicks={[aprova]} out={aprova + 0.6} />
      </Plane>
    </GridPaper>
  );
};

/** Troca de palavra destacada, como "Plan/Build/Work at the speed of thought" das referências. */
const Swap = ({ u, items, suffix }: { u: number; items: [number, string][]; suffix: string }) => {
  const cur = [...items].reverse().find(([t]) => u >= t);
  if (!cur) return null;
  const k = prog(u, cur[0], 0.35, ease);
  return (
    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "center", gap: 22, fontFamily: SERIF, fontSize: 92, color: C.ink }}>
      <span style={{ position: "relative", padding: "0 14px", backgroundColor: `rgba(189,98,70,${0.14 * k})`, borderRadius: 10 }}>
        <span style={{ opacity: k }}>{cur[1]}</span>
        <span style={{ position: "absolute", left: 8, bottom: -42, padding: "4px 10px", borderRadius: 7, backgroundColor: C.ember, color: "#fff", fontFamily: SANS, fontSize: 18, fontWeight: 650, opacity: k }}>Adremai</span>
      </span>
      <span>{suffix}</span>
    </div>
  );
};

const COMPANIES: [string, string, string, string][] = [["primeira", "Nuvio", "agenda inteligente para clínicas", NUVIO.blue], ["segunda", "Rotafix", "roteiros para entregadores autônomos", "#3d5a3a"], ["terceira", "Lumetra", "propostas para agências pequenas", "#6a3f5c"]];

/** 7 · "Como é trabalhar comigo". */
export const Cap7 = () => {
  const u = useT();
  const D = CHAPTERS[6].seconds;
  const [p1] = paraSpan(7, 1);
  const [p2] = paraSpan(7, 2);
  const [p3] = paraSpan(7, 3);
  const pede = cue(7, 0, "pede");
  const entrego = cue(7, 0, "entrego");
  const ask = "Preciso de uma landing para a campanha de janeiro.";
  const strike = (t: number) => prog(u, t, 0.5, ease);
  return (
    <GridPaper>
      <TitleCard u={u} text="Como é trabalhar comigo." out={cue(7, 0, "aprender") - 0.6} />
      {/* "não precisa aprender mais uma ferramenta, nem configurar painel nenhum" */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 380, display: "flex", flexDirection: "column", alignItems: "center", gap: 26, opacity: 1 - prog(u, pede - 0.6, 0.4) }}>
        {([["aprender", "Aprender mais uma ferramenta", "ferramenta"], ["configurar", "Configurar mais um painel", "nenhum"]] as [string, string, string][]).map(([w, t, s]) => (
          <div key={w} style={{ position: "relative", fontFamily: SERIF, fontSize: 70, color: C.inkSoft, opacity: fade(u, cue(7, 0, w) - 0.2) }}>
            {t}
            <div style={{ position: "absolute", left: -10, right: -10, top: "54%", height: 6, borderRadius: 9, backgroundColor: C.ember, transformOrigin: "0 50%", transform: `scaleX(${strike(cue(7, 0, s))})` }} />
          </div>
        ))}
      </div>
      {/* "Você pede, em uma frase. E eu entrego o trabalho pronto." + "Eu aprendo conforme nós crescemos." */}
      <At u={u} t={pede - 0.4} out={p2 - 0.4} from="up" style={{ left: 360, top: 250 }}>
        <div style={{ width: 1200, display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ height: 96, borderRadius: 22, border: `3px solid ${C.ember}`, backgroundColor: "#fff", display: "flex", alignItems: "center", padding: "0 30px", fontFamily: SANS, fontSize: 34, fontWeight: 550, boxShadow: "0 24px 60px rgba(25,27,24,0.1)" }}>
            <Typing text={ask} u={u} at={pede} cps={ask.length / (cue(7, 0, "frase") + 0.4 - pede)} />
            <span style={{ marginLeft: "auto", width: 52, height: 52, borderRadius: 14, backgroundColor: u >= cue(7, 0, "frase") + 0.4 ? C.ember : C.line, color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 26 }}>↑</span>
          </div>
          {u >= entrego - 0.2 ? (
            <div style={{ fontFamily: SANS, opacity: fade(u, entrego - 0.2) }}>
              <Bubble who="adremai" size={30}>Pronto. A landing está no ar e o link já foi para a campanha. <span style={{ marginLeft: 10, verticalAlign: "middle" }}><Tag size={20}>Entregue</Tag></span></Bubble>
            </div>
          ) : null}
          <At u={u} t={p1 - 0.1} from="up" style={{ position: "relative" }}>
            <Box style={{ marginLeft: 52, width: 760, fontFamily: SANS }}>
              <Label>O que eu aprendi sobre a Nuvio</Label>
              {["Clínicas respondem melhor de manhã", "Textos curtos convertem mais", "Odontologia é o melhor público"].map((l, i) => <div key={l} style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 14, fontSize: 24, opacity: fade(u, p1 + 0.3 + i * 0.4) }}><Check on size={26} />{l}</div>)}
            </Box>
          </At>
        </div>
      </At>
      {/* "Um site. Mais clientes. Um lançamento. Um resumo da semana. Pediu à noite? De manhã está pronto." */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 380, opacity: fade(u, p2 - 0.2) * (1 - prog(u, cue(7, 2, "pediu") - 0.3, 0.3)) }}>
        <Swap u={u} items={[[cue(7, 2, "site") - 0.1, "Um site"], [cue(7, 2, "clientes") - 0.2, "Mais clientes"], [cue(7, 2, "lancamento") - 0.2, "Um lançamento"], [cue(7, 2, "resumo") - 0.2, "Um resumo"]]} suffix="pronto." />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 380, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, opacity: fade(u, cue(7, 2, "pediu") - 0.1) * (1 - prog(u, p3 - 0.4, 0.3)) }}>
        <div style={{ fontFamily: SERIF, fontSize: 84, color: C.inkSoft }}>Pediu à noite?</div>
        <div style={{ fontFamily: SERIF, fontSize: 84, fontStyle: "italic", color: C.ember, opacity: fade(u, cue(7, 2, "manha") - 0.1) }}>De manhã, está pronto.</div>
      </div>
      {/* "a primeira… a segunda… a terceira. Eu cuido de todas." */}
      <At u={u} t={p3 - 0.3} from="up" style={{ left: 0, top: 0 }}>
        <AppWindow company={null} url="adremai.com/empresas">
          <PageHead title="Suas empresas" sub={u >= cue(7, 3, "todas") ? "O Adremai cuida de todas" : "Portfólio"} />
          <div style={{ position: "absolute", left: 48, top: 180, display: "flex", gap: 24 }}>
            {COMPANIES.map(([w, n, d, color]) => {
              const t = cue(7, 3, w);
              return (
                <div key={n} style={{ width: 445, height: 300, borderRadius: 20, border: `2px solid ${C.line}`, padding: 28, backgroundColor: "#fff", opacity: u >= t ? fade(u, t, 0.3) : 0, transform: `translateY(${u >= t ? (1 - prog(u, t, 0.4, ease)) * 20 : 20}px)` }}>
                  {n === "Nuvio" ? <NuvioMark size={64} /> : <span style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: color, color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 32, fontWeight: 750 }}>{n[0]}</span>}
                  <div style={{ fontSize: 36, fontWeight: 750, letterSpacing: "-0.04em", marginTop: 18 }}>{n}</div>
                  <div style={{ fontSize: 20, color: C.muted, marginTop: 4 }}>{d}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 22 }}><Tag>No ar</Tag>{u >= cue(7, 3, "todas") ? <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 18, color: C.inkSoft, opacity: fade(u, cue(7, 3, "todas")) }}><AdremaiAvatar size={28} />cuidando</span> : null}</div>
                </div>
              );
            })}
          </div>
        </AppWindow>
      </At>
      <DotWipe u={u} at={D - 0.95} x={960} y={540} to={C.dark} />
    </GridPaper>
  );
};

/** 8 · Fecho (escuro). */
export const Cap8 = () => {
  const u = useT();
  return (
    <GridPaper dark>
      <div style={{ position: "absolute", left: 0, right: 0, top: 250, display: "flex", flexDirection: "column", alignItems: "center", gap: 34 }}>
        <At u={u} t={cue(8, 0, "adremai")} from="zoom" style={{ position: "relative" }}><div style={{ borderRadius: 28, padding: 0, boxShadow: "0 40px 100px rgba(0,0,0,0.5)" }}><OfficialLogotype width={560} /></div></At>
        <div style={{ height: 80, fontFamily: SERIF, fontSize: 66, color: C.onDark }}><Typing text="O seu cofundador de IA." u={u} at={cue(8, 0, "seu")} cps={18} caret={u < cue(8, 1, "voce")} /></div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 26, marginTop: 14, fontSize: 48, lineHeight: 1 }}>
          <span style={{ fontFamily: SANS, fontWeight: 600, letterSpacing: "-0.03em", color: C.onDarkMuted, opacity: fade(u, cue(8, 1, "voce"), 0.4) }}>Você traz a ideia.</span>
          <span style={{ fontFamily: SERIF, fontStyle: "italic", color: C.copper, opacity: fade(u, cue(8, 1, "eu"), 0.4) }}>Eu cuido do resto.</span>
        </div>
      </div>
    </GridPaper>
  );
};

