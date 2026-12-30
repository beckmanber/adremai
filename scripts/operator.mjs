// Operadores do backoffice (D30, ADR 0012). Ato manual de quem administra o banco: não existe
// rota, função pública nem ferramenta de agente que conceda acesso de operador.
// Uso:
//   node --env-file=.env.local scripts/operator.mjs grant <email> [nota]
//   node --env-file=.env.local scripts/operator.mjs revoke <email>
//   node --env-file=.env.local scripts/operator.mjs list
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL ausente (.env.local)");
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const pool = new pg.Pool({ connectionString: url, max: 1, ssl: local ? undefined : { rejectUnauthorized: false } });
const q = async (sql, params = []) => (await pool.query(sql, params)).rows;

async function user(email) {
  if (!email) throw new Error("informe o e-mail");
  const [u] = await q("select id from auth.users where lower(email) = lower($1)", [email]);
  if (!u) throw new Error("usuário não encontrado: entre uma vez no app com esse e-mail");
  return u.id;
}

const [cmd, email, note] = process.argv.slice(2);
try {
  if (cmd === "grant") {
    const id = await user(email);
    await q("insert into app_private.platform_operators (user_id, note) values ($1, $2) on conflict (user_id) do update set note = excluded.note", [id, note ?? null]);
    await q("insert into public.audit_events (actor, action, outcome, detail) values ('script:operator', 'operator.grant', 'ok', $1)", [{ user_id: id }]);
    console.log("operador concedido");
  } else if (cmd === "revoke") {
    const id = await user(email);
    const r = await pool.query("delete from app_private.platform_operators where user_id = $1", [id]);
    await q("insert into public.audit_events (actor, action, outcome, detail) values ('script:operator', 'operator.revoke', $1, $2)", [r.rowCount ? "ok" : "nada_a_revogar", { user_id: id }]);
    console.log(r.rowCount ? "operador revogado" : "não era operador");
  } else if (cmd === "list") {
    for (const r of await q("select o.user_id, u.email, o.granted_at, o.note from app_private.platform_operators o join auth.users u on u.id = o.user_id order by o.granted_at")) {
      console.log(`${r.email} · desde ${r.granted_at.toISOString()}${r.note ? ` · ${r.note}` : ""}`);
    }
  } else {
    console.log("uso: grant <email> [nota] | revoke <email> | list");
  }
} finally {
  await pool.end();
}
