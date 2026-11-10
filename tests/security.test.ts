import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { appUrl, expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeAll(async () => { await resetDb(); f = await fixtures(); });
afterAll(async () => { await closePool(); });

const TENANT_TABLES = ["organizations", "memberships", "orders", "order_items", "audit_log"];

describe("SEC-01: runtime role privileges", () => {
  it("printora_app is not superuser, has no BYPASSRLS and owns no tables", async () => {
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    const r = await c.query("select rolsuper, rolbypassrls from pg_roles where rolname = 'printora_app'");
    expect(r.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    const owned = await c.query("select count(*)::int n from pg_tables where schemaname='public' and tableowner='printora_app'");
    expect(owned.rows[0].n).toBe(0);
    await c.end();
  });
});

describe("SEC-02 / SEC-03: RLS and FORCE RLS on every table with org_id or tenant data", () => {
  it("all org_id tables and identity tables have relrowsecurity and relforcerowsecurity", async () => {
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    const withOrg = await c.query(
      "select distinct table_name from information_schema.columns where table_schema='public' and column_name='org_id'",
    );
    const names = new Set([...withOrg.rows.map((r) => r.table_name as string), ...TENANT_TABLES, "users", "books"]);
    const r = await c.query(
      "select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace='public'::regnamespace and relname = any($1)",
      [[...names]],
    );
    expect(r.rowCount).toBe(names.size);
    for (const row of r.rows) expect([row.relname, row.relrowsecurity, row.relforcerowsecurity]).toEqual([row.relname, true, true]);
    await c.end();
  });
});

describe("SEC-05: no context means no tenant rows", () => {
  it("a raw connection without context sees 0 orders, 0 organisations, 0 books", async () => {
    const c = new pg.Client({ connectionString: appUrl() });
    await c.connect();
    for (const tbl of ["orders", "order_items", "organizations", "memberships", "books"]) {
      const r = await c.query(`select count(*)::int n from ${tbl}`);
      expect([tbl, r.rows[0].n]).toEqual([tbl, 0]);
    }
    await c.end();
  });

  it("context is transaction-local: after withContext the pooled connection carries nothing", async () => {
    await withContext({ zone: "workspace", orgId: f.orgB, userId: f.userB }, async (db) => {
      expect((await db.query("select count(*)::int n from orders")).rows[0].n).toBe(1);
    });
    // next transaction on the same pool, different tenant
    await withContext({ zone: "workspace", orgId: f.orgA, userId: f.userA }, async (db) => {
      expect((await db.query("select count(*)::int n from orders")).rows[0].n).toBe(0);
      const s = await db.query("select current_setting('app.org_id', true) v");
      expect(s.rows[0].v).toBe(f.orgA);
    });
  });
});

describe("SEC-07: cross-tenant read/write/update/delete is blocked", () => {
  const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });

  it("org A cannot read org B orders, items, organisation or members", async () => {
    await withContext(A(), async (db) => {
      expect((await db.query("select * from orders where org_id = $1", [f.orgB])).rowCount).toBe(0);
      expect((await db.query("select * from order_items where org_id = $1", [f.orgB])).rowCount).toBe(0);
      expect((await db.query("select * from organizations where id = $1", [f.orgB])).rowCount).toBe(0);
      expect((await db.query("select * from memberships where org_id = $1", [f.orgB])).rowCount).toBe(0);
      expect((await db.query("select * from users where id = $1", [f.userB])).rowCount).toBe(0);
    });
  });

  it("org A cannot insert an order for org B (even with a valid author and channel)", async () => {
    await expectPgError(
      withContext(A(), (db) => db.query("insert into orders(org_id, created_by, placed_via) values ($1, $2, 'WORKSPACE')", [f.orgB, f.userA])),
      PG.rls,
    );
  });

  it("org A cannot update (0 rows) or delete (no right at all, K-09) org B orders", async () => {
    await withContext(A(), async (db) => {
      expect((await db.query("update orders set status='CANCELLED' where id = $1", [f.orderB])).rowCount).toBe(0);
    });
    await expectPgError(withContext(A(), (db) => db.query("delete from orders where id = $1", [f.orderB])), PG.denied);
    await withContext({ zone: "internal", userId: f.admin }, async (db) => {
      expect((await db.query("select status from orders where id = $1", [f.orderB])).rows[0].status).toBe("NEW");
    });
  });

  it("org A cannot move an order to org B (no UPDATE right on org_id at all, K-09/K-15)", async () => {
    await expectPgError(withContext(A(), (db) => db.query("update orders set org_id = $1 where org_id = $2", [f.orgB, f.orgA])), PG.denied);
  });

  it("workspace users cannot change the catalogue or prices", async () => {
    await withContext(A(), async (db) => {
      expect((await db.query("update books set price_tiyin = 1 where id = $1", [f.book1])).rowCount).toBe(0);
    });
    await expectPgError(withContext(A(), (db) => db.query("insert into books(title, subject, price_tiyin) values ('X','Y',1)")), PG.rls);
  });

  it("workspace users cannot register organisations or memberships", async () => {
    await expectPgError(withContext(A(), (db) => db.query("insert into organizations(name) values ('Hack')")), PG.rls);
    await expectPgError(withContext(A(), (db) => db.query("insert into memberships(user_id, org_id, role) values ($1,$2,'ADMIN')", [f.userA, f.orgB])), PG.rls);
  });

  it("audit log is append-only for the runtime role", async () => {
    await expectPgError(withContext({ zone: "internal", userId: f.admin }, (db) => db.query("delete from audit_log")), PG.denied);
  });
});

describe("workspace context requires an organisation", () => {
  it("withContext refuses zone=workspace without orgId", async () => {
    await expect(withContext({ zone: "workspace" }, async () => 1)).rejects.toThrow(/requires orgId/);
  });
});
