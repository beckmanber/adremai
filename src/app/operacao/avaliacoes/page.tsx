import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageLoading } from "@/components/loading";
import { getActor } from "@/lib/auth/session";
import { loadCreationEvaluations } from "@/lib/app/evaluations";
import { isOperator } from "@/lib/ops/operator";
import { getPool } from "@/lib/server/db";
import { usd } from "@/lib/ui/format";

// Revisão visual das avaliações dos agentes de criação (B2): cada execução com resultado,
// critérios do código, pesquisa, fontes, custo e link para os documentos da empresa.

export const metadata = { title: "Avaliações dos agentes · Área interna · Adremai", robots: { index: false, follow: false } };

export default function AvaliacoesPage() {
  return <Suspense fallback={<PageLoading label="Abrindo as avaliações…" />}><Avaliacoes /></Suspense>;
}

const ROLE: Record<string, string> = {
  estrategista: "Estrategista", pesquisador_mercado: "Pesquisador de mercado", criador_nomes: "Criador de nomes", designer_marca: "Designer de marca", redator: "Redator",
};
const mins = (a: Date, b: Date | null) => (b ? `${Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000))} min` : "em andamento");

type Gate = { id: string; hard: boolean; passed: boolean; detail?: string };
type Source = { id: string; url: string; domain: string; title: string | null; pageAge: string | null };

async function Avaliacoes() {
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  // Área interna (D37): só operadores; para qualquer outra conta a página não existe.
  if (!(await isOperator(getPool(), actor.userId))) notFound();
  const { runs, artifacts, builds } = await loadCreationEvaluations(getPool(), actor);
  const total = runs.reduce((n, r) => n + Number(r.cost_micros), 0);
  const ok = runs.filter((r) => r.status === "concluida").length;
  const byCompany = new Map<string, typeof runs>();
  for (const r of [...runs].reverse()) byCompany.set(r.company_id, [...(byCompany.get(r.company_id) ?? []), r]);
  return (
    <main className="ops-shell mx-auto max-w-5xl px-5 py-8">
      <p className="text-xs font-medium tracking-wide text-muted uppercase"><a className="underline" href="/operacao">Área interna</a> · avaliações</p>
      <h1 className="font-display text-2xl font-semibold">Avaliações dos agentes de criação</h1>
      <p className="mt-1 text-sm text-ink-soft">{runs.length} execução(ões) · {ok} aprovada(s) nos critérios do código · custo total {usd(total)}. Empresas fictícias, com pesquisa real na web.</p>
      {[...byCompany.entries()].map(([companyId, list]) => {
        const docs = artifacts.filter((a) => a.company_id === companyId && a.status === "valido");
        const build = builds.find((b) => b.company_id === companyId);
        return (
          <section key={companyId} className="border-b border-line py-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">{list[0].company}</h2>
              <span className="flex gap-4 text-sm">
                {docs.map((d) => <a key={d.id} className="font-medium text-ember-strong underline" href={`/empresas/${companyId}?doc=${d.id}`}>{d.title}</a>)}
                <a className="text-ink-soft underline" href={`/empresas/${companyId}`}>Painel</a>
              </span>
            </div>
            {docs.length > 0 && <p className="mt-1 text-sm text-ink-soft">Documentos: {docs.map((d) => d.title).join(" · ")}</p>}
            {build && <p className="mt-1 text-sm text-ink-soft">Site: {build.status.replaceAll("_", " ")} ({build.execution}){build.previews ? " · prévia ativa" : ""}</p>}
            <div className="mt-3 space-y-4">
              {list.map((r) => {
                const gates = ((r.quality as { gates?: Gate[] } | null)?.gates ?? []);
                const failed = gates.filter((g) => g.hard && !g.passed);
                const soft = gates.filter((g) => !g.hard && !g.passed);
                const res = (r.result ?? {}) as { saida?: { resumo?: string }; fontes?: Source[]; pesquisa?: { searches?: number; fetches?: number; queries?: string[]; toolErrors?: string[] } };
                const p = res.pesquisa ?? {};
                return (
                  <article key={r.id} className="rounded-lg border border-line bg-paper-raised p-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className="font-semibold">{ROLE[r.agent_id] ?? r.agent_id}</span>
                      <span className={r.status === "concluida" ? "text-sage" : "text-danger"}>{r.status === "concluida" ? "aprovado" : r.status}</span>
                      <span className="text-muted">{r.model} · {r.model_calls} chamada(s) · {usd(r.cost_micros)} · {mins(r.created_at, r.finished_at)}</span>
                      <span className="text-muted">{p.searches ?? 0} busca(s) · {p.fetches ?? 0} página(s) · {res.fontes?.length ?? 0} fonte(s)</span>
                    </div>
                    {res.saida?.resumo && <p className="mt-2 text-sm">{res.saida.resumo}</p>}
                    {r.error && <p className="mt-2 text-sm text-danger">Erro: {r.error}</p>}
                    {failed.length > 0 && <p className="mt-2 text-sm text-danger">Critérios reprovados: {failed.map((g) => `${g.id}${g.detail ? ` (${g.detail})` : ""}`).join("; ")}</p>}
                    {soft.length > 0 && <p className="mt-1 text-xs text-ochre">Atenção: {soft.map((g) => `${g.id}${g.detail ? ` (${g.detail})` : ""}`).join("; ")}</p>}
                    <details className="mt-2 text-xs text-ink-soft">
                      <summary className="cursor-pointer">Critérios ({gates.filter((g) => g.passed).length}/{gates.length}), consultas e fontes</summary>
                      <ul className="mt-2 space-y-0.5">{gates.map((g) => <li key={g.id}>{g.passed ? "✓" : "✗"} {g.id}{g.hard ? "" : " (aviso)"}{g.detail ? `: ${g.detail}` : ""}</li>)}</ul>
                      {p.queries?.length ? <p className="mt-2"><span className="font-medium">Consultas:</span> {p.queries.join(" · ")}</p> : null}
                      {p.toolErrors?.length ? <p className="mt-1 text-ochre">Erros das ferramentas: {p.toolErrors.join(", ")}</p> : null}
                      <ol className="mt-2 space-y-0.5">{(res.fontes ?? []).map((s) => (
                        <li key={s.id}>{s.id}. <a className="underline" href={s.url} target="_blank" rel="noopener noreferrer">{s.title ?? s.domain}</a> · {s.domain}{s.pageAge ? ` · ${s.pageAge}` : ""}</li>
                      ))}</ol>
                    </details>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
      {runs.length === 0 && <p className="mt-6 text-sm text-muted">Nenhuma avaliação ainda.</p>}
    </main>
  );
}
