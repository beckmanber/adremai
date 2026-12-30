import { describe, expect, it } from "vitest";
import { creationInputHash } from "@/lib/pipeline/handlers";
import { useTestDb } from "../support/db";

// Manutenção SEM CUSTO: grava a assinatura da entrada em execuções de agente anteriores a D36
// (sem context_hash), calculada com a mesma função do fluxo, para permitir o reaproveitamento.
// Só com CREATION_BACKFILL=1 e CREATION_BACKFILL_COMPANY (empresa fictícia).
const ON = process.env.CREATION_BACKFILL === "1" && !!process.env.CREATION_BACKFILL_COMPANY;

describe.skipIf(!ON)("assinatura de entrada (manutenção)", () => {
  const db = useTestDb();
  it("preenche context_hash da última execução reprovada sem assinatura", async () => {
    const companyId = process.env.CREATION_BACKFILL_COMPANY!;
    const { rows: [c] } = await db.pool.query("select tenant_id, data_class from public.companies where id = $1", [companyId]);
    expect(c.data_class).toBe("sintetica");
    const { rows } = await db.pool.query(`select id, agent_id from public.agent_runs where company_id = $1 and status = 'reprovada' and context_hash is null
      and trigger = 'pipeline' order by created_at desc`, [companyId]);
    for (const r of rows) {
      const h = await creationInputHash(db.pool, { tenantId: c.tenant_id, companyId }, r.agent_id);
      await db.pool.query("update public.agent_runs set context_hash = $1 where id = $2", [h, r.id]);
      console.log(r.agent_id, h);
    }
  });
});
