// Capítulo 3 · "Da ideia à empresa", dentro do Adremai: conversa → Nuvio → pesquisa → nome e domínio → identidade.
import { Plane, prog, Typing, useT } from "../../kit";
import { C, MONO, SERIF } from "../../theme";
import { NUVIO, NuvioMark } from "../nuvio";
import { CHAPTERS, cue, paraSpan } from "../timeline";
import { AppWindow, At, Bar, Box, Bubble, Check, fade, GridPaper, Label, MAIN, NameCursor, PageHead, Tag, TitleCard } from "./ui";

const OPTS = ["Tenho uma ideia pronta", "Tenho uma ideia vaga", "Não tenho ideia"];
const SOURCES = ["Pesquisa setorial sobre clínicas particulares", "Relatório sobre faltas em consultas", "Entrevistas públicas com gestores de clínicas", "Páginas de preço de 6 agendas online"];
const RIVALS: [string, string][] = [["AgendaFácil+", "agenda e lembretes"], ["ClinPlan", "gestão completa, cara"], ["MarcaJá", "marcação por WhatsApp"]];
const NAMES: [string, number, string, boolean][] = [["Agendia", 0.58, "agendia.com.br", false], ["Clinni", 0.66, "clinni.com.br", false], ["Nuvio", 0.91, "nuvio.com.br", true]];

