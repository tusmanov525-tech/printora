/**
 * PO decision 2026-11-09: local test mode (PRINTORA_LOCAL_TEST_MODE) and strict separation of test and
 * real data. Server: src/lib/testMode.ts, src/instrumentation.ts; database: 008_test_data_separation.sql.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { NextRequest } from "next/server";
import { closePool, withContext } from "@/lib/db";
import { createSession } from "@/lib/auth/session";
import { assertSafeStartup, localTestMode, startupProblems } from "@/lib/testMode";
import { register } from "@/instrumentation";
import { bookInput, createBook } from "@/lib/services/books";
import { customerInput, registerCustomer, TestDataMixError } from "@/lib/services/customers";
import { orderInput, OrderError, placeOrder } from "@/lib/services/orders";
import { POST as customersRoute } from "@/app/api/v1/internal/customers/route";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); }); // leave no real rows behind (verify guard)
const I = () => ({ zone: "internal" as const, userId: f.admin });
const testMode = () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); vi.stubEnv("NODE_ENV", "development"); };
const normalMode = () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", ""); vi.stubEnv("NODE_ENV", "development"); };
const prodWithFlag = () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); vi.stubEnv("NODE_ENV", "production"); };
const errCode = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof OrderError ? e.code : e instanceof TestDataMixError ? "test_data_mix" : String(e)));
async function owner<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('app.zone','internal',true)");
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) { await c.query("rollback").catch(() => undefined); throw e; } finally { await c.end(); }
}
const flags = (sql: string, id: string) => withContext(I(), (db) => db.query(sql, [id])).then((r) => r.rows[0]);
const reg = (orgName: string, phone: string, orderPrefix: string) =>
  registerCustomer(I(), customerInput.parse({ orgName, ownerName: "Mas'ul shaxs", ownerPhone: phone, orderPrefix }));
async function apiRegister(body: Record<string, unknown>) {
  const { token } = await createSession(f.admin);
  const req = new NextRequest("http://localhost:3000/api/v1/internal/customers", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3000", origin: "http://localhost:3000", cookie: `printora_session=${token}` },
    body: JSON.stringify(body),
  });
  const res = await customersRoute(req);
  return { status: res.status, body: await res.json() };
}
/** A real organisation with a real owner and a real book, created by the owner role (outside test mode). */
async function realWorld() {
  return owner(async (c) => {
    const org = (await c.query("insert into organizations(name, is_test, order_prefix) values ('Real org', false, 'RO') returning id")).rows[0].id as string;
    const user = (await c.query("insert into users(phone, full_name, is_test) values ('+998977700001', 'Real owner', false) returning id")).rows[0].id as string;
    await c.query("insert into memberships(user_id, org_id, role) values ($1, $2, 'OWNER')", [user, org]);
    const book = (await c.query("insert into books(title, subject, price_tiyin, is_test) values ('Real book', 'Math', 100000, false) returning id")).rows[0].id as string;
    return { org, user, book };
  });
}

describe("the switch is server-side and works only outside production", () => {
  it("localTestMode(): exactly \"1\" and NODE_ENV not production", () => {
    expect(localTestMode({ PRINTORA_LOCAL_TEST_MODE: "1", NODE_ENV: "development" })).toBe(true);
    expect(localTestMode({ PRINTORA_LOCAL_TEST_MODE: "1", NODE_ENV: "test" })).toBe(true);
    expect(localTestMode({ PRINTORA_LOCAL_TEST_MODE: "1", NODE_ENV: "production" })).toBe(false);
    for (const v of [undefined, "", "0", "true", "yes", "on"]) {
      expect(localTestMode({ PRINTORA_LOCAL_TEST_MODE: v, NODE_ENV: "development" })).toBe(false);
    }
  });

  it("production with the setting switched on: the server refuses to start", async () => {
    for (const v of ["1", "true", "yes"]) {
      expect(startupProblems({ PRINTORA_LOCAL_TEST_MODE: v, NODE_ENV: "production" })).toHaveLength(1);
      expect(() => assertSafeStartup({ PRINTORA_LOCAL_TEST_MODE: v, NODE_ENV: "production" })).toThrow(/refusing to start/);
    }
    for (const v of [undefined, "", "0"]) expect(startupProblems({ PRINTORA_LOCAL_TEST_MODE: v, NODE_ENV: "production" })).toEqual([]);
    expect(startupProblems({ PRINTORA_LOCAL_TEST_MODE: "1", NODE_ENV: "development" })).toEqual([]);
    prodWithFlag();
    vi.stubEnv("NEXT_RUNTIME", "nodejs"); // Next.js sets this; the checks run in the Node.js runtime only
    await expect(register()).rejects.toThrow(/refusing to start/); // the real Next.js startup hook
    normalMode();
    await expect(register()).resolves.toBeUndefined();
  });
});

