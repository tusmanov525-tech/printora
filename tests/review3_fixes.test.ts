/** Tests for review №3 findings K-09…K-13 (ChatGPT, 2026-11-08). */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { getOrder, orderInput, placeOrder } from "@/lib/services/orders";
import { bookInput } from "@/lib/services/books";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterAll(async () => { await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });
async function owner<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
const myOrder = async () => (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }))).id;

describe("K-09: customers can read and create orders, but not change or delete them", () => {
  it("UPDATE of status or total by the customer affects 0 rows", async () => {
    const id = await myOrder();
    await withContext(A(), async (db) => {
      expect((await db.query("update orders set status = 'DELIVERED' where id = $1", [id])).rowCount).toBe(0);
    });
    // since K-15 the total column is not updatable at all
    await expectPgError(withContext(A(), (db) => db.query("update orders set total_tiyin = 1 where id = $1", [id])), PG.denied);
    expect((await getOrder(A(), id))!.status).toBe("NEW");
  });
  it("DELETE of orders and UPDATE/DELETE of lines are not permitted at all", async () => {
    const id = await myOrder();
    await expectPgError(withContext(A(), (db) => db.query("delete from orders where id = $1", [id])), PG.denied);
    await expectPgError(withContext(A(), (db) => db.query("update order_items set quantity = 1 where order_id = $1", [id])), PG.denied);
    await expectPgError(withContext(A(), (db) => db.query("delete from order_items where order_id = $1", [id])), PG.denied);
  });
  it("PRINTORA staff can update an order (status changes come in step 3), but cannot delete it", async () => {
    const id = await myOrder();
    expect((await withContext(I(), (db) => db.query("update orders set status = 'CONFIRMED' where id = $1", [id]))).rowCount).toBe(1);
    await expectPgError(withContext(I(), (db) => db.query("delete from orders where id = $1", [id])), PG.denied);
  });
});

describe("K-10: order lines cannot be moved between orders", () => {
  it("the app role has no UPDATE right on lines", async () => {
    const id = await myOrder();
    await expectPgError(withContext(I(), (db) => db.query("update order_items set quantity = 5 where order_id = $1", [id])), PG.denied);
  });
  it("even the table owner changes 0 lines (FORCE RLS, no UPDATE/DELETE policy on order_items)", async () => {
    const a1 = await myOrder();
    const a2 = await myOrder();
    const r = await owner(async (c) => {
      const u = await c.query("update order_items set order_id = $1 where order_id = $2", [a2, a1]);
      const d = await c.query("delete from order_items where order_id = $1", [a1]);
      return [u.rowCount, d.rowCount];
    });
    expect(r).toEqual([0, 0]);
  });
});

describe("K-11: an order must have at least one line and a matching total", () => {
  it("an empty order (total 0, no lines) is refused at commit — for customers and staff", async () => {
    // valid author/channel (K-14), so only the "no lines" rule decides
    await expectPgError(withContext(I(), (db) => db.query("insert into orders(org_id, total_tiyin, created_by, placed_via) values ($1, 0, $2, 'PRINTORA')", [f.orgA, f.admin])), { ...PG.raised, message: /has no lines/ });
    await expectPgError(withContext(A(), (db) => db.query("insert into orders(org_id, total_tiyin, created_by, placed_via) values ($1, 0, $2, 'WORKSPACE')", [f.orgA, f.userA])), { ...PG.raised, message: /has no lines/ });
  });
  it("staff cannot change an order total away from the sum of its lines", async () => {
    const id = await myOrder();
    await expectPgError(withContext(I(), (db) => db.query("update orders set total_tiyin = 0 where id = $1", [id])), PG.denied); // since K-15 refused even earlier
  });
});

describe("K-12: money limits keep values exact in JavaScript", () => {
  it("prices above 100 000 000 so'm are refused by validation and by the database", async () => {
    expect(bookInput.safeParse({ title: "Big", subject: "Math", price: "100000001" }).success).toBe(false);
    expect(bookInput.safeParse({ title: "Ok", subject: "Math", price: "100000000" }).success).toBe(true);
    await expectPgError(withContext(I(), (db) => db.query("update books set price_tiyin = 10000000001 where id = $1", [f.book1])), PG.check("books_price_cap"));
  });
  it("the largest possible order (50 lines × 10 000 × max price) stays below Number.MAX_SAFE_INTEGER", () => {
    expect(50 * 10000 * 10_000_000_000).toBeLessThan(Number.MAX_SAFE_INTEGER);
  });
});

describe("K-13: a price change and an order for the same book do not interleave", () => {
  it("an order placed while a price change is in progress gets the new price", async () => {
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    await c.query("begin");
    await c.query("select set_config('app.zone','internal',true)");
    await c.query("select pg_advisory_xact_lock(hashtextextended('book:' || $1::text, 0))", [f.book1]);
    await c.query("update books set price_tiyin = 4000000 where id = $1", [f.book1]);
    // the order starts while the price change is not yet committed
    const pending = placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    await new Promise((r) => setTimeout(r, 300));
    await c.query("commit");
    await c.end();
    const r = await pending;
    expect((await getOrder(A(), r.id))!.items[0].unitTiyin).toBe(4000000);
  });
});
