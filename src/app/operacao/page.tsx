import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageLoading } from "@/components/loading";
import { getActor } from "@/lib/auth/session";
import { isOperator, loadOperatorOverview } from "@/lib/ops/operator";
import { getPool } from "@/lib/server/db";
import { dateTime, usd } from "@/lib/ui/format";
import { Block } from "./block";

// Área de operação do Adremai (D30): monitoramento de normas e provedores, rotinas internas,
// verba global de IA real e base de empresas. Só para operadores; para qualquer outra conta
// a página não existe (404). Somente leitura nesta fase.

export const metadata = { title: "Operação · Adremai", robots: { index: false, follow: false } };

export default function OperacaoPage() {
  return <Suspense fallback={<PageLoading label="Abrindo a operação…" />}><Operacao /></Suspense>;
}

const when = (d: Date | null) => dateTime(d, "nunca");
const KIND: Record<string, string> = { linha_de_base: "linha de base", possivel_mudanca: "possível mudança", fonte_indisponivel: "fonte indisponível" };

async function Operacao() {
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  if (!(await isOperator(getPool(), actor.userId))) notFound();
  const o = await loadOperatorOverview(getPool());
  return (
    <main className="ops-shell mx-auto max-w-4xl px-5 py-8">
      <p className="text-xs font-medium tracking-wide text-muted uppercase">Adremai · operação interna</p>
      <h1 className="font-display text-2xl font-semibold">Backoffice</h1>
      <nav aria-label="Área interna" className="mt-3 flex flex-wrap gap-3 text-sm">
        <Link className="font-medium text-ember-strong underline" href="/operacao/avaliacoes">Avaliações dos agentes de criação</Link>
        <Link className="font-medium text-ember-strong underline" href="/operacao/social">Presença no X</Link>
        <Link className="font-medium text-ember-strong underline" href="/operacao/cobranca">Cobrança e créditos</Link>
        <Link className="font-medium text-ember-strong underline" href="/operacao/seo">SEO de adremai.com</Link>
        <Link className="text-ink-soft underline" href="/">Voltar ao produto</Link>
      </nav>
      <p className="mt-1 text-sm text-ink-soft">Fora do workspace dos clientes. Somente leitura nesta fase; nenhuma ação daqui altera empresas, termos ou políticas.</p>

      <Block title="Monitoramento de normas e políticas de provedores" note="Mudança detectada é sinal para revisão humana; nada é concluído nem alterado automaticamente.">
        <table className="w-full text-left text-xs">
          <thead className="text-muted"><tr><th className="py-1 pr-3 font-medium">Fonte</th><th className="pr-3 font-medium">Intervalo</th><th className="font-medium">Última consulta</th></tr></thead>
          <tbody className="divide-y divide-line">{o.sources.map((s) => (
            <tr key={s.id}><td className="py-1.5 pr-3"><a className="underline" href={s.url} target="_blank" rel="noopener noreferrer">{s.id} · {s.title}</a></td>
              <td className="pr-3">{s.check_interval_hours} h</td>
              <td>{when(s.checked_at)}{s.checked_at && !s.ok ? ` · indisponível (${s.error})` : ""}</td></tr>
          ))}</tbody>
        </table>
        <ul className="mt-3 space-y-0.5 text-xs text-ink-soft">
          {o.findings.length === 0 ? <li className="text-muted">Nenhum achado registrado.</li>
            : o.findings.map((f) => <li key={`${f.source_id}:${f.kind}:${f.status}`}>{f.source_id} · {KIND[f.kind] ?? f.kind} · {f.status}: {f.n}</li>)}
        </ul>
      </Block>

      <Block title="Rotinas por tipo" note="compliance_monitor é rotina interna: não aparece nem é operável no workspace dos clientes.">
        <ul className="space-y-0.5 text-xs">{o.routines.map((r) => <li key={`${r.kind}:${r.status}`}>{r.kind} · {r.status}: {r.n}</li>)}</ul>
      </Block>

      <Block title="IA real (teto global platform_live)">
        {o.live ? <p className="text-xs">Teto {usd(o.live.cap_micros)} · gasto {usd(o.live.spent_micros)} · reservado {usd(o.live.reserved_micros)}</p>
          : <p className="text-xs text-muted">Conta não criada: nenhuma chamada real é possível.</p>}
      </Block>

      <Block title="Empresas">
        <ul className="space-y-0.5 text-xs">{o.companies.map((c) => <li key={c.data_class}>{c.data_class === "sintetica" ? "fictícias" : "reais"}: {c.n}</li>)}</ul>
      </Block>
    </main>
  );
}
