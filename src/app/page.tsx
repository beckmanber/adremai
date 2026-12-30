import { WorkspaceNav } from "@/components/workspace-nav";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { ActivityTerminal, type TerminalLine } from "@/components/activity-terminal";
import { AppHeader } from "@/components/app-header";
import { CompanyCardActions } from "@/components/company-card-actions";
import { PageLoading } from "@/components/loading";
import { LegalLinks } from "@/components/legal-blocks";
import { listCompanies, type CompanySummary } from "@/lib/app/state";
import { getActor } from "@/lib/auth/session";
import { isOperator } from "@/lib/ops/operator";
import { getPool } from "@/lib/server/db";

// Seu portfólio (D38): só as empresas já criadas, com descrição curta, visitas, usuários, lucro e dias
// desde a criação. Criar empresa fica no menu (/nova). Demonstrações identificadas; arquivadas recolhidas.
// Avaliações de agentes ficam na área interna, nunca aqui.

export default function Home() {
  return (
    <Suspense fallback={<PageLoading label="Carregando seu portfólio…" />}>
      <HomeContent />
    </Suspense>
  );
}

const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const num = (n: number | null) => (n === null ? "—" : n.toLocaleString("pt-BR"));
const money = (n: number | null) => (n === null ? "—" : brl(n));
const sum = (xs: CompanySummary[], f: (c: CompanySummary) => number | null) => (xs.some((c) => f(c) === null) ? null : xs.reduce((a, c) => a + (f(c) ?? 0), 0));

async function HomeContent() {
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  const [companies, operator] = await Promise.all([listCompanies(getPool(), actor), isOperator(getPool(), actor.userId)]);
  const active = companies.filter((c) => !c.archived);
  const archived = companies.filter((c) => c.archived);
  // Portfólio vazio: o primeiro passo é criar a empresa.
  if (companies.length === 0) redirect("/nova");

  const working = active.filter((c) => c.status === "em_andamento").length;
  const lines: TerminalLine[] = [
    ...active.filter((c) => c.status === "em_andamento").slice(0, 3).map((c) => ({ id: `w:${c.id}`, text: `${c.name}: seu cofundador está trabalhando.` })),
    { id: "total", text: `${active.length} ${active.length === 1 ? "empresa" : "empresas"} no portfólio${working ? `, ${working} em andamento` : ""}.` },
  ];

  return (
    <>

      <WorkspaceNav email={actor.email} />
      <AppHeader email={actor.email} operator={operator} title="Seu portfólio" />
      <main className="portfolio w-full">
        <div className="briefing"><div className="brief-inner"><h2>Empresas</h2><a className="create-company" href="/nova">＋ Nova empresa</a>
        <details className="brief-activity"><summary>Atividade do portfólio</summary><ActivityTerminal lines={lines} busy={working > 0} label="Atividade do portfólio" /></details>
        </div></div>
        <section aria-label="Totais do portfólio" className="border-b border-line bg-paper-sunken/60">
          <dl className="flex flex-wrap gap-x-14 gap-y-4 px-5 py-6 sm:px-7">
            <Stat label="Visitas" value={num(sum(active, (c) => c.views))} />
            <Stat label="Lucro" value={money(sum(active, (c) => c.profitCents))} />
            <Stat label={active.length === 1 ? "Empresa" : "Empresas"} value={String(active.length)} />
          </dl>
        </section>

        <div className="px-5 py-8 sm:px-7">
          <CompanyTable items={active} />
          <p className="mt-4 text-xs text-muted">Visitas e lucro contam a partir da publicação do site e da cobrança; antes disso são zero. Dias: desde a criação da empresa.</p>

          {archived.length > 0 && (
            <details className="mt-10 border-t border-line pt-4">
              <summary className="cursor-pointer font-mono text-xs tracking-wide text-ink-soft uppercase">Arquivadas ({archived.length})</summary>
              <div className="mt-3"><CompanyTable items={archived} /></div>
            </details>
          )}
          <LegalLinks className="mt-16 border-t border-line pt-4" />
        </div>
      </main>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dd className="font-display text-5xl leading-none tracking-tight sm:text-6xl">{value}</dd>
      <dt className="mt-2 font-mono text-xs tracking-widest text-ink-soft uppercase">{label}</dt>
    </div>
  );
}