describe("is_test of organisations, owners and books created through the interface", () => {
  it("local test mode: organisation, its new owner and a new book are TEST data", async () => {
    testMode();
    const org = await reg("Sinov markaz", "93 500 00 01", "SM");
    expect(await flags("select o.is_test org, u.is_test owner from organizations o join memberships m on m.org_id = o.id join users u on u.id = m.user_id where o.id = $1", org))
      .toEqual({ org: true, owner: true });
    const book = await createBook(I(), bookInput.parse({ title: "Sinov kitob", subject: "Math", price: "1000" }));
    expect(await flags("select is_test from books where id = $1", book)).toEqual({ is_test: true });
  });

  it("normal local mode: is_test = false", async () => {
    normalMode();
    const org = await reg("Oddiy markaz", "93 500 00 02", "OM");
    expect(await flags("select o.is_test org, u.is_test owner from organizations o join memberships m on m.org_id = o.id join users u on u.id = m.user_id where o.id = $1", org))
      .toEqual({ org: false, owner: false });
    const book = await createBook(I(), bookInput.parse({ title: "Oddiy kitob", subject: "Math", price: "1000" }));
    expect(await flags("select is_test from books where id = $1", book)).toEqual({ is_test: false });
  });

  it("production: test mode does not work even if the setting is on (is_test = false)", async () => {
    prodWithFlag();
    expect(localTestMode()).toBe(false);
    const org = await reg("Prod markaz", "93 500 00 03", "PM");
    expect(await flags("select is_test from organizations where id = $1", org)).toEqual({ is_test: false });
  });
});

describe("a request cannot choose is_test", () => {
  it("normal mode: is_test / isTest = true in the API body is ignored", async () => {
    normalMode();
    const r = await apiRegister({ orgName: "Soxta sinov", ownerName: "Mas'ul", ownerPhone: "93 500 00 04", orderPrefix: "ST", is_test: true, isTest: true });
    expect(r.status).toBe(201);
    expect(await flags("select is_test from organizations where id = $1", r.body.id)).toEqual({ is_test: false });
  });

  it("test mode: is_test / isTest = false in the API body is ignored", async () => {
    testMode();
    const r = await apiRegister({ orgName: "Soxta haqiqiy", ownerName: "Mas'ul", ownerPhone: "93 500 00 05", orderPrefix: "SH", is_test: false, isTest: false });
    expect(r.status).toBe(201);
    expect(await flags("select is_test from organizations where id = $1", r.body.id)).toEqual({ is_test: true });
  });

  it("the validated input has no is_test field at all", () => {
    const parsed = customerInput.parse({ orgName: "X markaz", ownerName: "Mas'ul", ownerPhone: "93 500 00 06", orderPrefix: "XM", is_test: true, isTest: true });
    expect(Object.keys(parsed).sort()).toEqual(["address", "orderPrefix", "orgName", "ownerName", "ownerPhone"]);
  });
});

