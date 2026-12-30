import type { loadSeoOverview, Pauta, SeoAcao, SeoPagina, SeoSnapshot, SeoTotais } from "@/lib/ops/seo";
import { dateTime as when } from "@/lib/ui/format";
import { lerFrontMatter, markdown } from "../../../../landing/scripts/journal.mjs";
import { Block } from "../block";
import { Decisoes } from "./decisoes";

// Tela da central de aquisição orgânica (ADR 0042). Componente puro: recebe o que loadSeoOverview leu.
// Sem dado do Search Console, as seções dizem isso: nenhum número é estimado ou inventado.

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const pos = (x: number | null | undefined) => (x == null ? "—" : x.toFixed(1));
const num = (x: number) => x.toLocaleString("pt-BR");
const dia = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" }) : "sem data");
function delta(agora: number, antes: number | undefined, invertido = false) {
  if (antes == null || antes === 0) return "";
  const d = (agora - antes) / antes;
  if (Math.abs(d) < 0.005) return " (=)";
  const bom = invertido ? d < 0 : d > 0;
  return ` (${d > 0 ? "+" : ""}${(d * 100).toFixed(0)}%${bom ? "" : " ↓"})`;
}

const TH = "py-1 pr-3 text-left font-medium text-muted";
const TD = "py-1 pr-3 align-top";
type ConsultasPorPagina = Record<string, { consulta: string }[]>;

function Totais({ linhas }: { linhas: [string, SeoTotais | null | undefined, SeoTotais | null | undefined][] }) {
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-xs">
      <thead><tr><th className={TH}>Recorte</th><th className={TH}>Cliques</th><th className={TH}>Impressões</th><th className={TH}>CTR</th><th className={TH}>Posição</th></tr></thead>
      <tbody className="divide-y divide-line">
        {linhas.filter(([, t]) => t).map(([n, t, a]) => (
          <tr key={n}><td className={TD}>{n}</td><td className={TD}>{num(t!.cliques)}{delta(t!.cliques, a?.cliques)}</td>
            <td className={TD}>{num(t!.impressoes)}{delta(t!.impressoes, a?.impressoes)}</td><td className={TD}>{pct(t!.ctr)}</td>
            <td className={TD}>{pos(t!.posicao)}</td></tr>
        ))}
      </tbody>
    </table></div>
  );
}

function Paginas({ paginas, antes, consultas }: { paginas: SeoPagina[]; antes: Map<string, SeoPagina>; consultas?: ConsultasPorPagina }) {
  if (!paginas.length) return <p className="text-xs text-muted">Nenhuma página com impressões na janela.</p>;
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-xs">
      <thead><tr><th className={TH}>Página</th><th className={TH}>Cliques</th><th className={TH}>Impressões</th><th className={TH}>CTR</th><th className={TH}>Posição</th><th className={TH}>Consulta principal</th></tr></thead>
      <tbody className="divide-y divide-line">{paginas.map((p) => {
        const a = antes.get(p.pagina);
        return (<tr key={p.pagina}><td className={TD}>{p.pagina}</td><td className={TD}>{p.cliques}{delta(p.cliques, a?.cliques)}</td>
          <td className={TD}>{p.impressoes}{delta(p.impressoes, a?.impressoes)}</td><td className={TD}>{pct(p.impressoes ? p.cliques / p.impressoes : 0)}</td>
          <td className={TD}>{pos(p.posicao)}</td><td className={TD}>{consultas?.[p.pagina]?.[0]?.consulta ?? "—"}</td></tr>);
      })}</tbody>
    </table></div>
  );
}

const STATUS_PAUTA: Record<string, string> = {
  sugerida: "sugerida", pauta_aprovada: "pauta aprovada, em produção", em_producao: "em produção", em_revisao: "aguardando sua revisão",
  alteracoes_pedidas: "alterações pedidas", aprovada: "aprovada, aguardando publicação", publicada: "publicada", recusada: "recusada",
};
const STATUS_ACAO: Record<string, string> = { aberta: "aberta", aceita: "aceita", recusada: "recusada", feita: "feita, em medição", avaliada: "avaliada", descartada: "descartada" };
const CONCLUSAO: Record<string, string> = {
  melhorou: "melhorou", piorou: "piorou", sem_mudanca_clara: "sem mudança clara", amostra_insuficiente: "amostra insuficiente para concluir",
  sem_linha_base: "sem linha de base (Search Console ausente quando foi feita)", sem_dados_agora: "página sem dados na janela atual",
};

