// Ciclo manual das exclusões de conta (R16, ADR 0027): o mesmo código da rotina `lgpd-exclusao-de-contas` do worker
// (expurgo do banco quando nada estiver em andamento e login no Supabase Auth). Para a operação reconciliar um pedido
// sem esperar o worker. Não toca no X (os tweets são do worker do X).
// Uso: node --env-file=.env.local node_modules/.bin/jiti scripts/lgpd-erasures.ts
import { processPendingErasures } from "../src/lib/privacy/erasure";
import { getPool } from "../src/lib/server/db";
import { supabaseAuthAdmin } from "../src/lib/supabase/admin";

const auth = supabaseAuthAdmin();
if (!auth) throw new Error("SUPABASE_SECRET_KEY ou NEXT_PUBLIC_SUPABASE_URL ausente: o login não seria apagado");
const out = await processPendingErasures(getPool(), { auth });
// Só estado, dias e erro: nada de e-mail ou nome.
console.table(out.map((r) => ({ conta: r.userId.slice(0, 8), status: r.status, dias: r.overdueDays, erro: r.error ?? "" })));
await getPool().end();
