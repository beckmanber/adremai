import { describe, expect, it } from "vitest";
import { useTestDb } from "../support/db";

// Inventário de privilégios (revisão de segurança, 29/10/2026). O Supabase concede por padrão
// EXECUTE em funções e ALL em tabelas novas a anon/authenticated (o shim reproduz isso), e a API
// REST expõe o schema public a quem tem a chave publishable. As funções de controle recebem o ator
// como parâmetro e confiam no servidor: se ficassem executáveis por usuário, qualquer pessoa agiria
// em nome de outra. Este teste falha quando uma migração nova esquece o revoke.
describe("inventário de privilégios do banco", () => {
  const db = useTestDb();

  // Únicas funções que um usuário pode chamar: leitura sob RLS (invoker) e o predicado das policies.
  const USER_CALLABLE = [
    "app_private.is_member(p_tenant uuid)",
    "public.compliance_gate(p_release uuid)",
    "public.readiness_report(p_company uuid, p_gate text)",
  ];

  it("só as funções previstas são executáveis por anon ou authenticated", async () => {
    const { rows } = await db.pool.query<{ sig: string; definer: boolean; anon: boolean }>(`
      select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig, p.prosecdef as definer,
        has_function_privilege('anon', p.oid, 'execute') and has_schema_privilege('anon', n.oid, 'usage') as anon
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'app_private')
        and p.prorettype <> 'trigger'::regtype
        and ((has_function_privilege('anon', p.oid, 'execute') and has_schema_privilege('anon', n.oid, 'usage'))
          or (has_function_privilege('authenticated', p.oid, 'execute') and has_schema_privilege('authenticated', n.oid, 'usage')))
      order by 1`);
    expect(rows.map((r) => r.sig).sort()).toEqual([...USER_CALLABLE].sort());
    expect(rows.filter((r) => r.anon)).toEqual([]);
    // As de leitura rodam como o usuário (RLS vale); só o predicado das policies é definer.
    expect(rows.filter((r) => r.definer).map((r) => r.sig)).toEqual(["app_private.is_member(p_tenant uuid)"]);
  });

  it("toda tabela do public tem RLS; usuário só lê, anon não acessa, app_private é fechado", async () => {
    const { rows } = await db.pool.query<{ t: string; schema: string; rls: boolean; anon: boolean; write: boolean; read: boolean }>(`
      select c.relname as t, n.nspname as schema, c.relrowsecurity as rls,
        has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger') as anon,
        has_table_privilege('authenticated', c.oid, 'insert,update,delete,truncate,references,trigger') as write,
        has_table_privilege('authenticated', c.oid, 'select') as read
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'app_private') and c.relkind in ('r', 'v', 'm', 'p')`);
    expect(rows.length).toBeGreaterThan(30);
    expect(rows.filter((r) => r.schema === "public" && !r.rls).map((r) => r.t)).toEqual([]);
    expect(rows.filter((r) => r.anon).map((r) => r.t)).toEqual([]);
    expect(rows.filter((r) => r.write).map((r) => r.t)).toEqual([]);
    expect(rows.filter((r) => r.schema === "app_private" && r.read).map((r) => r.t)).toEqual([]);
  });

  it("toda função security definer fixa o search_path", async () => {
    const { rows } = await db.pool.query<{ sig: string }>(`
      select n.nspname || '.' || p.proname as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'app_private') and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')`);
    expect(rows.map((r) => r.sig)).toEqual([]);
  });
});