function Rascunho({ fonte }: { fonte: string }) {
  let html = "";
  try { html = markdown(lerFrontMatter(fonte).corpo).html; } catch { html = "<p>Rascunho com cabeçalho inválido: corrigir no repositório.</p>"; }
  // O renderizador do Journal escapa todo HTML do texto e só aceita links http(s) e internos.
  return <div className="mt-2 max-h-[32rem] overflow-auto border border-line bg-paper-raised p-4 text-sm leading-relaxed [&_h2]:mt-4 [&_h2]:font-semibold [&_h3]:mt-3 [&_li]:ml-5 [&_li]:list-disc [&_p]:mt-2 [&_table]:mt-2 [&_td]:border [&_td]:border-line [&_td]:p-1 [&_th]:border [&_th]:border-line [&_th]:p-1"
    dangerouslySetInnerHTML={{ __html: html }} />;
}

function PautaItem({ p, comRascunho = false }: { p: Pauta; comRascunho?: boolean }) {
  return (
    <li className="py-3 text-sm">
      <p className="text-xs text-muted">{dia(p.previsto_para)} · {p.categoria || "sem categoria"} · {STATUS_PAUTA[p.status] ?? p.status}{p.origem === "monitor" ? " · sugerida pelo monitor" : ""}</p>
      <p className="font-medium">{p.titulo}</p>
      {p.palavra_chave && <p className="text-xs text-muted">Palavra-chave: {p.palavra_chave}</p>}
      {p.publico && <p className="mt-1 text-xs"><strong>Para quem:</strong> {p.publico}</p>}
      {p.justificativa && <p className="mt-1 text-xs"><strong>Por quê:</strong> {p.justificativa}</p>}
      {p.beneficio && <p className="mt-1 text-xs"><strong>Para o Adremai:</strong> {p.beneficio}</p>}
      {p.comentario && <p className="mt-1 text-xs text-ochre"><strong>Último comentário:</strong> {p.comentario}</p>}
      {comRascunho && p.rascunho && <details className="mt-2"><summary className="cursor-pointer text-xs underline">Ler o texto</summary><Rascunho fonte={p.rascunho} /></details>}
      {p.status === "sugerida" && <Decisoes tipo="pauta" id={p.id} opcoes={[{ decisao: "aprovar_pauta", rotulo: "Aprovar pauta", variante: "primary" }, { decisao: "recusar", rotulo: "Recusar", variante: "ghost" }]} />}
      {p.status === "em_revisao" && <Decisoes tipo="pauta" id={p.id} hash={p.rascunho_hash} opcoes={[
        { decisao: "aprovar_texto", rotulo: "Aprovar para publicar", variante: "primary" },
        { decisao: "pedir_alteracoes", rotulo: "Pedir alterações", pedeTexto: true },
        { decisao: "recusar", rotulo: "Recusar", variante: "ghost" }]} />}
    </li>
  );
}

function AcaoItem({ a }: { a: SeoAcao }) {
  const r = a.resultado as { conclusao?: string } | null;
  return (
    <li className="py-2 text-xs">
      <p className="text-muted">{when(a.criada_em)} · {STATUS_ACAO[a.status] ?? a.status}{a.avaliar_em && a.status === "feita" ? ` · medir em ${dia(a.avaliar_em)}` : ""}</p>
      <p className="text-sm">{a.descricao}</p>
      {a.alvo && <p className="text-muted">{a.alvo}</p>}
      {r?.conclusao && <p className="mt-1"><strong>Resultado:</strong> {CONCLUSAO[r.conclusao] ?? r.conclusao}</p>}
      {a.nota && <p className="mt-1 text-ink-soft">Nota: {a.nota}</p>}
      {a.status === "aberta" && <Decisoes tipo="acao" id={a.id} opcoes={[{ decisao: "aceitar", rotulo: "Aceitar", variante: "primary" }, { decisao: "feita", rotulo: "Já foi feita" }, { decisao: "recusar", rotulo: "Recusar", variante: "ghost" }]} />}
      {a.status === "aceita" && <Decisoes tipo="acao" id={a.id} opcoes={[{ decisao: "feita", rotulo: "Marcar como feita", variante: "primary" }, { decisao: "descartar", rotulo: "Descartar", variante: "ghost" }]} />}
    </li>
  );
}

