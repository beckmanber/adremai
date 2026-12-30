import type pg from "pg";
import type { Actor } from "../auth/session";
import { withUserRls } from "../server/db";
import type { DecisionRef } from "../documents/model";
import type { Live } from "../agents/creation/roadmap";
import { clientVisibleKind } from "../documents/visibility";

/** A versão é identificada pelo ID imutável do artefato, nunca pelo título. */
export async function loadDocument(pool: pg.Pool, actor: Actor, companyId: string, artifactId: string) {
  return withUserRls(pool, actor.userId, async (c) => {
    const { rows: [a] } = await c.query(
      `select a.id, a.kind, a.version, a.title, a.summary, a.content, a.status,
              a.simulated, a.obsolete_reason, a.created_at
       from public.artifacts a
       join public.companies co on co.id = a.company_id and co.tenant_id = a.tenant_id
       join public.workspaces w on w.id = co.tenant_id and w.status = 'active'
       where a.company_id = $1 and a.id = $2`, [companyId, artifactId]);
    if (!a || !clientVisibleKind(a.kind)) return null; // entrega interna: 404 para o cliente
    const { rows: dependencies } = await c.query(
      `select depends_on_decision as "decisionId", depends_on_artifact as "artifactId"
       from public.artifact_dependencies where artifact_id = $1
       order by depends_on_decision nulls last, depends_on_artifact`, [artifactId]);
    // Decisões que embasam o documento (D30: aparecem no documento, não num módulo à parte).
    const { rows: decisions } = await c.query(
      `select d.topic, d.value, d.version, d.decided_by_kind as by, d.status
       from public.artifact_dependencies x join public.decision_records d on d.id = x.depends_on_decision
       where x.artifact_id = $1 order by d.topic`, [artifactId]);
    // Nome comercial (D37): o nome vigente escolhido (não simulado); o título interno do registro só na falta dele.
    const { rows: [co] } = await c.query(`select coalesce((select d.value from public.decision_records d where d.company_id = co.id and d.topic = 'nome'
      and d.status = 'vigente' and not exists (select 1 from public.artifacts a where a.run_id = d.run_id and a.simulated)), co.working_name) as working_name
      from public.companies co where co.id = $1`, [companyId]);
    // Roadmap: o estado dos critérios vem da evidência do banco na hora de ler (nada feito sem evidência).
    const live = a.kind === "roadmap" ? (await roadmapLive(c, companyId)).live : undefined;
    // D47: Identidade de marca e Manual da marca são visões da entrega "marca" com a missão e a voz
    // (entregas internas) da mesma empresa, na versão vigente. Só os campos que compõem os documentos.
    let related: { missao?: unknown; voz?: unknown; mensagens?: unknown } | undefined;
    if (a.kind === "marca") {
      const { rows } = await c.query(
        `select distinct on (kind) kind, content -> 'saida' as saida from public.artifacts
         where company_id = $1 and kind in ('missao', 'voz_textos') and status = 'valido' order by kind, version desc`, [companyId]);
      const of = (k: string) => rows.find((r) => r.kind === k)?.saida as Record<string, unknown> | undefined;
      related = { missao: of("missao") ?? null, voz: of("voz_textos")?.voz ?? null, mensagens: of("voz_textos")?.mensagens ?? null };
    }
    return {
      schemaVersion: 1, id: a.id, companyId, companyName: co?.working_name ?? "", kind: a.kind, version: a.version,
      title: a.title, summary: a.summary, content: a.content, status: a.status,
      simulated: a.simulated, obsoleteReason: a.obsolete_reason,
      createdAt: new Date(a.created_at).toISOString(), dependencies, decisions: decisions as DecisionRef[], ...(live ? { live } : {}), ...(related ? { related } : {}),
    };
  });
}

/** Evidência do banco para o Roadmap (D37): construção aprovada, prévia ativa e publicação real. Na RLS do usuário. */
export async function roadmapLive(c: pg.PoolClient, companyId: string): Promise<{ build: { status: string; execution: string } | null; live: Live }> {
  const { rows: [b] } = await c.query(`select b.status, b.execution, exists (select 1 from public.previews p where p.build_id = b.id and p.status = 'ativa' and p.expires_at > now()) as preview
    from public.builds b where b.company_id = $1 order by b.version desc limit 1`, [companyId]);
  const { rows: published } = await c.query("select 1 from public.deployments where company_id = $1 and status = 'publicado' and not simulated limit 1", [companyId]);
  return { build: b ? { status: b.status, execution: b.execution } : null,
    live: { buildApproved: b?.status === "aprovado_nos_testes", previewActive: b?.preview === true, published: published.length > 0 } };
}
