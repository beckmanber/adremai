import { describe, expect, it } from "vitest";
import { CREATION_AGENTS } from "@/lib/agents/creation/agents";
import { commonGates, type CreationContract } from "@/lib/agents/creation/contract";
import { CREATION_EVAL_CASES } from "@/lib/agents/creation/evals";
import { useTestDb } from "../support/db";

// Repontuação SEM CUSTO (nenhuma chamada de modelo): aplica os critérios atuais às saídas já
// gravadas das avaliações, quando a mudança foi só no critério (ex.: falso positivo corrigido).
// Só com CREATION_RESCORE=1 e TEST_DATABASE_URL apontando para o Supabase de teste.
const ON = process.env.CREATION_RESCORE === "1";

describe.skipIf(!ON)("repontuação dos agentes de criação (sem custo)", () => {
  const db = useTestDb();
  it("reaplica os critérios às saídas gravadas", async () => {
    const version = process.env.CREATION_RESCORE_VERSION ?? "0.2.0";
    const out = [];
    for (const c of CREATION_EVAL_CASES) {
      const def = CREATION_AGENTS[c.agent];
      const { rows: [r] } = await db.pool.query(`select a.status, a.result from public.agent_runs a join public.companies co on co.id = a.company_id
        where a.agent_id = $1 and a.agent_version = $2 and co.working_name = $3 order by a.created_at desc limit 1`, [c.agent, version, `B2 · ${c.title}`]);
      if (!r?.result?.saida) { out.push({ case: c.id, status: r?.status ?? "sem_execucao" }); continue; }
      const contract = def.contract as CreationContract<unknown>;
      const parsed = contract.schema.safeParse(r.result.saida);
      if (!parsed.success) { out.push({ case: c.id, status: r.status, rescore: "fora_do_formato" }); continue; }
      const g = { input: { ...c.input, dataClass: "sintetica", today: "2026-10-28" }, registry: [...c.input.sources, ...(r.result.fontes ?? [])],
        research: { queries: r.result.pesquisa?.queries ?? [], searches: r.result.pesquisa?.searches ?? 0, fetches: r.result.pesquisa?.fetches ?? 0, toolErrors: [] }, simulated: false };
      const gates = [...commonGates(contract, parsed.data, g), ...contract.gates(parsed.data, g)];
      const failed = gates.filter((x) => x.hard && !x.passed).map((x) => `${x.id}${x.detail ? ` (${x.detail})` : ""}`);
      out.push({ case: c.id, status: r.status, rescore: failed.length ? "reprovada" : "concluida", failed });
    }
    console.log(JSON.stringify(out, null, 2));
    expect(out.length).toBe(CREATION_EVAL_CASES.length);
  });
});
