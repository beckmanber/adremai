// Capítulos 4 (o site no ar, editor e domínio) e 5 (documentos, painel, tarefas e turno da noite), dentro do Adremai.
import { Plane, lerp, prog, track, Typing, useT } from "../../kit";
import { C, MONO, SANS } from "../../theme";
import { NUVIO, NuvioMark } from "../nuvio";
import { CHAPTERS, cue, paraSpan } from "../timeline";
import { AppWindow, At, Bar, Box, Bubble, Check, ease, fade, GridPaper, Label, MAIN, NameCursor, navPoint, PageHead, Tag, TitleCard } from "./ui";

const BEN = ["Confirmação automática", "Menos faltas", "Agenda online 24h"];

/** O site da Nuvio, desenhado dentro da prévia. */
const NuvioSite = ({ u, built, title, troca, dup, swap }: { u: number; built: number; title: string; troca: number; dup: number; swap: number }) => {
  const reveal = (i: number) => prog(u, built + i * 0.35, 0.5, ease);
  const cards = u >= dup ? [...BEN, BEN[2]] : BEN;
  return (
    <div style={{ position: "absolute", inset: 0, backgroundColor: "#fff", fontFamily: SANS }}>
      <div style={{ height: 56, display: "flex", alignItems: "center", gap: 14, padding: "0 36px", borderBottom: `1.5px solid #ece6da`, opacity: reveal(0) }}><NuvioMark size={34} /><span style={{ fontSize: 22, fontWeight: 750, color: NUVIO.ink }}>Nuvio</span><span style={{ marginLeft: "auto", fontSize: 17, color: "#6b7480" }}>Recursos · Preços · Entrar</span></div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 56 + lerp(0, 220, swap), height: 300, backgroundColor: NUVIO.cream, padding: "54px 44px 0", clipPath: `inset(0 0 ${(1 - reveal(1)) * 100}% 0)` }}>
        <div style={{ fontSize: 54, fontWeight: 750, letterSpacing: "-0.05em", color: NUVIO.ink, lineHeight: 1.04, maxWidth: 700, outline: u >= troca - 0.5 && u < troca + 1.6 ? `3px dashed ${C.ember}` : "none", outlineOffset: 8 }}>{u >= troca ? <Typing text={title} u={u} at={troca} cps={28} /> : title}</div>
        <div style={{ marginTop: 26, display: "inline-block", padding: "14px 24px", borderRadius: 12, backgroundColor: NUVIO.blue, color: "#fff", fontWeight: 650, fontSize: 21 }}>Testar grátis</div>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 56 + lerp(310, 10, swap), height: 200, display: "flex", gap: 14, padding: "24px 36px", opacity: reveal(2) }}>
        {cards.map((b, i) => (
          <div key={i} style={{ flex: i === 3 ? prog(u, dup, 0.5, ease) : 1, minWidth: 0, overflow: "hidden", borderRadius: 14, border: `2px solid ${i >= 2 && u >= dup && u < dup + 1.4 ? C.ember : "#e6e2d8"}`, padding: 18 }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: NUVIO.sky }} />
            <div style={{ fontSize: 19, fontWeight: 700, marginTop: 12, whiteSpace: "nowrap", color: NUVIO.ink }}>{b}</div>
          </div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 60, backgroundColor: NUVIO.ink, opacity: reveal(3) }} />
    </div>
  );
};

