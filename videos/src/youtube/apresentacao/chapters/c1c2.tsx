// Capítulos 1 (abertura escura) e 2 (começar sozinho: a lista que depende de uma pessoa só).
import { OfficialLogotype } from "../../../editorial/marks";
import { ToolIcon } from "../../dores/icons";
import { DotWipe, DrawPath, lerp, prog, Typing, useT } from "../../kit";
import { C, MONO, SANS, SERIF } from "../../theme";
import { CHAPTERS, cue, paraSpan } from "../timeline";
import { AdremaiAvatar, At, ease, fade, GridPaper, NameCursor, TitleCard } from "./ui";

/** 1 · "Oi, eu sou o Adremai" (escuro). */
export const Cap1 = () => {
  const u = useT();
  const D = CHAPTERS[0].seconds;
  const [p1] = paraSpan(1, 1);
  const [p2] = paraSpan(1, 2);
  const up = prog(u, p1 + 0.2, 0.9, ease);
  const first = cue(1, 1, "primeiro");
  const andando = cue(1, 1, "andando");
  const line = prog(u, first, andando - first, ease);
  const lineOut = prog(u, p2 - 0.3, 0.4);
  const win = cue(1, 2, "empresa");
  return (
    <GridPaper dark>
      {/* Logo e assinatura */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 330, display: "flex", flexDirection: "column", alignItems: "center", gap: 34, transform: `translateY(${-170 * up}px) scale(${1 - 0.22 * up})` }}>
        <At u={u} t={cue(1, 0, "adremai")} from="zoom" style={{ position: "relative" }}>
          <div style={{ padding: "18px 30px" }}><OfficialLogotype width={560} /></div>
        </At>
        <div style={{ height: 80, fontFamily: SERIF, fontSize: 66, color: C.onDark, letterSpacing: "-0.01em" }}>
          <Typing text="Seu cofundador de IA." u={u} at={cue(1, 0, "cofundador")} cps={20} caret={u < p1} />
        </div>
      </div>
      {/* "do primeiro dia de uma empresa até ela estar andando" */}
      <div style={{ opacity: (1 - lineOut) * fade(u, first - 0.2) }}>
        <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
          <line x1={520} y1={660} x2={1400} y2={660} stroke={C.darkLine} strokeWidth={4} strokeLinecap="round" />
          <DrawPath d="M520 660 L1400 660" progress={line} color={C.copper} width={4} />
          <circle cx={lerp(520, 1400, line)} cy={660} r={11} fill={C.ember} />
        </svg>
        <div style={{ position: "absolute", left: 470, top: 700, width: 100, textAlign: "center", fontFamily: MONO, fontSize: 22, color: C.onDarkMuted }}>Dia 1</div>
        <div style={{ position: "absolute", left: 1250, top: 700, width: 300, textAlign: "center", fontFamily: MONO, fontSize: 22, color: C.onDark, opacity: fade(u, andando) }}>empresa andando</div>
      </div>
      {/* "a história de uma empresa que a gente vai criar juntos, do zero" */}
      <At u={u} t={win} from="up" style={{ left: 610, top: 560 }}>
        <div style={{ width: 700, height: 330, borderRadius: 20, border: `2px solid ${C.darkLine}`, backgroundColor: "#191a16", overflow: "hidden", position: "relative" }}>
          <div style={{ height: 40, borderBottom: `2px solid ${C.darkLine}`, display: "flex", alignItems: "center", gap: 8, padding: "0 16px" }}>{[0, 1, 2].map((i) => <span key={i} style={{ width: 10, height: 10, borderRadius: 9, backgroundColor: i === 0 ? C.ember : C.darkLine }} />)}</div>
          <div style={{ position: "absolute", left: 0, top: 40, bottom: 0, width: 170, borderRight: `2px solid ${C.darkLine}` }} />
          <div style={{ position: "absolute", left: 210, top: 110, fontFamily: SERIF, fontSize: 44, color: C.onDark }}><Typing text="Nova empresa" u={u} at={cue(1, 2, "zero")} cps={16} /></div>
        </div>
      </At>
      <NameCursor u={u} name="Você" path={[[cue(1, 2, "gente") - 0.2, 1500, 1000], [cue(1, 2, "juntos"), 1080, 800], [D, 1110, 810]]} />
      <NameCursor u={u} name="Adremai" tone="ember" path={[[cue(1, 2, "juntos") - 0.3, 420, 1000], [cue(1, 2, "zero"), 820, 690], [D, 800, 700]]} />
      <DotWipe u={u} at={D - 0.95} x={960} y={725} to={C.paper} />
    </GridPaper>
  );
};

