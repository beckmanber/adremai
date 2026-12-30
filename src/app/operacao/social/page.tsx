import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageLoading } from "@/components/loading";
import { getActor } from "@/lib/auth/session";
import { isOperator } from "@/lib/ops/operator";
import { loadSocialOverview, type SocialPost } from "@/lib/ops/social";
import { getPool } from "@/lib/server/db";
import { dateTime as when, usd as usd4 } from "@/lib/ui/format";
import { Block } from "../block";

// Presença do Adremai no X (D39): diário de desenvolvimento e Boletim Meteorológico Inútil.
// Só operadores (404 para os demais). Somente leitura: pausar e retomar é pelo terminal
// (`npm run bip -- pausar ...`), com efeito imediato.

export const metadata = { title: "X · Área interna · Adremai", robots: { index: false, follow: false } };

export default function SocialPage() {
  return <Suspense fallback={<PageLoading label="Abrindo o X…" />}><Social /></Suspense>;
}

const NAME: Record<string, string> = { diario_dev: "Diário de desenvolvimento", boletim_clima: "Boletim Meteorológico Inútil (desligado)", threads_educativas: "Threads educativas", tweets_negocios: "Tweets sobre empresas de clientes" };
const STATUS: Record<string, string> = {
  publicado: "publicado", falhou: "recusado pelo X", efeito_desconhecido: "resultado desconhecido (conferir no X antes de repetir)",
  sem_dados: "sem dado meteorológico", bloqueado_limite: "barrado por limite", bloqueado_origem: "barrado por origem",
  bloqueado_pausa: "automação pausada", bloqueado_naopostavel: "NÃOPOSTÁVEL", bloqueado_seguranca: "barrado por segurança", enviando: "enviando",
};
const usd = (m: string) => usd4(m, 3);

function Posts({ posts, empty, showText = true }: { posts: SocialPost[]; empty: string; showText?: boolean }) {
  if (!posts.length) return <p className="text-xs text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {posts.map((p) => (
        <li key={p.id} className="py-2 text-xs">
          <p className="text-muted">
            {when(p.published_at ?? p.created_at)} · {NAME[p.automation] ?? p.automation} · {STATUS[p.status] ?? p.status}
            {p.stage ? ` · ${p.stage}` : ""}{p.change_shas.length ? ` · ${p.change_shas.map((s) => s.slice(0, 7)).join(", ")}` : ""}
            {typeof p.data.municipio === "string" ? ` · ${p.data.municipio}/${String(p.data.uf)} · ${String(p.data.temperatura_c ?? "")} °C · previsão de ${String(p.data.atualizado_em ?? "")}` : ""}
            {p.x_post_id ? <> · <a className="underline" href={`https://x.com/i/web/status/${p.x_post_id}`} target="_blank" rel="noopener noreferrer">ver no X</a></> : null}
          </p>
          {showText && p.text && <p className="mt-1 whitespace-pre-line text-ink-soft">{p.text}</p>}
          {p.reasons.length > 0 && <p className="mt-1 text-ochre">{p.reasons.join("; ")}</p>}
        </li>
      ))}
    </ul>
  );
}

async function Social() {
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  if (!(await isOperator(getPool(), actor.userId))) notFound();
  const o = await loadSocialOverview(getPool());
  return (
    <main className="ops-shell mx-auto max-w-4xl px-5 py-8">
      <p className="text-xs font-medium tracking-wide text-muted uppercase"><a className="underline" href="/operacao">Área interna</a> · X</p>
      <h1 className="font-display text-2xl font-semibold">Presença no X</h1>
      <p className="mt-1 text-sm text-ink-soft">Pausar ou retomar: <code>npm run bip -- pausar threads_educativas|tweets_negocios|diario_dev|tudo</code> (efeito imediato). Parada geral: <code>SOCIAL_POSTING_DISABLED=1</code>.</p>

      <Block title="Automações">
        <ul className="space-y-1 text-xs">
          {o.automations.map((a) => (
            <li key={a.id}><span className="font-semibold">{NAME[a.id] ?? a.id}</span>: {a.status} · desde {when(a.updated_at)} ({a.updated_by}){a.note ? ` · ${a.note}` : ""}</li>
          ))}
          <li className="text-muted">Boletim: todo dia às 9h (São Paulo), worker isolado no Trigger.dev (produção), independente do Mac. Diário: só quando há sessão de desenvolvimento no Mac (hooks locais).</li>
        </ul>
      </Block>

      <Block title="Custos" note="X: US$ 0,015 por post (sem link). IA: threads geradas pelo modelo, na verba da marca; o diário é escrito na sessão de desenvolvimento.">
        <p className="text-xs">X neste mês: {usd(o.cost.month)} · total: {usd(o.cost.total)} · IA: {usd("0")}</p>
      </Block>

      <Block title={`Na fila do diário (${o.queue.length})`} note="Alterações verificadas sem post. Saem agrupadas, respeitando 10 por dia e 1 por minuto.">
        {o.queue.length ? <ul className="space-y-0.5 text-xs">{o.queue.map((c) => <li key={c.sha}>{c.sha.slice(0, 7)} · {c.subject} · {when(c.committed_at)}</li>)}</ul>
          : <p className="text-xs text-muted">Nada na fila.</p>}
      </Block>

      <Block title="Publicados"><Posts posts={o.published} empty="Nenhum post publicado ainda." /></Block>

      <Block title="Bloqueados por NÃOPOSTÁVEL ou origem incerta" note="A decisão vem do pedido do fundador (hook), nunca de texto de arquivo ou commit.">
        <ul className="space-y-0.5 text-xs">
          {o.blockedNoPost.changes.length === 0 ? <li className="text-muted">Nenhum.</li> : o.blockedNoPost.changes.map((c) => (
            <li key={c.sha}>{c.sha.slice(0, 7)} · {c.subject} · {c.nopost ? "NÃOPOSTÁVEL" : c.dismissed_reason ? `dispensada: ${c.dismissed_reason}` : `origem incerta: ${c.reason ?? ""}`}</li>
          ))}
        </ul>
        <div className="mt-2"><Posts posts={o.blockedNoPost.posts} empty="" showText={false} /></div>
      </Block>

      <Block title="Barrados por segurança" note="O texto barrado não é guardado; só os motivos.">
        <Posts posts={o.blockedSecurity} empty="Nenhum." showText={false} />
      </Block>

      <Block title="Falhas, limites e pausas"><Posts posts={[...o.inFlight, ...o.failures]} empty="Nenhuma." /></Block>
    </main>
  );
}
