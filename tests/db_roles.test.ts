/** K-08 (review №2): practical verification of database role configuration on a live PostgreSQL. */
import { describe, expect, it } from "vitest";
import pg from "pg";
import { appUrl, expectPgError, migratorUrl, PG } from "./helpers";

async function as<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
const app = <T,>(fn: (c: pg.Client) => Promise<T>) => as(appUrl(), fn);

describe("K-08: role attributes", () => {
  it("printora_app and printora_migrator: no superuser, no BYPASSRLS, no CREATEROLE, no CREATEDB", async () => {
    const r = await as(migratorUrl(), (c) => c.query(
      "select rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname in ('printora_app','printora_migrator') order by rolname"));
    expect(r.rows).toEqual([
      { rolname: "printora_app", rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false },
      { rolname: "printora_migrator", rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false },
    ]);
  });

  it("printora_app is not a member of any other role (cannot SET ROLE to the owner)", async () => {
    const r = await app((c) => c.query("select count(*)::int n from pg_auth_members m join pg_roles r on r.oid = m.member where r.rolname = 'printora_app'"));
    expect(r.rows[0].n).toBe(0);
    await expectPgError(app((c) => c.query("set role printora_migrator")), PG.setRoleDenied);
  });

  it("printora_app owns no tables, functions or sequences", async () => {
    const r = await app((c) => c.query(`
      select (select count(*) from pg_class where relowner = 'printora_app'::regrole)::int
           + (select count(*) from pg_proc where proowner = 'printora_app'::regrole)::int as n`));
    expect(r.rows[0].n).toBe(0);
  });
});

describe("K-08: printora_app cannot change structure or security", () => {
  const denied: [string, string, typeof PG.denied | typeof PG.tempDenied][] = [
    ["create table", "create table x(id int)", PG.denied],
    ["create temp table", "create temp table x(id int)", PG.tempDenied],
    ["create function", "create function f() returns int language sql as 'select 1'", PG.denied],
    ["alter policy / disable RLS", "alter table orders disable row level security", PG.denied],
    ["drop policy", "drop policy orders_select on orders", PG.denied],
    ["truncate tenant table", "truncate orders", PG.denied],
    ["write internal roles", "insert into internal_roles(user_id, role) values (gen_random_uuid(),'PLATFORM_OWNER')", PG.denied],
    ["read migrations table", "select * from schema_migrations", PG.denied],
  ];
  for (const [name, sql, want] of denied) {
    it(`denied: ${name}`, async () => {
      await expectPgError(app((c) => c.query(sql)), want);
    });
  }
  it("GRANT by a non-owner has no effect (PostgreSQL only warns, so the privilege is checked)", async () => {
    await app((c) => c.query("grant delete on audit_log to printora_app"));
    const r = await app((c) => c.query("select has_table_privilege('printora_app','audit_log','delete') as v"));
    expect(r.rows[0].v).toBe(false);
  });
  it("cannot turn row security off for itself", async () => {
    await app(async (c) => {
      await c.query("set row_security = off");
      await expectPgError(c.query("select * from orders"), PG.rlsOff);
    });
  });
});

describe("K-08: SECURITY DEFINER function is safe", () => {
  it("app_has_internal_role is owned by the migrator, has a fixed search_path and is not executable by PUBLIC", async () => {
    const r = await as(migratorUrl(), (c) => c.query(`
      select p.proowner::regrole::text as owner, p.prosecdef, p.proconfig,
             has_function_privilege('public', p.oid, 'execute') as public_exec
        from pg_proc p where p.proname = 'app_has_internal_role'`));
    expect(r.rows[0].owner).toBe("printora_migrator");
    expect(r.rows[0].prosecdef).toBe(true);
    expect(r.rows[0].proconfig).toEqual(["search_path=public, pg_temp"]);
    expect(r.rows[0].public_exec).toBe(false);
  });
  it("it returns false when no user is set, regardless of zone", async () => {
    const r = await app((c) => c.query("select app_has_internal_role() as v"));
    expect(r.rows[0].v).toBe(false);
  });
});

describe("K-08: which role the application actually uses", () => {
  it("withContext connects as printora_app (never as the owner)", async () => {
    const { withContext, closePool } = await import("@/lib/db");
    const r = await withContext({ zone: "workspace", orgId: "00000000-0000-0000-0000-000000000000" }, (db) => db.query("select current_user as u, session_user as s"));
    expect(r.rows[0]).toEqual({ u: "printora_app", s: "printora_app" });
    await closePool();
  });
  it("by design the owner (printora_migrator) passes RLS via app_is_internal(); it is used only for migrations and the test seed", async () => {
    const r = await as(migratorUrl(), (c) => c.query("select app_is_internal() as v"));
    expect(r.rows[0].v).toBe(true);
  });
});