/** Tarefas ditas no capítulo 2: [palavra-gatilho, tarefa, ferramenta, ícone]. */
const TASKS: [string, string, string, number][] = [
  ["mercado", "Pesquisar o mercado", "Relatórios pagos", 6],
  ["nome", "Escolher um nome", "Gerador de nomes", 0],
  ["marca", "Desenhar a marca", "Editor de design", 7],
  ["site", "Montar o site", "Construtor de sites", 4],
  ["posts", "Escrever posts", "Agendador de posts", 3],
  ["e-mails", "Responder e-mails", "Caixa de e-mail", 2],
  ["clientes", "Procurar clientes", "CRM", 1],
  ["anuncios", "Acompanhar anúncios", "Gerenciador de anúncios", 8],
  ["produto", "Pensar o produto", "Quadro de produto", 9],
  ["usar", "Falar com clientes", "Agenda de chamadas", 10],
];
const COL = { task: 36, tool: 520, cost: 930, who: 1170 };
const ROW = 64;

/** 2 · "Começar uma empresa sozinho". */
export const Cap2 = () => {
  const u = useT();
  const D = CHAPTERS[1].seconds;
  const [p1] = paraSpan(2, 1);
  const tool = cue(2, 2, "ferramenta");
  const sub = cue(2, 2, "assinatura");
  const att = cue(2, 2, "atencao");
  const tudo = cue(2, 3, "tudo");
  const pessoa = cue(2, 3, "pessoa");
  const entro = cue(2, 4, "eu");
  const lines: [string, string, boolean][] = [["ideia", "A ideia é boa.", false], ["vontade", "A vontade é enorme.", false], ["dia", "Mas o dia não tem horas suficientes.", true]];
  return (
    <GridPaper>
      <TitleCard u={u} text="Começar uma empresa sozinho." out={cue(2, 0, "ideia") - 0.7} />
      {/* "A ideia é boa, a vontade é enorme… mas o dia não tem horas suficientes" */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 330, display: "flex", flexDirection: "column", alignItems: "center", gap: 18, opacity: 1 - prog(u, p1 - 0.5, 0.4) }}>
        {lines.map(([w, t, em]) => (
          <div key={w} style={{ height: 92, fontFamily: SERIF, fontSize: em ? 76 : 68, fontStyle: em ? "italic" : "normal", color: em ? C.ember : C.ink }}>
            <Typing text={t} u={u} at={cue(2, 0, w)} cps={32} caret={u < cue(2, 0, w) + t.length / 32 + 0.4} />
          </div>
        ))}
      </div>
      {/* A lista de quem começa sozinho */}
      <At u={u} t={p1 - 0.2} from="up" style={{ left: 170, top: 70 }}>
        <div style={{ width: 1580, height: 880, borderRadius: 22, backgroundColor: "#fff", border: `2px solid ${C.line}`, boxShadow: "0 40px 100px rgba(25,27,24,0.12)", overflow: "hidden", position: "relative", fontFamily: SANS }}>
          <div style={{ height: 56, display: "flex", alignItems: "center", gap: 10, padding: "0 22px", backgroundColor: C.paper, borderBottom: `2px solid ${C.line}` }}>
            {[0, 1, 2].map((i) => <span key={i} style={{ width: 14, height: 14, borderRadius: 9, backgroundColor: C.line }} />)}
            <span style={{ marginLeft: 16, fontSize: 20, fontWeight: 650, color: C.inkSoft }}>Minha lista · começar a empresa</span>
          </div>
          <div style={{ position: "absolute", left: 0, right: 0, top: 56, height: 56, display: "flex", alignItems: "center", fontSize: 17, fontWeight: 700, letterSpacing: "0.1em", color: C.muted, borderBottom: `2px solid ${C.line}` }}>
            {[["TAREFA", COL.task], ["FERRAMENTA", COL.tool], ["CUSTO", COL.cost], ["QUEM FAZ", COL.who]].map(([l, x]) => <span key={l as string} style={{ position: "absolute", left: x as number }}>{l}</span>)}
          </div>
          {TASKS.map(([w, label, toolName, icon], i) => {
            const t = cue(2, 1, w);
            if (u < t - 0.05) return null;
            const ti = tool + i * 0.08;
            const si = sub + i * 0.08;
            const wi = tudo + i * 0.1;
            const ai = entro + 0.1 + i * 0.07;
            const hot = u >= pessoa && u < ai;
            return (
              <div key={w} style={{ position: "absolute", left: 0, right: 0, top: 112 + i * ROW, height: ROW, borderBottom: `1.5px solid ${C.line}`, fontSize: 25, display: "flex", alignItems: "center", opacity: fade(u, t, 0.25) }}>
                <span style={{ position: "absolute", left: COL.task, display: "flex", alignItems: "center", gap: 14 }}>
                  <span style={{ width: 22, height: 22, borderRadius: 6, border: `2.5px solid ${C.lineStrong}` }} />
                  <Typing text={label} u={u} at={t} cps={48} caret={false} />
                </span>
                {u >= ti ? <span style={{ position: "absolute", left: COL.tool, display: "flex", alignItems: "center", gap: 12, opacity: fade(u, ti, 0.25), fontSize: 21, color: C.inkSoft }}><ToolIcon i={icon} size={34} style={{ borderRadius: 9, boxShadow: "none" }} />{toolName}</span> : null}
                {u >= si ? <span style={{ position: "absolute", left: COL.cost, fontSize: 21, fontWeight: 650, color: C.emberStrong, opacity: fade(u, si, 0.25) }}>1 assinatura</span> : null}
                {u >= wi ? (
                  <span style={{ position: "absolute", left: COL.who - 12, top: 9, height: ROW - 18, width: 330, borderRadius: 10, display: "flex", alignItems: "center", gap: 12, padding: "0 12px", backgroundColor: hot ? C.emberTint : "transparent", fontSize: 22, fontWeight: 650 }}>
                    {u >= ai ? (
                      <span style={{ display: "flex", alignItems: "center", gap: 12, opacity: fade(u, ai, 0.2) }}><AdremaiAvatar size={34} />Adremai</span>
                    ) : (
                      <span style={{ display: "flex", alignItems: "center", gap: 12, opacity: fade(u, wi, 0.2) }}><span style={{ width: 34, height: 34, borderRadius: 99, backgroundColor: C.sunken, border: `2px solid ${C.lineStrong}`, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 700 }}>V</span>Você</span>
                    )}
                  </span>
                ) : null}
              </div>
            );
          })}
          {/* "um pedaço diferente da sua atenção" */}
          {u >= att ? (
            <div style={{ position: "absolute", left: 0, right: 0, top: 112 + 10 * ROW, height: 880 - (112 + 10 * ROW), display: "flex", alignItems: "center", gap: 26, padding: `0 ${COL.task}px`, backgroundColor: C.paper, opacity: fade(u, att, 0.3), fontSize: 22, fontWeight: 650 }}>
              <span>Sua atenção</span>
              <div style={{ display: "flex", gap: 6, width: 620 }}>
                {Array.from({ length: 10 }, (_, i) => <div key={i} style={{ flex: 1, height: 18, borderRadius: 5, backgroundColor: u >= entro + 0.6 ? C.olive : i % 2 ? C.ember : C.copper, opacity: fade(u, att + i * 0.07, 0.15) }} />)}
              </div>
              <span style={{ color: u >= entro + 0.6 ? C.olive : C.emberStrong }}>{u >= entro + 0.6 ? "de volta para o produto" : "dividida em 10"}</span>
            </div>
          ) : null}
        </div>
      </At>
      <NameCursor u={u} name="Adremai" tone="ember" path={[[entro - 0.5, 1900, 300], [entro + 0.2, 1500, 220], [entro + 1.0, 1520, 640], [D, 1530, 690]]} />
    </GridPaper>
  );
};