function stateOf(c: CompanySummary): string {
  if (c.status === "em_andamento") return "trabalhando";
  if (c.published) return "no ar";
  if (c.previewLive) return "prévia privada";
  if (c.siteBuilt) return "site pronto";
  return "";
}

function CompanyTable({ items }: { items: CompanySummary[] }) {
  if (items.length === 0) return <p className="text-sm text-muted">Nenhuma empresa aqui.</p>;
  const th = "px-3 py-4 font-mono text-xs font-normal tracking-widest text-ink-soft uppercase";
  return (
    <>
    {/* Celular: um cartão por empresa, com os mesmos números. */}
    <ul className="divide-y divide-line border-y border-line sm:hidden">
      {items.map((c) => (
        <li key={c.id} className="relative px-4 py-4">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <Link href={`/empresas/${c.id}`} className="font-display text-2xl leading-tight tracking-tight after:absolute after:inset-0">{c.name}</Link>
              {c.synthetic && <span className="ml-2 rounded border border-line-strong px-1.5 py-0.5 align-middle font-mono text-[11px] font-semibold tracking-wide text-ink-soft uppercase">demonstração</span>}
              <p className="mt-1 line-clamp-2 text-[15px] text-ink-soft">{c.description ?? "Ideia em definição."}</p>
            </div>
            <div className="relative z-10">{!c.synthetic && <CompanyCardActions id={c.id} name={c.name} archived={c.archived} />}</div>
          </div>
          <p className="mt-2 font-mono text-xs tracking-wide text-ink-soft uppercase">
            {num(c.views)} visitas · {money(c.profitCents)} · {c.days} {c.days === 1 ? "dia" : "dias"}{stateOf(c) ? ` · ${stateOf(c)}` : ""}</p>
        </li>
      ))}
    </ul>
    <div className="hidden sm:block">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-line-strong">
            <th scope="col" className={`${th} pl-6 text-left`}>Empresa</th>
            <th scope="col" className={`${th} text-right`}>Visitas</th>
            <th scope="col" className={`${th} text-right`}>Lucro</th>
            <th scope="col" className={`${th} text-right`}>Dias</th>
            <th scope="col" className="w-12"><span className="sr-only">Ações</span></th>
          </tr>
        </thead>
        <tbody>
          {items.map((c) => {
            const st = stateOf(c);
            return (
              // Linha inteira clicável sem depender de <tr> posicionada: navegadores que não ancoram em <tr>
              // esticavam a camada do link pela página e a última linha capturava todos os cliques.
              <tr key={c.id} className="group border-b border-line hover:bg-paper-sunken/50">
                <td className="relative max-w-0 pl-6 pr-3 py-5 sm:w-[55%]">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <Link href={`/empresas/${c.id}`} className="font-display text-2xl leading-tight tracking-tight after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ember">{c.name}</Link>
                    {c.synthetic && <span className="rounded border border-line-strong px-1.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-ink-soft uppercase">demonstração</span>}
                    {st && <span className="font-mono text-[11px] tracking-wide text-muted uppercase">· {st}</span>}
                  </div>
                  <p className="mt-1 line-clamp-1 text-[15px] text-ink-soft">{c.description ?? (c.entryMode === "dado" ? "Ideia sendo criada pelo seu cofundador." : "Ideia em definição.")}</p>
                </td>
                <td className="p-0 text-right font-mono text-sm tabular-nums"><RowLink id={c.id}>{num(c.views)}</RowLink></td>
                <td className="p-0 text-right font-mono text-sm tabular-nums"><RowLink id={c.id}>{money(c.profitCents)}</RowLink></td>
                <td className="p-0 text-right">
                  <RowLink id={c.id}><span className="inline-grid min-w-14 place-items-center border border-line-strong bg-paper-raised px-2 py-2 font-mono text-sm tabular-nums">{c.days}</span></RowLink>
                </td>
                <td className="pl-1 pr-4 text-right">{!c.synthetic && <CompanyCardActions id={c.id} name={c.name} archived={c.archived} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </>
  );
}

/** Célula numérica clicável (o nome já é o link acessível da linha; este fica fora do Tab e do leitor de tela). */
function RowLink({ id, children }: { id: string; children: ReactNode }) {
  return <Link href={`/empresas/${id}`} tabIndex={-1} aria-hidden className="block px-3 py-5">{children}</Link>;
}
