import type pg from "pg";
import type { Actor } from "../auth/session";
import { callFn, withUserRls } from "../server/db";
import { TEMPLATES, type Executor } from "../tasks/catalog";
import { chosenName } from "./company-name";
import type { Scope } from "./service";

// Fila de tarefas sempre abastecida (D38), só com o que o Adremai faz SOZINHO (fundador, 09/11/2026, D44): cada
// proposta vem do catálogo de tarefas executáveis (src/lib/tasks/catalog.ts), com executor real. Sem modelo, sem
// custo, sem inventar fato. Chave usada (inclusive apagada) não volta.

export type Proposal = { chave: string; titulo: string; detalhe: string; categoria: string; executor: Executor; modelo: string; simulada: boolean };

/** Fila visível mínima mantida ao abrir o painel; "Novas tarefas" acrescenta este tanto. */
export const MIN_OPEN = 4;
export const PER_REQUEST = 3;

/** Ordem de utilidade: o que mais ajuda a vender primeiro. Tweet e análise só em empresa real (com executor liberado). */
const ORDER = ["faq", "pitch", "tweet", "posts_linkedin", "objecoes", "emails_boas_vindas", "roteiro_demo", "analise", "entrevista", "onboarding", "conteudo_30"];

export function proposeTasks(nome: string | null, opts: { real: boolean; simulated: boolean }): Proposal[] {
  return ORDER.map((id) => TEMPLATES.find((t) => t.id === id)!).filter((t) => opts.real || t.executor === "documento")
    .map((t) => ({ chave: `tpl:${t.id}`, titulo: t.titulo(nome).slice(0, 200), detalhe: t.detalhe, categoria: t.categoria, executor: t.executor, modelo: t.id, simulada: opts.simulated }));
}

async function companyFacts(pool: pg.Pool, actor: Actor, companyId: string) {
  return withUserRls(pool, actor.userId, async (c) => {
    const { rows: [r] } = await c.query(`select c.data_class,
        exists (select 1 from public.artifacts a where a.company_id = c.id and a.status = 'valido' and a.simulated) as simulated
      from public.companies c where c.id = $1`, [companyId]);
    // Nome escolhido ou null ("sua empresa"): o nome provisório nunca entra no título (fundador, 16/11/2026).
    return { nome: await chosenName(c, companyId), real: r?.data_class === "real", simulated: r?.simulated === true };
  });
}

/** A migração 035 não volta atrás: conferida uma vez por processo. */
let migrated = false;

/** Acrescenta até `count` propostas ainda não usadas (chave usada não volta). Devolve quantas entraram. */
export async function addProposals(pool: pg.Pool, actor: Actor, s: Scope, count: number): Promise<number> {
  if (s.role === "viewer" || count < 1) return 0;
  // Banco sem a migração 035 (tarefas executáveis): a função antiga gravaria propostas sem executor e gastaria as
  // chaves do catálogo. Sem a migração, não propõe nada.
  if (!migrated) {
    const { rows: [m] } = await pool.query("select to_regprocedure('public.mark_task_started(uuid, uuid, uuid, uuid, jsonb)') is not null as ok");
    if (!m?.ok) return 0;
    migrated = true;
  }
  const f = await companyFacts(pool, actor, s.companyId);
  const list = proposeTasks(f.nome, f).slice(0, 40);
  return callFn<number>(pool, "add_task_proposals", [actor.userId, s.tenantId, s.companyId, JSON.stringify(list), Math.min(count, 6)]);
}

/** Visíveis na fila: abertas e executáveis pelo Adremai. */
export const visibleOpen = (tasks: { status: string; evidence?: Record<string, unknown> | null }[]) =>
  tasks.filter((t) => t.status === "aberta" && !!t.evidence?.executor).length;