function Evolucao({ historico }: { historico: SeoSnapshot[] }) {
  const comDados = historico.filter((h) => h.dados.gsc?.total);
  if (comDados.length < 2) return <p className="text-xs text-muted">A evolução aparece a partir do segundo retrato com dados do Search Console.</p>;
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-xs">
      <thead><tr><th className={TH}>Janela</th><th className={TH}>Período</th><th className={TH}>Cliques</th><th className={TH}>Impressões</th><th className={TH}>CTR</th><th className={TH}>Posição</th><th className={TH}>Sem a marca</th></tr></thead>
      <tbody className="divide-y divide-line">{comDados.map((h) => {
        const g = h.dados.gsc!; const t = g.total!;
        return (<tr key={h.id}><td className={TD}>{g.janela?.join(" a ")}</td><td className={TD}>{h.periodo}</td><td className={TD}>{num(t.cliques)}</td>
          <td className={TD}>{num(t.impressoes)}</td><td className={TD}>{pct(t.ctr)}</td><td className={TD}>{pos(t.posicao)}</td>
          <td className={TD}>{g.semMarca ? `${num(g.semMarca.impressoes)} impr.` : "—"}</td></tr>);
      })}</tbody>
    </table></div>
  );
}

export function Painel({ ultimo, historico, acoes, pautas, semTabela }: Awaited<ReturnType<typeof loadSeoOverview>>) {
  const d = ultimo?.dados;
  const gsc = d?.gsc;
  const semGsc = !gsc || gsc.indisponivel || gsc.erro;
  const consultas = (gsc as { consultasPorPagina?: ConsultasPorPagina } | undefined)?.consultasPorPagina;
  const antes = new Map((gsc?.paginasAnterior ?? []).map((p) => [p.pagina, p]));
  const paginas = gsc?.topPaginas ?? [];
  const ehArtigo = (p: SeoPagina) => p.pagina.startsWith("/journal/") && p.pagina !== "/journal/";
  const conv = d?.conversoes;
  const somar = (evento: string) => (conv ?? []).filter((c) => c.evento === evento).reduce((a, c) => a + c.total, 0);
  const agrupar = (campo: "canal" | "caminho") => {
    const m = new Map<string, { visitas: number; pedidos: number }>();
    for (const c of conv ?? []) {
      const k = c[campo];
      if (!k) continue;
      const x = m.get(k) ?? { visitas: 0, pedidos: 0 };
      if (c.evento === "visita") x.visitas += c.total;
      if (c.evento === "lista_pedido") x.pedidos += c.total;
      m.set(k, x);
    }
    return [...m].sort((a, b) => b[1].pedidos - a[1].pedidos || b[1].visitas - a[1].visitas);
  };
  const abertas = acoes.filter((a) => a.status === "aberta" || a.status === "aceita");
  const historicoAcoes = acoes.filter((a) => !["aberta", "aceita"].includes(a.status)).slice(0, 40);
  const grupo = (s: string[]) => pautas.filter((p) => s.includes(p.status));
  const revisar = grupo(["em_revisao"]);
  const sugeridas = grupo(["sugerida"]);
  const producao = grupo(["pauta_aprovada", "em_producao", "alteracoes_pedidas", "aprovada"]);
  const publicadas = grupo(["publicada"]);
  // Calendário: o que ainda não saiu (publicadas e recusadas ficam nas suas listas).
  const calendario = pautas.filter((p) => p.previsto_para && p.status !== "recusada" && p.status !== "publicada").slice(0, 12);

  return (
    <main className="ops-shell mx-auto max-w-5xl px-5 py-8">
      <p className="text-xs font-medium tracking-wide text-muted uppercase"><a className="underline" href="/operacao">Área interna</a> · SEO</p>
      <h1 className="font-display text-2xl font-semibold">Aquisição orgânica</h1>
      <p className="mt-1 text-sm text-ink-soft">
        {semTabela ? "As tabelas da operação de SEO ainda não existem neste banco: falta aplicar a migração 050 (exige autorização)."
          : ultimo ? <>Último retrato: {when(ultimo.gerado_em)} ({ultimo.periodo}){gsc?.janela ? `, janela ${gsc.janela.join(" a ")} contra ${gsc.anterior?.join(" a ") ?? "—"}` : ""}.</>
            : "Nenhum retrato ainda: o monitor grava aqui quando roda no Trigger (SEO_MONITOR=1)."}
        {" "}Os dados do Search Console chegam com cerca de 3 dias de atraso. Página com menos de 100 impressões não gera recomendação.
      </p>

      {revisar.length > 0 && (
        <Block title={`Aguardando sua revisão (${revisar.length})`} note="Aprovar vale para o texto exato que você leu. Se o arquivo mudar depois, ele volta para cá.">
          <ul className="divide-y divide-line">{revisar.map((p) => <PautaItem key={p.id} p={p} comRascunho />)}</ul>
        </Block>
      )}

      <Block title="O que fazer agora" note="Recomendações do monitor, em ordem de prioridade. Aceitar não muda nada no site: a mudança é feita e revisada à parte e, marcada como feita, é medida 28 dias depois.">
        {abertas.length ? <ul className="divide-y divide-line">{abertas.map((a) => <AcaoItem key={a.id} a={a} />)}</ul>
          : d?.recomendacoes?.length
            ? <ol className="list-decimal space-y-1 pl-5 text-xs">{d.recomendacoes.map((r, i) => <li key={i}><strong>{r.acao}</strong>{r.onde ? ` (${r.onde})` : ""}: {r.porque}.</li>)}</ol>
            : <p className="text-xs text-muted">Nada pendente.</p>}
      </Block>

      <Block title="Visão geral" note="Search Console, comparado com o período anterior de mesmo tamanho.">
        {semGsc ? <p className="text-xs text-muted">Sem dados do Search Console: {gsc?.indisponivel || gsc?.erro || "não consultado"}. Ver docs/seo/credenciais.md.</p>
          : <Totais linhas={[["Total", gsc!.total, gsc!.totalAnterior], ["Com a marca", gsc!.marca, undefined], ["Sem a marca", gsc!.semMarca, undefined], ["Recursos de IA do Google", gsc!.ia, undefined]]} />}
      </Block>

      <Block title="Evolução"><Evolucao historico={historico} /></Block>

      {!semGsc && <>
        <Block title="Oportunidades de crescimento" note="Consultas sem a marca entre as posições 5 e 20, e consultas que apareceram agora.">
          <ul className="space-y-1 text-xs">
            {(gsc!.oportunidades ?? []).map((o) => <li key={o.consulta}>“{o.consulta}” · {o.impressoes} impressões · posição {pos(o.posicao)}</li>)}
            {(gsc!.novas ?? []).slice(0, 10).map((o) => <li key={`n-${o.consulta}`} className="text-ink-soft">nova: “{o.consulta}” · {o.impressoes} impressões</li>)}
            {!(gsc!.oportunidades?.length || gsc!.novas?.length) && <li className="text-muted">Nenhuma ainda.</li>}
          </ul>
        </Block>
        <Block title="Consultas">
          <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-xs"><thead><tr><th className={TH}>Consulta</th><th className={TH}>Cliques</th><th className={TH}>Impressões</th><th className={TH}>Posição</th></tr></thead>
            <tbody className="divide-y divide-line">{(gsc!.topConsultas ?? []).map((q) => <tr key={q.consulta}><td className={TD}>{q.consulta}</td><td className={TD}>{q.cliques}</td><td className={TD}>{q.impressoes}</td><td className={TD}>{pos(q.posicao)}</td></tr>)}</tbody></table></div>
        </Block>
        <Block title="Páginas"><Paginas paginas={paginas.filter((p) => !ehArtigo(p))} antes={antes} consultas={consultas} /></Block>
        <Block title="Artigos do Journal"><Paginas paginas={paginas.filter(ehArtigo)} antes={antes} consultas={consultas} /></Block>
      </>}

      <Block title="Conversões" note="Totais próprios do site, sem cookie e sem dado pessoal. Desligados até a Política de Privacidade 1.5 (R35).">
        {conv == null ? <p className="text-xs text-muted">Métricas próprias desligadas: nenhuma conversão é medida ainda.</p> : <>
          <p className="text-xs">Visitas {num(somar("visita"))} · pedidos de inscrição {num(somar("lista_pedido"))} · confirmações {num(somar("lista_confirmada"))}</p>
          <div className="overflow-x-auto"><table className="mt-2 w-full min-w-[34rem] text-xs"><thead><tr><th className={TH}>Canal</th><th className={TH}>Visitas</th><th className={TH}>Pedidos</th><th className={TH}>Taxa</th></tr></thead>
            <tbody className="divide-y divide-line">{agrupar("canal").map(([c, x]) => <tr key={c}><td className={TD}>{c}</td><td className={TD}>{x.visitas}</td><td className={TD}>{x.pedidos}</td><td className={TD}>{x.visitas ? pct(x.pedidos / x.visitas) : "—"}</td></tr>)}</tbody></table></div>
          <div className="overflow-x-auto"><table className="mt-3 w-full min-w-[34rem] text-xs"><thead><tr><th className={TH}>Página</th><th className={TH}>Visitas</th><th className={TH}>Pedidos</th></tr></thead>
            <tbody className="divide-y divide-line">{agrupar("caminho").slice(0, 15).map(([c, x]) => <tr key={c}><td className={TD}>{c}</td><td className={TD}>{x.visitas}</td><td className={TD}>{x.pedidos}</td></tr>)}</tbody></table></div>
        </>}
      </Block>

      <Block title="Problemas técnicos" note={ultimo ? `${d?.auditoria?.urls ?? 0} URLs no sitemap, conferidas uma a uma.` : undefined}>
        {!ultimo ? <p className="text-xs text-muted">Sem retrato ainda.</p>
          : d?.auditoria?.problemas.length
            ? <ul className="space-y-1 text-xs">{d.auditoria.problemas.map((p, i) => <li key={i} className={p.nivel === "critico" ? "text-danger" : ""}>{p.nivel} · {p.onde} · {p.oque}</li>)}</ul>
            : <p className="text-xs text-muted">Nenhum: sitemap, canônicos, robots, títulos, dados estruturados, links internos e redirecionamentos conferidos.</p>}
        {ultimo && <p className="mt-2 text-xs text-muted">PageSpeed (celular): {(d?.psi ?? []).map((p) => (p.erro ? `${p.url ?? ""} ${p.erro}` : `${p.url} nota ${p.nota}`)).join(" · ") || "não consultado"}</p>}
      </Block>

      <Block title="Calendário editorial" note="Ritmo inicial: dois textos por semana, ajustável pelos resultados. Nada é publicado sem a sua aprovação do texto.">
        {calendario.length ? <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-xs"><thead><tr><th className={TH}>Data</th><th className={TH}>Texto</th><th className={TH}>Situação</th></tr></thead>
          <tbody className="divide-y divide-line">{calendario.map((p) => <tr key={p.id}><td className={TD}>{dia(p.previsto_para)}</td><td className={TD}>{p.titulo}</td><td className={TD}>{STATUS_PAUTA[p.status] ?? p.status}</td></tr>)}</tbody></table></div>
          : <p className="text-xs text-muted">Sem pautas agendadas.</p>}
      </Block>

      <Block title={`Sugestões de pauta (${sugeridas.length})`} note="Cada uma diz para quem é, por que escrever e o que o Adremai ganha. Aprovar a pauta libera a produção; o texto volta para a sua revisão.">
        {sugeridas.length ? <ul className="divide-y divide-line">{sugeridas.map((p) => <PautaItem key={p.id} p={p} />)}</ul> : <p className="text-xs text-muted">Nenhuma sugestão aberta.</p>}
      </Block>

      <Block title={`Em produção (${producao.length})`}>
        {producao.length ? <ul className="divide-y divide-line">{producao.map((p) => <PautaItem key={p.id} p={p} />)}</ul> : <p className="text-xs text-muted">Nada em produção.</p>}
      </Block>

      <Block title={`Publicados (${publicadas.length})`}>
        {publicadas.length ? <ul className="space-y-1 text-xs">{publicadas.map((p) => <li key={p.id}><a className="underline" href={`https://adremai.com/journal/${p.slug}`} target="_blank" rel="noopener noreferrer">{p.titulo}</a> · {dia(p.previsto_para)}</li>)}</ul>
          : <p className="text-xs text-muted">A lista aparece depois da primeira sincronização (npm run journal:sincronizar).</p>}
      </Block>

      <Block title="Histórico de ações e resultados" note="Decisões, mudanças feitas e o efeito medido. Amostra pequena não vira conclusão.">
        {historicoAcoes.length ? <ul className="divide-y divide-line">{historicoAcoes.map((a) => <AcaoItem key={a.id} a={a} />)}</ul> : <p className="text-xs text-muted">Nenhuma ação registrada ainda.</p>}
      </Block>
    </main>
  );
}