export const Cap3 = () => {
  const u = useT();
  const D = CHAPTERS[2].seconds;
  const [p2] = paraSpan(3, 2);
  const [p3] = paraSpan(3, 3);
  const [p4] = paraSpan(3, 4);
  const conversa = cue(3, 0, "conversa");
  const hover = [cue(3, 0, "pronta") - 0.3, cue(3, 0, "vaga") - 0.3, cue(3, 0, "nenhuma") - 0.3];
  const click = cue(3, 1, "ideia");
  const proponho = cue(3, 1, "proponho");
  const nuvio = cue(3, 1, "nuvio");
  const docd = cue(3, 4, "documentado");
  const idea = "Proponho a Nuvio: uma agenda inteligente para clínicas, que confirma as consultas sozinha e reduz as faltas.";
  const optY = (i: number) => MAIN.y + 300 + i * 110 + 45;
  // Câmera: parada; aproxima com intenção na hipótese e no comentário final.
  const hyp = cue(3, 2, "encontro");
  const pedir = cue(3, 4, "pedir");
  const keys: [number, number, number, number][] = [[0, 1, 960, 540], [hyp - 0.2, 1, 960, 540], [hyp + 0.8, 1.18, 1050, 700], [p3 - 0.5, 1.18, 1050, 700], [p3 + 0.4, 1, 960, 540], [pedir - 0.4, 1, 960, 540], [pedir + 0.6, 1.25, 1180, 520], [D, 1.27, 1185, 520]];
  return (
    <GridPaper>
      <TitleCard u={u} text="Da ideia à empresa." out={conversa - 0.5} />
      <Plane u={u} keys={keys}>
        <At u={u} t={conversa - 0.3} from="up" style={{ left: 0, top: 0 }}>
          <AppWindow company={u >= nuvio ? "Nuvio" : null} nav={u >= docd ? "documentos" : u >= p2 ? "negocio" : undefined} url={u < p2 ? "adremai.com/nova" : "adremai.com/empresas/nuvio"}>
            {/* Conversa inicial */}
            <At u={u} t={0} out={p2 - 0.3} from="fade" style={{ inset: 0 }}>
              <div style={{ position: "absolute", left: 0, right: 0, top: 120 - 220 * prog(u, proponho - 0.6, 0.7), textAlign: "center", fontFamily: SERIF, fontSize: 64, opacity: 1 - prog(u, proponho - 0.6, 0.5) }}>O que vamos construir?</div>
              <div style={{ position: "absolute", left: 290, top: 300 - 220 * prog(u, proponho - 0.6, 0.7), width: 900, opacity: 1 - prog(u, proponho - 0.6, 0.5) }}>
                {OPTS.map((o, i) => {
                  const on = u >= hover[i] && (i === 2 || u < hover[i + 1]);
                  const picked = i === 2 && u >= click;
                  return <div key={o} style={{ height: 90, marginBottom: 20, borderRadius: 18, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 32px", fontSize: 30, fontWeight: 650, border: `2px solid ${on || picked ? C.ember : C.line}`, backgroundColor: picked ? C.ember : on ? C.emberTint : C.paper, color: picked ? "#fff" : C.ink }}>{o}<span>→</span></div>;
                })}
              </div>
              <div style={{ position: "absolute", left: 240, right: 240, top: 170, display: "flex", flexDirection: "column", gap: 22, opacity: fade(u, proponho - 0.3) }}>
                <Bubble who="voce" size={28}>Não tenho ideia. Me propõe uma?</Bubble>
                {u >= proponho ? <Bubble who="adremai" size={30}><Typing text={idea} u={u} at={proponho} cps={idea.length / (cue(3, 1, "faltas") + 0.4 - proponho)} /></Bubble> : null}
                {u >= nuvio ? (
                  <div style={{ alignSelf: "flex-start", marginLeft: 52, display: "flex", alignItems: "center", gap: 18, padding: "18px 24px", borderRadius: 18, border: `2px solid ${C.line}`, backgroundColor: NUVIO.cream, opacity: fade(u, nuvio) }}>
                    <NuvioMark size={64} draw={prog(u, nuvio, 1)} />
                    <div><div style={{ fontSize: 34, fontWeight: 750, letterSpacing: "-0.04em", color: NUVIO.ink }}>Nuvio</div><div style={{ fontSize: 20, color: C.muted }}>agenda inteligente para clínicas</div></div>
                  </div>
                ) : null}
              </div>
            </At>

            {/* Pesquisa: fontes, concorrentes, hipótese */}
            <At u={u} t={p2 - 0.1} out={p3 - 0.3} from="fade" style={{ inset: 0 }}>
              <PageHead title="Pesquisa de mercado" sub="O negócio · Nuvio" right={u >= cue(3, 2, "registro") ? <Tag>4 fontes registradas</Tag> : <Tag tone="muted">pesquisando…</Tag>} />
              <At u={u} t={cue(3, 2, "fontes")} style={{ left: 48, top: 170 }}>
                <Box style={{ width: 800, height: 400 }}>
                  <Label>Fontes lidas</Label>
                  {SOURCES.map((s, i) => {
                    const t = cue(3, 2, "fontes") + i * 0.35;
                    return u >= t ? (
                      <div key={s} style={{ display: "flex", alignItems: "center", gap: 14, height: 72, borderBottom: `1.5px solid ${C.line}`, fontSize: 23, opacity: fade(u, t, 0.25) }}>
                        <span style={{ flex: 1 }}>{s}</span>
                        {u >= cue(3, 2, "registro") + i * 0.15 ? <span style={{ fontFamily: MONO, fontSize: 16, color: C.olive, opacity: fade(u, cue(3, 2, "registro") + i * 0.15, 0.2) }}>✓ fonte e data</span> : null}
                      </div>
                    ) : null;
                  })}
                </Box>
              </At>
              <At u={u} t={cue(3, 2, "concorrentes")} style={{ left: 880, top: 170 }}>
                <Box style={{ width: 552, height: 400 }}>
                  <Label>Concorrentes</Label>
                  {RIVALS.map(([n, d], i) => (
                    <div key={n} style={{ height: 96, borderBottom: i < 2 ? `1.5px solid ${C.line}` : "none", display: "flex", flexDirection: "column", justifyContent: "center", opacity: fade(u, cue(3, 2, "concorrentes") + i * 0.3, 0.25) }}>
                      <span style={{ fontSize: 26, fontWeight: 700 }}>{n}</span><span style={{ fontSize: 20, color: C.muted }}>{d}</span>
                    </div>
                  ))}
                </Box>
              </At>
              <At u={u} t={hyp} style={{ left: 48, top: 600 }}>
                <div style={{ width: 1384, height: 150, borderRadius: 18, border: "3px dashed #d4a017", backgroundColor: "#fff8e6", padding: "24px 30px", display: "flex", alignItems: "center", gap: 24 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 28, fontWeight: 650 }}>Clínicas pequenas pagariam pela confirmação automática?</div>
                    <div style={{ fontSize: 21, color: "#7a5200", marginTop: 6, opacity: fade(u, cue(3, 2, "invento")) }}>Não encontrei dado sobre isso. Não vou inventar.</div>
                  </div>
                  {u >= cue(3, 2, "hipotese") ? <Tag tone="amber" size={22}>Hipótese</Tag> : null}
                </div>
              </At>
            </At>

            {/* Nome e domínio */}
            <At u={u} t={p3 - 0.1} out={p4 - 0.3} from="fade" style={{ inset: 0 }}>
              <PageHead title="Nome e domínio" sub="O negócio · Nuvio" />
              <Box style={{ position: "absolute", left: 48, top: 170, width: 1384, padding: "10px 30px" }}>
                {NAMES.map(([n, sc, dom, free], i) => {
                  const chosen = free && u >= cue(3, 3, "escolho");
                  return (
                    <div key={n} style={{ height: 120, display: "flex", alignItems: "center", gap: 30, borderBottom: i < 2 ? `1.5px solid ${C.line}` : "none", margin: "0 -30px", padding: "0 30px", backgroundColor: chosen ? C.emberTint : "transparent", opacity: fade(u, cue(3, 3, "nomes") + i * 0.25, 0.25) }}>
                      <span style={{ width: 220, fontSize: 38, fontWeight: 750, letterSpacing: "-0.04em" }}>{n}</span>
                      <div style={{ width: 420 }}><Bar u={u} at={cue(3, 3, "nomes") + i * 0.25} to={sc} color={chosen ? C.ember : C.lineStrong} /></div>
                      <span style={{ width: 300, fontFamily: MONO, fontSize: 22, opacity: fade(u, cue(3, 3, "dominio") + i * 0.2) }}>{dom}</span>
                      <span style={{ width: 160, opacity: fade(u, cue(3, 3, "livre") + i * 0.15) }}>{free ? <Tag>livre</Tag> : <Tag tone="muted">ocupado</Tag>}</span>
                      <span style={{ marginLeft: "auto" }}>{chosen ? <Tag tone="ember" size={20}>Escolhido</Tag> : null}</span>
                    </div>
                  );
                })}
              </Box>
            </At>

            {/* Identidade da marca, documentada */}
            <At u={u} t={p4 - 0.1} from="fade" style={{ inset: 0 }}>
              <PageHead title="Identidade de marca" sub={u >= docd ? "Documentos · atualizado agora" : "Nuvio"} />
              <div style={{ position: "absolute", left: 48, top: 170, display: "flex", gap: 18 }}>
                {[NUVIO.blue, NUVIO.sky, NUVIO.cream, NUVIO.ink, NUVIO.coral].map((c, i) => (
                  <div key={c} style={{ width: 150, opacity: fade(u, cue(3, 4, "cores") + i * 0.12, 0.25) }}>
                    <div style={{ height: 150, borderRadius: 18, backgroundColor: c, border: c === NUVIO.cream ? `2px solid ${C.line}` : "none" }} />
                    <div style={{ fontFamily: MONO, fontSize: 17, color: C.muted, marginTop: 8 }}>{c.toUpperCase()}</div>
                  </div>
                ))}
              </div>
              <At u={u} t={cue(3, 4, "simbolo")} style={{ left: 900, top: 170 }}>
                <Box style={{ width: 532, height: 220, display: "flex", alignItems: "center", gap: 28, backgroundColor: NUVIO.cream }}>
                  <NuvioMark size={150} draw={prog(u, cue(3, 4, "simbolo"), 1.1)} />
                  <div style={{ fontSize: 22, color: C.inkSoft, lineHeight: 1.35 }}>Símbolo: uma nuvem que forma um “n”.</div>
                </Box>
              </At>
              <At u={u} t={cue(3, 4, "tipografia")} style={{ left: 48, top: 430 }}>
                <Box style={{ width: 640, height: 210 }}>
                  <Label>Tipografia</Label>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 24, marginTop: 10 }}><span style={{ fontSize: 110, fontWeight: 750, letterSpacing: "-0.06em", color: NUVIO.blue, lineHeight: 1 }}>Aa</span><span style={{ fontSize: 24, fontWeight: 650 }}>Sora para títulos, Inter para textos</span></div>
                </Box>
              </At>
              <At u={u} t={cue(3, 4, "jeito")} style={{ left: 712, top: 430 }}>
                <Box style={{ width: 720, height: 210 }}>
                  <Label>Jeito de falar</Label>
                  <div style={{ fontSize: 30, marginTop: 16, lineHeight: 1.3 }}>Acolhedor e claro, sem jargão médico.</div>
                </Box>
              </At>
              <At u={u} t={cue(3, 4, "decisao")} style={{ left: 48, top: 664 }}>
                <div style={{ width: 1384, fontSize: 22, color: C.inkSoft, display: "flex", gap: 12, alignItems: "center" }}><Check on size={26} />Cada decisão explicada: o azul passa confiança sem a frieza de hospital.</div>
              </At>
              {/* "se quiser, pedir para mudar": comentário no estilo das referências */}
              <At u={u} t={pedir - 0.3} from="zoom" style={{ left: 560, top: 300 }}>
                <div style={{ width: 560, borderRadius: 18, backgroundColor: "#fff", border: `2px solid ${C.line}`, boxShadow: "0 24px 60px rgba(25,27,24,0.16)", padding: "18px 22px" }}>
                  <div style={{ fontSize: 16, color: C.muted, fontWeight: 650 }}>Comentário · Identidade de marca</div>
                  <div style={{ fontSize: 23, marginTop: 10, minHeight: 64, lineHeight: 1.35 }}><span style={{ color: C.ember, fontWeight: 700 }}>@Adremai </span><Typing text="deixa o azul um pouco mais escuro?" u={u} at={pedir} cps={24} /></div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, fontSize: 18 }}><Check on size={22} />Enviar ao Adremai<span style={{ marginLeft: "auto", width: 40, height: 40, borderRadius: 10, backgroundColor: C.ember, color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>↑</span></div>
                </div>
              </At>
            </At>
          </AppWindow>
        </At>
        <NameCursor u={u} name="Você" path={[[hover[0] - 0.4, 1700, 900], [hover[0], 1460, optY(0)], [hover[1], 1460, optY(1)], [hover[2], 1460, optY(2)], [click, 1460, optY(2)], [click + 0.9, 1700, 980]]} clicks={[click]} out={click + 0.7} />
        <NameCursor u={u} name="Adremai" tone="ember" path={[[cue(3, 3, "escolho") - 0.7, 1780, 900], [cue(3, 3, "escolho"), 1500, 590], [p4 - 0.2, 1560, 640]]} clicks={[cue(3, 3, "escolho")]} out={p4 - 0.4} />
        <NameCursor u={u} name="Você" path={[[pedir - 0.9, 1750, 900], [pedir - 0.3, 1200, 560], [D, 1210, 565]]} />
      </Plane>
    </GridPaper>
  );
};