describe("test and real data never mix — service", () => {
  it("normal mode: a TEST account's phone cannot own a real organisation (409 test_data_mix)", async () => {
    normalMode();
    expect(await errCode(reg("Haqiqiy markaz", "90 000 00 11", "HM"))).toBe("test_data_mix"); // fixture owner A is test
    const r = await apiRegister({ orgName: "Haqiqiy markaz", ownerName: "Mas'ul", ownerPhone: "90 000 00 11", orderPrefix: "HM" });
    expect([r.status, r.body.error.code]).toEqual([409, "test_data_mix"]);
    expect(await withContext(I(), (db) => db.query("select count(*)::int n from organizations where order_prefix = 'HM'")).then((x) => x.rows[0].n)).toBe(0);
  });

  it("test mode: a REAL account's phone cannot own a test organisation", async () => {
    await realWorld();
    testMode();
    expect(await errCode(reg("Sinov markaz 2", "97 770 00 01", "SN"))).toBe("test_data_mix");
  });

  it("orders: test organisations order only test books, real ones only real books; a test account cannot order for a real organisation", async () => {
    const real = await realWorld();
    const A = { zone: "workspace" as const, orgId: f.orgA, userId: f.userA };
    const R = { zone: "workspace" as const, orgId: real.org, userId: real.user };
    const items = (bookId: string) => orderInput.parse({ items: [{ bookId, quantity: 1 }] });
    expect(await errCode(placeOrder(A, f.orgA, items(real.book)))).toBe("book_unavailable");
    expect(await errCode(placeOrder(R, real.org, items(f.book1)))).toBe("book_unavailable");
    expect(await errCode(placeOrder(I(), real.org, items(real.book)))).toBe("test_data_mix"); // test staff account
    expect((await placeOrder(R, real.org, items(real.book))).code).toBe("RO-000001");
    expect((await placeOrder(A, f.orgA, items(f.book1))).code).toBe("OA-000001");
  });
});

describe("test and real data never mix — database (whoever runs the statement)", () => {
  it("is_test of organisations, users and books cannot be changed — not by staff, not by the owner role", async () => {
    for (const [tbl, id] of [["organizations", f.orgA], ["users", f.userA], ["books", f.book1]] as const) {
      await expectPgError(withContext(I(), (db) => db.query(`update ${tbl} set is_test = false where id = $1`, [id])), { ...PG.raised, message: /is_test cannot be changed/ });
      await expectPgError(owner((c) => c.query(`update ${tbl} set is_test = false where id = $1`, [id])), { ...PG.raised, message: /is_test cannot be changed/ });
    }
  });

  it("membership: a real user cannot join a test organisation (and vice versa)", async () => {
    const real = await realWorld();
    await expectPgError(owner((c) => c.query("insert into memberships(user_id, org_id, role) values ($1, $2, 'ADMIN')", [real.user, f.orgA])), PG.check("memberships_test_data_separation"));
    await expectPgError(owner((c) => c.query("insert into memberships(user_id, org_id, role) values ($1, $2, 'ADMIN')", [f.userA, real.org])), PG.check("memberships_test_data_separation"));
  });

  it("order line: a test organisation's order cannot contain a real book (and vice versa)", async () => {
    const real = await realWorld();
    const line = (orgId: string, bookId: string) => owner(async (c) => {
      const o = await c.query("insert into orders(org_id, total_tiyin) values ($1, 100) returning id", [orgId]);
      await c.query("insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,'x',100,1,100)", [o.rows[0].id, orgId, bookId]);
    });
    await expectPgError(line(f.orgA, real.book), PG.check("order_items_test_data_separation"));
    await expectPgError(line(real.org, f.book1), PG.check("order_items_test_data_separation"));
  });

  it("order author: a test account cannot be recorded as the author of a real organisation's order (and vice versa)", async () => {
    const real = await realWorld();
    await expectPgError(owner((c) => c.query("insert into orders(org_id, total_tiyin, created_by) values ($1, 0, $2)", [real.org, f.admin])), PG.check("orders_test_data_separation"));
    await expectPgError(owner((c) => c.query("insert into orders(org_id, total_tiyin, created_by) values ($1, 0, $2)", [f.orgA, real.user])), PG.check("orders_test_data_separation"));
  });

  it("the check sees related rows hidden by RLS: a customer cannot sneak a real book into a test order", async () => {
    const real = await realWorld();
    const A = { zone: "workspace" as const, orgId: f.orgA, userId: f.userA };
    await expectPgError(withContext(A, async (db) => {
      const o = await db.query("insert into orders(org_id, total_tiyin, created_by, placed_via) values ($1, 100000, $2, 'WORKSPACE') returning id", [f.orgA, f.userA]);
      await db.query("insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,'x',100000,1,100000)", [o.rows[0].id, f.orgA, real.book]);
    }), PG.check("order_items_test_data_separation"));
  });
});
