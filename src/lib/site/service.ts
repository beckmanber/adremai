import type pg from "pg";
import type { Actor } from "../auth/session";
import { AppError } from "../app/errors";
import type { Scope } from "../app/service";
import { BuildSpecSchema, specHash } from "../build/spec";
import type { DesignV1 } from "../design/contract";
import { callFn } from "../server/db";
import { applySiteEdit, editableContent, type EditableSection, type SiteEdit } from "./editor";

// Editor do site no painel (fundador, 27/11/2026). Tenant e papel vêm de resolveCompany; o escopo em vigor é
// lido pelo tenant E pela empresa. A edição só vale sobre a versão em vigor (o banco confere de novo).

export type SiteContent =
  | { available: true; baseSpecId: string; sections: EditableSection[]; busy: boolean }
  | { available: false; reason: string };

async function acceptedSpec(pool: pg.Pool, s: Scope) {
  const { rows: [r] } = await pool.query<{ id: string; spec: unknown }>(
    "select id, spec from public.build_specs where tenant_id = $1 and company_id = $2 and status = 'aceito'", [s.tenantId, s.companyId]);
  return r ?? null;
}

async function buildInProgress(pool: pg.Pool, s: Scope) {
  const { rowCount } = await pool.query(
    "select 1 from public.runs where tenant_id = $1 and company_id = $2 and purpose = 'build' and phase = 'building' and state in ('queued', 'running')",
    [s.tenantId, s.companyId]);
  return (rowCount ?? 0) > 0;
}

export async function loadSiteContent(pool: pg.Pool, s: Scope): Promise<SiteContent> {
  const r = await acceptedSpec(pool, s);
  if (!r) return { available: false, reason: "O site ainda não foi construído." };
  const design = (r.spec as { design?: DesignV1 } | null)?.design;
  if (!design) return { available: false, reason: "Este site usa o tema padrão e ainda não tem textos editáveis." };
  return { available: true, baseSpecId: r.id, sections: editableContent(design), busy: await buildInProgress(pool, s) };
}

/** Teto de uma construção de edição: E2B real com o teto configurado; simulada, sem custo. */
function editBuildCap(): number {
  if (process.env.ADREMAI_SANDBOX_MODE !== "e2b") return 0;
  const v = Number(process.env.ADREMAI_BUILD_CAP_MICROS ?? 200_000);
  return Number.isInteger(v) && v >= 0 && v <= 2_000_000 ? v : 200_000;
}

export async function saveSiteEdit(pool: pg.Pool, actor: Actor, s: Scope, input: SiteEdit & { baseSpecId: string }) {
  if (s.role !== "owner") throw new AppError(403, "somente_titular", "Só o titular edita o site.");
  const r = await acceptedSpec(pool, s);
  if (!r || r.id !== input.baseSpecId) throw new AppError(409, "site_edit_conflict", "O site mudou desde que você abriu o editor. Recarregue e edite de novo.");
  const spec = BuildSpecSchema.parse(r.spec);
  if (!spec.design) throw new AppError(409, "sem_design", "Este site ainda não tem textos editáveis.");
  const out = applySiteEdit(spec.design as DesignV1, { order: input.order, ops: input.ops }, { email: null });
  if (!out.ok) throw new AppError(422, "edicao_invalida", `Não deu para salvar: ${out.problems.slice(0, 3).join("; ")}.`);
  if (out.changed === 0) throw new AppError(422, "sem_alteracao", "Nada mudou no site.");
  const next = BuildSpecSchema.parse({ ...spec, design: out.design });
  let edit: { spec_id: string; version: number; mandate_id: string };
  try {
    edit = await callFn(pool, "record_site_edit", [actor.userId, s.tenantId, s.companyId, input.baseSpecId, next, specHash(next), editBuildCap()]);
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    if (m.includes("site_edit_conflict")) throw new AppError(409, "site_edit_conflict", "O site mudou desde que você abriu o editor. Recarregue e edite de novo.");
    if (m.includes("site_build_in_progress")) throw new AppError(409, "site_build_in_progress", "Já existe uma atualização do site em andamento. Espere terminar.");
    throw e;
  }
  const runId = await callFn<string>(pool, "enqueue_build_run", [actor.userId, s.tenantId, s.companyId, edit.mandate_id, "building",
    `editar:${edit.spec_id}`, { publicar: true }]);
  return { runId, specId: edit.spec_id, version: edit.version, changed: out.changed };
}
