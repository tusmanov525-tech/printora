/** D-66 / Q-50: per-organisation order numbers with a prefix (PO decisions 2026-11-09). Rules: db/migrations/007_order_numbers.sql. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { NextRequest } from "next/server";
import { closePool, withContext } from "@/lib/db";
import { createSession } from "@/lib/auth/session";
import { orderCode } from "@/lib/orderNumber";
import { customerInput, PrefixTakenError, registerCustomer } from "@/lib/services/customers";
import { getOrder, listOrders, orderInput, placeOrder } from "@/lib/services/orders";
import { POST as customersRoute } from "@/app/api/v1/internal/customers/route";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
// fixtures are TEST data, so registrations here run in local test mode (independent of the developer's .env)
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const one = () => orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] });
async function owner<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
const reg = (orgName: string, phone: string, orderPrefix: string) =>
  registerCustomer(I(), customerInput.parse({ orgName, ownerName: "Mas'ul", ownerPhone: phone, orderPrefix }));

describe("D-66: displayed order number", () => {
  it("prefix + 6-digit per-organisation number, never truncated", () => {
    expect(orderCode("TMA", 1)).toBe("TMA-000001");
    expect(orderCode("AB", 123456)).toBe("AB-123456");
    expect(orderCode("ABCD", 1234567)).toBe("ABCD-1234567");
  });
});

describe("Q-50: prefix is given at registration — 2–4 capital Latin letters, unique, never changed", () => {
  it("validation: upper-cases input; refuses wrong length, digits, non-Latin letters, empty", () => {
    const base = { orgName: "Markaz", ownerName: "Mas'ul", ownerPhone: "93 000 00 01" };
    expect(customerInput.parse({ ...base, orderPrefix: " tma " }).orderPrefix).toBe("TMA");
    for (const p of ["AB", "ABC", "ABCD"]) expect(customerInput.safeParse({ ...base, orderPrefix: p }).success).toBe(true);
    for (const p of ["", "A", "ABCDE", "A1", "A-B", "ТМА", "ŞAM", "A B"]) {
      expect([p, customerInput.safeParse({ ...base, orderPrefix: p }).success]).toEqual([p, false]);
    }
    expect(customerInput.safeParse(base).success).toBe(false); // mandatory (PO 2026-11-09, item 4)
  });

  it("registration stores the prefix; the same prefix for a second organisation is refused", async () => {
    const id = await reg("Yangi markaz", "93 111 22 33", "ym");
    const r = await withContext(I(), (db) => db.query("select order_prefix from organizations where id = $1", [id]));
    expect(r.rows[0].order_prefix).toBe("YM");
    await expect(reg("Boshqa markaz", "93 111 22 34", "YM")).rejects.toBeInstanceOf(PrefixTakenError);
    await expect(reg("Uchinchi markaz", "93 111 22 35", "OA")).rejects.toBeInstanceOf(PrefixTakenError); // fixture org A
    const n = await withContext(I(), (db) => db.query("select count(*)::int n from organizations where name in ('Boshqa markaz','Uchinchi markaz')"));
    expect(n.rows[0].n).toBe(0); // nothing half-created
  });

  it("API: duplicate prefix → 409 prefix_taken on the orderPrefix field", async () => {
    const { token } = await createSession(f.admin);
    const req = new NextRequest("http://localhost:3000/api/v1/internal/customers", {
      method: "POST",
      headers: { "content-type": "application/json", host: "localhost:3000", origin: "http://localhost:3000", cookie: `printora_session=${token}` },
      body: JSON.stringify({ orgName: "Nusxa markaz", ownerName: "Mas'ul", ownerPhone: "93 222 33 44", orderPrefix: "ob" }),
    });
    const res = await customersRoute(req);
    const body = await res.json();
    expect([res.status, body.error.code, Object.keys(body.error.details)]).toEqual([409, "prefix_taken", ["orderPrefix"]]);
  });

  it("database: prefix is required, must match the format and be unique", async () => {
    await owner(async (c) => {
      await expectPgError(c.query("insert into organizations(name, is_test) values ('No prefix', true)"), { code: "23502" });
      await expectPgError(c.query("insert into organizations(name, is_test, order_prefix) values ('Lower', true, 'ab')"), PG.check("organizations_order_prefix_format"));
      await expectPgError(c.query("insert into organizations(name, is_test, order_prefix) values ('Long', true, 'ABCDE')"), PG.check("organizations_order_prefix_format"));
      await expectPgError(c.query("insert into organizations(name, is_test, order_prefix) values ('Dup', true, 'OA')"), { code: "23505", constraint: "organizations_order_prefix_uniq" });
    });
  });

  it("database: the prefix can never be changed — not by staff, not even by the owner role", async () => {
    await expectPgError(withContext(I(), (db) => db.query("update organizations set order_prefix = 'ZZ' where id = $1", [f.orgA])), { ...PG.raised, message: /cannot be changed/ });
    await owner(async (c) => {
      await expectPgError(c.query("update organizations set order_prefix = 'ZZ' where id = $1", [f.orgA]), { ...PG.raised, message: /cannot be changed/ });
    });
    // other fields of the organisation can still be edited by staff
    expect((await withContext(I(), (db) => db.query("update organizations set address = 'Yangi manzil' where id = $1", [f.orgA]))).rowCount).toBe(1);
  });
});

describe("D-66: numbers are sequential per organisation", () => {
  it("each organisation counts from 1 on its own (A-000001 and B-000001 can coexist)", async () => {
    expect((await placeOrder(A(), f.orgA, one())).code).toBe("OA-000001");
    expect((await placeOrder(A(), f.orgA, one())).code).toBe("OA-000002");
    expect((await placeOrder(B(), f.orgB, one())).code).toBe("OB-000002"); // OB-000001 is the fixture order
    expect((await placeOrder(I(), f.orgA, one())).code).toBe("OA-000003"); // PRINTORA on behalf of A uses A's sequence
    const mine = await listOrders(A());
    expect(mine.map((o) => o.code).sort()).toEqual(["OA-000001", "OA-000002", "OA-000003"]);
  });

  it("parallel orders of one organisation get distinct consecutive numbers", async () => {
    const r = await Promise.all(Array.from({ length: 10 }, () => placeOrder(A(), f.orgA, one())));
    expect(r.map((x) => x.orgNumber).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("the caller cannot choose a number; nobody in the app can change it", async () => {
    const r = await withContext(I(), async (db) => {
      const o = await db.query("insert into orders(org_id, total_tiyin, created_by, placed_via, org_number) values ($1, 3500000, $2, 'PRINTORA', 999) returning id, org_number", [f.orgA, f.admin]);
      await db.query("insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,'Book 1',3500000,1,3500000)", [o.rows[0].id, f.orgA, f.book1]);
      return o.rows[0];
    });
    expect(r.org_number).toBe(1);
    await expectPgError(withContext(I(), (db) => db.query("update orders set org_number = 5 where id = $1", [r.id])), PG.denied); // K-15 column rights
  });

  it("a refused or rolled-back order does not use up a number", async () => {
    // RLS refuses org A inserting an order for org B — after the trigger already ran
    await expectPgError(withContext(A(), (db) => db.query("insert into orders(org_id, created_by, placed_via) values ($1, $2, 'WORKSPACE')", [f.orgB, f.userA])), PG.rls);
    // an empty order is refused at commit (K-11)
    await expectPgError(withContext(I(), (db) => db.query("insert into orders(org_id, total_tiyin, created_by, placed_via) values ($1, 0, $2, 'PRINTORA')", [f.orgB, f.admin])), { ...PG.raised, message: /has no lines/ });
    expect((await placeOrder(B(), f.orgB, one())).code).toBe("OB-000002");
  });

  it("K-26: an order written successfully but then ROLLED BACK returns its number to the counter", async () => {
    /** Counter value read by the owner role (the application role has no access to the counter table). */
    const counter = (orgId: string) => owner(async (c) => {
      await c.query("begin");
      await c.query("select set_config('app.zone','internal',true)");
      const r = await c.query("select last_number from order_number_counters where org_id = $1", [orgId]);
      await c.query("rollback");
      return r.rows[0]?.last_number ?? null;
    });
    const ROLLBACK = new Error("deliberate rollback after a successful INSERT");
    /** Writes a complete, valid order (header + line), checks the number it got, then forces a rollback. */
    const writeThenRollback = (orgId: string) => withContext(I(), async (db) => {
      const o = await db.query("insert into orders(org_id, total_tiyin, created_by, placed_via) values ($1, 3500000, $2, 'PRINTORA') returning id, org_number", [orgId, f.admin]);
      await db.query("insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,'Book 1',3500000,1,3500000)", [o.rows[0].id, orgId, f.book1]);
      seen.push(o.rows[0].org_number);
      throw ROLLBACK; // withContext() rolls the whole transaction back
    });
    const seen: number[] = [];

    // 1) organisation with an existing counter (org B: fixture order OB-000001 → last_number 1)
    expect(await counter(f.orgB)).toBe(1);
    await expect(writeThenRollback(f.orgB)).rejects.toBe(ROLLBACK);
    expect(seen).toEqual([2]);                      // the INSERT succeeded and was given number 2 …
    expect(await counter(f.orgB)).toBe(1);          // … but after ROLLBACK the counter is back to 1
    expect(await withContext(I(), (db) => db.query("select count(*)::int n from orders where org_id = $1", [f.orgB])).then((r) => r.rows[0].n)).toBe(1);
    expect((await placeOrder(B(), f.orgB, one())).code).toBe("OB-000002"); // the rolled-back number is reused: no gap
    expect(await counter(f.orgB)).toBe(2);

    // 2) organisation whose first ever order is rolled back: the counter row itself is rolled back too
    expect(await counter(f.orgA)).toBeNull();
    await expect(writeThenRollback(f.orgA)).rejects.toBe(ROLLBACK);
    expect(seen).toEqual([2, 1]);
    expect(await counter(f.orgA)).toBeNull();
    expect((await placeOrder(A(), f.orgA, one())).code).toBe("OA-000001");
    expect((await placeOrder(A(), f.orgA, one())).code).toBe("OA-000002"); // no duplicate, no gap
  });

  it("the counter table is not readable or writable by the application role", async () => {
    await expectPgError(withContext(I(), (db) => db.query("select * from order_number_counters")), PG.denied);
    await expectPgError(withContext(I(), (db) => db.query("update order_number_counters set last_number = 0")), PG.denied);
  });

  it("the old global number is no longer shown or returned", async () => {
    const r = await placeOrder(A(), f.orgA, one());
    expect(Object.keys(r)).not.toContain("number");
    expect(Object.keys((await getOrder(A(), r.id))!)).not.toContain("number");
    expect(Object.keys((await listOrders(A()))[0])).not.toContain("number");
    expect((await getOrder(A(), r.id))!.code).toBe("OA-000001");
  });
});