/** 4 · "O site no ar". */
export const Cap4 = () => {
  const u = useT();
  const D = CHAPTERS[3].seconds;
  const crio = cue(4, 0, "crio");
  const built = cue(4, 0, "construido");
  const tested = cue(4, 0, "testado");
  const live = cue(4, 0, "ar");
  const addr = cue(4, 0, "endereco");
  const hour = cue(4, 0, "hora");
  const editor = cue(4, 1, "editor");
  const ask = cue(4, 1, "mudar", 1);
  const troca = cue(4, 1, "troca");
  const dup = cue(4, 1, "duplica");
  const ordem = cue(4, 1, "ordem");
  const pub = cue(4, 1, "publica");
  const prev = cue(4, 1, "anterior");
  const site2 = cue(4, 2, "site");
  const dom = cue(4, 2, "dominio");
  const swap = prog(u, ordem, 0.7, ease);
  const title = u < troca ? "Sua agenda se organiza sozinha." : "Menos faltas, sem esforço.";
  const P = { x: 48, y: 170, w: 960, h: 640 }; // prévia, na área principal
  const px = (x: number) => MAIN.x + P.x + x;
  const py = (y: number) => MAIN.y + P.y + y;
  const urlP = { x: MAIN.x + 48 + 130, y: MAIN.y + 118 };
  const oldGone = prog(u, dom, 0.35);
  const keys: [number, number, number, number][] = [[0, 1, 960, 540], [site2 - 0.3, 1, 960, 540], [site2 + 1.0, 2.3, urlP.x + 60, urlP.y + 30], [D, 2.32, urlP.x + 62, urlP.y + 30]];
  const step = (t: number) => u >= t;
  return (
    <GridPaper>
      <TitleCard u={u} text="O site no ar." out={crio - 0.4} />
      <Plane u={u} keys={keys}>
        <At u={u} t={crio - 0.3} from="up" style={{ left: 0, top: 0 }}>
          <AppWindow nav="site">
            {/* Cabeçalho: título, endereço e barra do editor */}
            <div style={{ position: "absolute", left: 48, top: 36, fontSize: 44, fontWeight: 700, letterSpacing: "-0.04em" }}>Site</div>
            <div style={{ position: "absolute", left: 48, top: 104, height: 40, display: "flex", alignItems: "center", gap: 14, opacity: fade(u, live) }}>
              <Tag tone={u >= live ? "olive" : "muted"}>● No ar</Tag>
              <span style={{ fontFamily: MONO, fontSize: 22, padding: "4px 10px", borderRadius: 8, border: `2px solid ${(u >= addr && u < addr + 1.6) || u >= dom - 0.3 ? C.ember : "transparent"}` }}>
                {u < dom ? "nuvio.adremai.site" : oldGone < 1 ? <span style={{ opacity: 1 - oldGone, textDecoration: "line-through", textDecorationColor: C.ember }}>nuvio.adremai.site</span> : <b><Typing text="nuvio.com.br" u={u} at={dom + 0.35} cps={16} /></b>}
              </span>
              {u >= dom + 1.3 ? <span style={{ opacity: fade(u, dom + 1.3) }}><Tag tone="ember">domínio próprio</Tag></span> : u >= hour ? <span style={{ fontSize: 19, color: C.muted, opacity: fade(u, hour) }}>publicado hoje, 14:32</span> : null}
            </div>
            <At u={u} t={editor} from="fade" style={{ right: 48, top: 44 }}>
              <div style={{ height: 60, borderRadius: 14, backgroundColor: C.ink, display: "flex", alignItems: "center", gap: 8, padding: "0 10px 0 18px", fontSize: 19, fontWeight: 650, color: C.onDark }}>
                <span style={{ color: C.copper, marginRight: 10 }}>Editor incluso</span>
                {[["Texto", troca], ["Duplicar", dup], ["Ordem", ordem]].map(([l, t]) => <span key={l as string} style={{ padding: "8px 14px", borderRadius: 9, color: u >= Number(t) && u < Number(t) + 1.2 ? C.ink : C.onDark, backgroundColor: u >= Number(t) && u < Number(t) + 1.2 ? C.copper : "transparent" }}>{l}</span>)}
                <span style={{ marginLeft: 8, padding: "10px 18px", borderRadius: 10, backgroundColor: u >= pub ? C.olive : C.ember, color: "#fff" }}>{u >= pub ? "✓ Publicado" : "Publicar"}</span>
              </div>
            </At>
            {/* Prévia do site */}
            <div style={{ position: "absolute", left: P.x, top: P.y, width: P.w, height: P.h, borderRadius: 16, overflow: "hidden", border: `2px solid ${C.line}`, backgroundColor: C.sunken }}>
              {u < built ? <div style={{ position: "absolute", inset: 30, display: "flex", flexDirection: "column", gap: 18, opacity: fade(u, crio) }}>{[60, 220, 160].map((h, i) => <div key={i} style={{ height: h, borderRadius: 12, backgroundColor: "#e3e4de" }} />)}</div> : null}
              {u >= built ? <NuvioSite u={u} built={built} title={title} troca={troca} dup={dup} swap={swap} /> : null}
            </div>
            {/* Coluna da direita: uma coisa por vez */}
            <At u={u} t={tested} out={ask - 0.3} from="right" style={{ left: 1040, top: 170 }}>
              <Box style={{ width: 392 }}>
                <Label>Testes</Label>
                {["Links", "Formulários", "Celular", "Acessibilidade"].map((t, i) => <div key={t} style={{ display: "flex", alignItems: "center", gap: 14, height: 62, fontSize: 24 }}><Check on={step(tested + 0.25 + i * 0.25)} />{t}</div>)}
              </Box>
            </At>
            <At u={u} t={ask - 0.1} out={troca - 0.3} from="right" style={{ left: 1040, top: 170, width: 392 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <Bubble who="voce" size={22}>Deixa o título mais direto?</Bubble>
                {u >= ask + 1.0 ? <div style={{ opacity: fade(u, ask + 1.0) }}><Bubble who="adremai" size={22}>Feito. Já está no ar.</Bubble></div> : null}
              </div>
            </At>
            <At u={u} t={troca - 0.1} out={prev - 0.3} from="right" style={{ left: 1040, top: 170 }}>
              <Box style={{ width: 392 }}>
                <Label>Alterações</Label>
                {[["Texto trocado", troca], ["Bloco duplicado", dup], ["Seções reordenadas", ordem], ["Nova versão publicada", pub]].map(([l, t]) => <div key={l as string} style={{ display: "flex", alignItems: "center", gap: 14, height: 62, fontSize: 23, opacity: step(Number(t)) ? 1 : 0.35 }}><Check on={step(Number(t))} />{l}</div>)}
              </Box>
            </At>
            <At u={u} t={prev - 0.1} from="right" style={{ left: 1040, top: 170 }}>
              <Box style={{ width: 392 }}>
                <Label>Versões</Label>
                <div style={{ marginTop: 14, padding: "14px 16px", borderRadius: 12, backgroundColor: C.oliveTint, fontSize: 24, fontWeight: 700, display: "flex" }}>v2<span style={{ marginLeft: "auto", fontSize: 18 }}>no ar</span></div>
                <div style={{ marginTop: 10, padding: "14px 16px", borderRadius: 12, border: `2px solid ${C.line}`, fontSize: 24, color: C.inkSoft, display: "flex", opacity: fade(u, cue(4, 1, "guardada")) }}>v1<span style={{ marginLeft: "auto", fontSize: 18 }}>guardada</span></div>
              </Box>
            </At>
          </AppWindow>
        </At>
        <NameCursor u={u} name="Você" path={[[troca - 0.9, 1500, 980], [troca - 0.2, px(560), py(150)], [dup - 0.3, px(760), py(470)], [ordem - 0.2, px(300), py(420)], [ordem + 0.6, px(300), py(160)], [pub - 0.4, 1760, 190], [pub + 0.8, 1780, 330]]} clicks={[dup, pub]} out={prev - 0.2} />
      </Plane>
    </GridPaper>
  );
};

const DOCS: [string, string][] = [["identidade", "Identidade de marca"], ["manual", "Manual da marca"], ["perfil", "Perfil da empresa"], ["missao", "Missão"], ["roadmap", "Roadmap"]];
const TASKS = ["Montar templates de e-mail para prospecção fria", "Procurar parceiros comerciais", "Roteiro de entrevista com clientes", "Respostas às objeções de compra"];
const NIGHT: [string, string, string][] = [["reviso", "23:40", "Site revisado: nenhum link quebrado"], ["respondo", "01:15", "E-mails respondidos: 6 conversas"], ["preparo", "03:30", "Posts de amanhã preparados"], ["resumo", "06:50", "Resumo da manhã pronto"]];

/** Página Rotinas (mesma no tema claro e no escuro, para a noite virar dia sem corte). */
const Rotinas = ({ u, dark, p3, manha }: { u: number; dark: boolean; p3: number; manha: number }) => {
  const m = track(u, [[p3, 23 * 60], [manha, 31 * 60]]);
  const clock = `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.floor(m % 60)).padStart(2, "0")}`;
  return (
    <>
      <PageHead dark={dark} title="Turno da noite" sub="Rotinas · enquanto você descansa" right={<span style={{ fontFamily: MONO, fontSize: 64, fontWeight: 700, color: dark ? C.onDark : C.ink }}>{clock}</span>} />
      <div style={{ position: "absolute", left: 48, top: 180, width: 1384 }}>
        {NIGHT.map(([w, h, l], i) => {
          const t = cue(5, 3, w);
          return u >= t ? (
            <div key={w} style={{ height: 96, display: "flex", alignItems: "center", gap: 26, borderBottom: `1.5px solid ${dark ? C.darkLine : C.line}`, opacity: fade(u, t, 0.3), fontSize: 28 }}>
              <span style={{ fontFamily: MONO, fontSize: 24, color: dark ? C.onDarkMuted : C.muted, width: 90 }}>{h}</span>
              <Check on size={34} dark={dark} />
              <span style={{ fontWeight: 600, color: dark ? C.onDark : C.ink }}>{l}</span>
              {i === 3 ? null : <span style={{ marginLeft: "auto" }}><Tag tone={dark ? "dark" : "muted"}>automático</Tag></span>}
            </div>
          ) : null;
        })}
        {u >= manha ? (
          <div style={{ marginTop: 34, padding: "26px 30px", borderRadius: 18, backgroundColor: dark ? C.card : C.emberTint, color: C.ink, fontSize: 32, fontWeight: 700, opacity: fade(u, manha, 0.4), display: "flex", alignItems: "center", gap: 18 }}>☀︎ Bom dia. 4 entregas prontas para você.</div>
        ) : null}
      </div>
    </>
  );
};

/** 5 · "Documentos, tarefas e rotinas". */
export const Cap5 = () => {
  const u = useT();
  const D = CHAPTERS[4].seconds;
  const [p0] = paraSpan(5, 0);
  const [p3] = paraSpan(5, 3);
  const mais = cue(5, 0, "mais");
  const organizo = cue(5, 0, "organizo");
  const painel = cue(5, 1, "painel");
  const escolho = cue(5, 2, "escolho");
  const entrego = cue(5, 2, "entrego");
  const manha = cue(5, 3, "manha");
  const night = prog(u, p3 - 0.6, 0.8) * (1 - prog(u, manha + 1.2, 0.9));
  const nav = u >= p3 - 0.3 ? "rotinas" : u >= escolho - 0.4 ? "tarefas" : u >= painel - 0.3 ? "agora" : u >= organizo + 0.2 ? "documentos" : "site";
  // Começa colado no site (é "só um site bonito") e recua para mostrar o painel inteiro ("muito mais").
  const keys: [number, number, number, number][] = [[0, 1.7, 870, 560], [mais - 0.1, 1.7, 870, 560], [mais + 1.1, 1, 960, 540], [D, 1, 960, 540]];
  const nd = navPoint("documentos");
  const nt = navPoint("tarefas");
  return (
    <GridPaper>
      <TitleCard u={u} text="Documentos, tarefas e rotinas." out={p0 - 0.6} />
      <Plane u={u} keys={keys}>
        <At u={u} t={p0 - 0.3} from="fade" style={{ left: 0, top: 0 }}>
          <AppWindow nav={nav}>
            {/* Site (o ponto de partida) */}
            <At u={u} t={0} out={organizo + 0.1} from="fade" style={{ inset: 0 }}>
              <div style={{ position: "absolute", left: 48, top: 36, fontSize: 44, fontWeight: 700, letterSpacing: "-0.04em" }}>Site</div>
              <div style={{ position: "absolute", left: 48, top: 170, width: 960, height: 640, borderRadius: 16, overflow: "hidden", border: `2px solid ${C.line}` }}><NuvioSite u={u} built={-10} title="Menos faltas, sem esforço." troca={-10} dup={-10} swap={0} /></div>
            </At>
            {/* Documentos */}
            <At u={u} t={organizo + 0.2} out={painel - 0.4} from="fade" style={{ inset: 0 }}>
              <PageHead title="Documentos" sub="Nuvio · lidos aqui mesmo, no Adremai" />
              <Box style={{ position: "absolute", left: 48, top: 170, width: 880, padding: "8px 28px" }}>
                {DOCS.map(([w, d], i) => {
                  const t = cue(5, 0, w);
                  return (
                    <div key={d} style={{ height: 104, display: "flex", alignItems: "center", gap: 20, borderBottom: i < 4 ? `1.5px solid ${C.line}` : "none", opacity: u >= t ? fade(u, t, 0.25) : 0.18, fontSize: 27, fontWeight: 650 }}>
                      <span style={{ width: 40, height: 52, borderRadius: 7, border: `3px solid ${C.lineStrong}`, flexShrink: 0 }} />{d}
                      <span style={{ marginLeft: "auto", fontSize: 18, fontWeight: 500, color: C.muted }}>{u >= t ? "pronto" : ""}</span>
                    </div>
                  );
                })}
              </Box>
              <At u={u} t={cue(5, 0, "progresso")} from="right" style={{ left: 960, top: 170 }}>
                <Box style={{ width: 472 }}>
                  <Label>Roadmap</Label>
                  {[["Site no ar", 1], ["Primeiros clientes", 0.55], ["Parcerias", 0.2]].map(([l, v], i) => (
                    <div key={l as string} style={{ marginTop: 20 }}>
                      <div style={{ display: "flex", fontSize: 22, fontWeight: 600, marginBottom: 8 }}>{l}<span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 19 }}>{Math.round(Number(v) * 100 * prog(u, cue(5, 0, "progresso") + i * 0.2, 1.2))}%</span></div>
                      <Bar u={u} at={cue(5, 0, "progresso") + i * 0.2} to={Number(v)} d={1.2} color={Number(v) === 1 ? C.olive : C.ember} />
                    </div>
                  ))}
                  <div style={{ marginTop: 20, fontSize: 18, color: C.muted }}>medido pelas entregas</div>
                </Box>
              </At>
            </At>
            {/* Agora: o painel */}
            <At u={u} t={painel - 0.2} out={escolho - 0.5} from="fade" style={{ inset: 0 }}>
              <PageHead title="Agora" sub="Nuvio · tudo num lugar só" />
              <div style={{ position: "absolute", left: 48, top: 170, right: 48, display: "flex", gap: 22 }}>
                {([["No ar", "ar", ["Site nuvio.com.br", "E-mail da empresa"], C.oliveTint], ["Entregue", "entregue", ["Templates de prospecção fria", "Lista de parceiros comerciais", "Pitch de um minuto"], C.emberTint], ["A seguir", "seguir", ["Roteiro de entrevista com clientes", "Respostas às objeções de compra"], C.paper]] as [string, string, string[], string][]).map(([h, w, items, tint]) => {
                  const t = cue(5, 1, w);
                  const on = u >= t;
                  return (
                    <div key={h} style={{ flex: 1, height: 560, borderRadius: 18, padding: 22, backgroundColor: on ? tint : C.paper, border: `2px solid ${on ? C.lineStrong : C.line}`, opacity: on ? 1 : 0.45 }}>
                      <div style={{ fontSize: 27, fontWeight: 700 }}>{h}</div>
                      {items.map((it, k) => <div key={it} style={{ marginTop: 14, padding: "16px 18px", borderRadius: 12, backgroundColor: "#fff", border: `2px solid ${C.line}`, fontSize: 22, opacity: on ? fade(u, t + k * 0.15, 0.25) : 0 }}>{it}</div>)}
                    </div>
                  );
                })}
              </div>
            </At>
            {/* Tarefas */}
            <At u={u} t={escolho - 0.3} out={p3 - 0.5} from="fade" style={{ inset: 0 }}>
              <PageHead title="Tarefas" sub="Escolhidas e feitas pelo Adremai" />
              <Box style={{ position: "absolute", left: 48, top: 170, width: 1384, padding: "6px 28px" }}>
                {TASKS.map((t, i) => {
                  const first = i === 0;
                  const status = first ? (u >= entrego ? <Tag>Entregue</Tag> : u >= cue(5, 2, "faco") ? <Tag tone="ember">Fazendo</Tag> : <Tag tone="muted">Próxima</Tag>) : <Tag tone="muted">Na fila</Tag>;
                  return (
                    <div key={t} style={{ borderBottom: i < 3 ? `1.5px solid ${C.line}` : "none", opacity: fade(u, escolho + i * 0.2, 0.25) }}>
                      <div style={{ height: 82, display: "flex", alignItems: "center", gap: 18, fontSize: 26, fontWeight: first ? 700 : 550 }}><Check on={first && u >= entrego} />{t}<span style={{ marginLeft: "auto" }}>{status}</span></div>
                      {first && u >= cue(5, 2, "trabalho") ? (
                        <div style={{ paddingBottom: 22, opacity: fade(u, cue(5, 2, "trabalho"), 0.3) }}>
                          <div style={{ display: "flex", gap: 14 }}>
                            {[["Escrever", "escrevo"], ["Analisar", "analiso"], ["Entregar", "entrego"]].map(([l, w]) => <div key={l} style={{ flex: 1, padding: "14px 18px", borderRadius: 12, display: "flex", alignItems: "center", gap: 12, fontSize: 22, fontWeight: 650, backgroundColor: u >= cue(5, 2, w) ? C.oliveTint : C.paper }}><Check on={u >= cue(5, 2, w)} size={26} />{l}</div>)}
                          </div>
                          {u >= entrego ? <div style={{ display: "flex", gap: 14, marginTop: 14 }}>{["Primeiro contato", "Retomada", "Pedido de reunião"].map((n, k) => <div key={n} style={{ flex: 1, padding: "14px 18px", borderRadius: 12, border: `2px solid ${C.line}`, fontSize: 21, fontWeight: 650, opacity: fade(u, entrego + 0.3 + k * 0.2, 0.25) }}><div style={{ fontSize: 14, fontWeight: 700, letterSpacing: "0.1em", color: C.muted }}>TEMPLATE {k + 1}</div>{n}</div>)}</div> : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </Box>
            </At>
            {/* Rotinas (claro, depois que amanhece) */}
            <At u={u} t={p3 - 0.3} from="fade" style={{ inset: 0 }}>
              <Rotinas u={u} dark={false} p3={p3} manha={manha} />
            </At>
          </AppWindow>
        </At>
        <NameCursor u={u} name="Adremai" tone="ember" path={[[organizo - 0.6, 700, 980], [organizo, nd.x, nd.y], [painel - 0.4, nd.x + 10, nd.y + 4], [escolho - 0.6, nt.x, nt.y], [escolho, nt.x, nt.y], [escolho + 0.8, 900, 380]]} clicks={[organizo, escolho - 0.4]} out={escolho + 1.0} />
      </Plane>
      {/* À noite: o mesmo painel no tema escuro */}
      {night > 0 ? (
        <div style={{ position: "absolute", inset: 0, opacity: night }}>
          <GridPaper dark>
            <AppWindow nav="rotinas" dark={1}>
              <Rotinas u={u} dark p3={p3} manha={manha} />
            </AppWindow>
          </GridPaper>
        </div>
      ) : null}
    </GridPaper>
  );
};
