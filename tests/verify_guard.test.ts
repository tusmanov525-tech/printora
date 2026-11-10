/** K-18 / K-20: `npm run verify` must never drop anything but a marked test database holding test data only. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
// @ts-expect-error plain ESM script without types
import { checkTestDb, checkTestDbName, TABLE_CHECKS } from "../scripts/verify-guard.mjs";
import { closePool } from "@/lib/db";
import { fixtures, migratorUrl, resetDb } from "./helpers";

describe("K-18: test database name checks", () => {
  it("accepts only <DB_NAME>_test", () => {
    expect(checkTestDbName("printora", "printora_test")).toBeNull();
    expect(checkTestDbName("printora", "printora")).toMatch(/must be exactly/);
    expect(checkTestDbName("printora", "other_test")).toMatch(/must be exactly/);
  });
  it("refuses empty, invalid or already-_test main names", () => {
    expect(checkTestDbName("", "_test")).toMatch(/missing or invalid/);
    expect(checkTestDbName(undefined, "undefined_test")).toMatch(/missing or invalid/);
    expect(checkTestDbName("Printora; drop", "x")).toMatch(/missing or invalid/);
    expect(checkTestDbName("printora_test", "printora_test_test")).toMatch(/already ends with _test/);
  });
});

describe("K-18 / K-20: marker and content of the test database", () => {
  let f: Awaited<ReturnType<typeof fixtures>>;
  beforeEach(async () => { await resetDb(); f = await fixtures(); });
  // leave no non-test data behind, otherwise `npm run verify` (correctly) refuses to run
  afterAll(async () => { await resetDb(); await closePool(); });

  /** Runs `sql` as the owner inside an internal context, then the guard; everything is rolled back except the check result. */
  async function guardAfter(sql?: string, params: unknown[] = []): Promise<string[]> {
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    try {
      if (sql) {
        await c.query("begin");
        await c.query("select set_config('app.zone','internal',true)");
        // without parameters the simple protocol allows several statements in one string
        if (params.length) await c.query(sql, params); else await c.query(sql);
        await c.query("commit");
      }
      return await checkTestDb(c);
    } finally { await c.end(); }
  }

  it("marked test database with test data only: no problems", async () => {
    expect(await guardAfter()).toEqual([]);
  });

  it("every table in the schema is known to the guard", async () => {
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    const t = (await c.query("select tablename from pg_tables where schemaname='public'")).rows.map((r) => r.tablename);
    await c.end();
    expect(t.filter((x: string) => !(x in TABLE_CHECKS))).toEqual([]);
  });

  const REAL_ORDER = `insert into organizations(name, is_test, order_prefix) values ('Real org', false, 'RO');
    insert into books(title, subject, price_tiyin, is_test) values ('Real book', 'Math', 100, false);
    insert into orders(org_id, total_tiyin) select id, 100 from organizations where order_prefix = 'RO';
    insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin)
      select o.id, o.org_id, b.id, 'Real book', 100, 1, 100 from orders o, books b
       where o.org_id = (select id from organizations where order_prefix = 'RO') and b.title = 'Real book'`;
  const REAL_MEMBER = `insert into organizations(name, is_test, order_prefix) values ('Real org', false, 'RM');
    insert into users(phone, full_name, is_test) values ('+998977777702', 'Real owner', false);
    insert into memberships(user_id, org_id, role)
      select u.id, o.id, 'OWNER' from users u, organizations o where u.phone = '+998977777702' and o.order_prefix = 'RM'`;
  const cases: [string, string, (f: Awaited<ReturnType<typeof fixtures>>) => unknown[], RegExp][] = [
    ["users", "insert into users(phone, full_name, is_test) values ('+998977777777','Real person', false)", () => [], /"users" has 1/],
    ["organizations", "insert into organizations(name, is_test, order_prefix) values ('Real center', false, 'RC')", () => [], /"organizations" has 1/],
    ["books", "insert into books(title, subject, price_tiyin, is_test) values ('Real book','Math',100,false)", () => [], /"books" has 1/],
    ["book_prices (price of a real book)", "with b as (insert into books(title, subject, price_tiyin, is_test) values ('Real','Math',100,false) returning id) insert into book_prices(book_id, price_tiyin) select id, 100 from b", () => [], /"book_prices" has 1/],
    // Since 008 is_test cannot be flipped and test/real data cannot be mixed, so real data is simulated by
    // inserting a separate, consistent set of REAL rows (real organisation, owner, book, order).
    ["orders (order of a real customer)", REAL_ORDER, () => [], /"orders" has 1/],
    ["order_items (real book in an order)", REAL_ORDER, () => [], /"order_items" has 1/],
    ["memberships (real user in a real org)", REAL_MEMBER, () => [], /"memberships" has 1/],
    ["internal_roles (real staff member)", "with u as (insert into users(phone, full_name, is_test) values ('+998977777701','Real staff', false) returning id) insert into internal_roles(user_id, role) select id, 'PRINTORA_ADMIN' from u", () => [], /"internal_roles" has 1/],
    ["order_number_counters (counter of a real customer)", REAL_ORDER, () => [], /"order_number_counters" has 1/],
    ["order_status_events (status change of a real customer's order)", REAL_ORDER + "; update orders set status = 'CONFIRMED' where org_id = (select id from organizations where order_prefix = 'RO')", () => [], /"order_status_events" has 1/],
    ["audit_log (entry about a real customer)", "insert into audit_log(org_id, zone, action, entity) values (gen_random_uuid(), 'internal', 'x', 'y')", () => [], /"audit_log" has 1/],
  ];
  for (const [name, sql, params, expected] of cases) {
    it(`refuses when ${name} contains non-test data`, async () => {
      const problems = await guardAfter(sql, params(f));
      expect(problems.join("\n")).toMatch(expected);
    });
  }

  it("refuses an unknown table (new tables must be added to the guard)", async () => {
    const problems = await guardAfter("create table if not exists real_payments(id int)");
    await guardAfter("drop table real_payments");
    expect(problems.join("\n")).toMatch(/unknown table "real_payments"/);
  });

  it("refuses a database without the test marker (e.g. the main database)", async () => {
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    const db = (await c.query("select current_database() d")).rows[0].d;
    await c.query(`comment on database ${db} is null`);
    try {
      expect((await checkTestDb(c)).join("\n")).toMatch(/not marked/);
    } finally {
      await c.query(`comment on database ${db} is 'PRINTORA_TEST_DATABASE'`);
      await c.end();
    }
  });
});
