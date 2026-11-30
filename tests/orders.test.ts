/** Step 2: placing orders (D-37 price snapshot, tenant isolation, PRINTORA-on-behalf orders). */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, withContext } from "@/lib/db";
import { getOrder, internalOrderInput, listOrders, orderInput, OrderError, placeOrder } from "@/lib/services/orders";
import { bookInput, updateBook } from "@/lib/services/books";
import { expectPgError, fixtures, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterAll(async () => { await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });

describe("customer places an order", () => {
  it("creates order + lines with prices from the database; total = sum of lines", async () => {
    const r = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 3 }], note: "Tezroq" }));
    expect(r.totalTiyin).toBe(3 * 3500000);
    const o = await getOrder(A(), r.id);
    expect(o).toMatchObject({ status: "NEW", placedVia: "WORKSPACE", note: "Tezroq", orgName: "Org A", creator: "Owner A" });
    expect(o!.items).toEqual([{ bookId: f.book1, title: "Book 1", unitTiyin: 3500000, quantity: 3, totalTiyin: 10500000, paperName: null, paperSurchargeTiyin: 0, formatCode: null, formatPct: null, coverName: null, coverTiyin: 0, listUnitTiyin: null }]); // 026: no paper types yet → no paper
    const a = await withContext(I(), (db) => db.query("select action, org_id from audit_log where entity_id = $1", [r.id]));
    expect(a.rows).toEqual([{ action: "order.create", org_id: f.orgA }]);
  });

  it("a later catalogue price change does not change the placed order (D-37)", async () => {
    const r = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }));
    await updateBook(I(), f.book1, bookInput.parse({ title: "Book 1", subject: "English", price: "99000" }));
    const o = await getOrder(A(), r.id);
    expect(o!.totalTiyin).toBe(7000000);
    expect(o!.items[0].unitTiyin).toBe(3500000);
  });

  it("hidden or unknown books are refused", async () => {
    await expect(placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book2, quantity: 1 }] }))).rejects.toBeInstanceOf(OrderError);
    await expect(placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: "00000000-0000-0000-0000-000000000000", quantity: 1 }] }))).rejects.toBeInstanceOf(OrderError);
  });

  it("input validation: empty, duplicate book, zero or too large quantity", () => {
    expect(orderInput.safeParse({ items: [] }).success).toBe(false);
    expect(orderInput.safeParse({ items: [{ bookId: f.book1, quantity: 1 }, { bookId: f.book1, quantity: 2 }] }).success).toBe(false);
    expect(orderInput.safeParse({ items: [{ bookId: f.book1, quantity: 0 }] }).success).toBe(false);
    expect(orderInput.safeParse({ items: [{ bookId: f.book1, quantity: 10001 }] }).success).toBe(false);
    expect(orderInput.safeParse({ items: [{ bookId: f.book1, quantity: 1.5 }] }).success).toBe(false);
  });

  it("a customer cannot place an order for another organisation", async () => {
    await expect(placeOrder(A(), f.orgB, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).rejects.toThrow(/active organisation/);
    // even bypassing the service guard, RLS refuses the insert
    await expectPgError(withContext(A(), (db) => db.query("insert into orders(org_id) values ($1)", [f.orgB])), PG.rls);
  });
});

describe("PRINTORA places an order on behalf of a customer", () => {
  it("order belongs to the customer, marked PRINTORA, visible to that customer only", async () => {
    const input = internalOrderInput.parse({ orgId: f.orgB, items: [{ bookId: f.book1, quantity: 10 }] });
    const { orgId, ...rest } = input;
    const r = await placeOrder(I(), orgId, rest);
    const B = { zone: "workspace" as const, orgId: f.orgB, userId: f.userB };
    const o = await getOrder(B, r.id);
    expect(o).toMatchObject({ placedVia: "PRINTORA", orgName: "Org B", totalTiyin: 35000000 });
    expect(o!.creator).toBeNull(); // staff identity is not exposed to the customer
    expect(await getOrder(A(), r.id)).toBeNull();
    expect((await listOrders(A())).map((x) => x.id)).not.toContain(r.id);
  });

  it("suspended customers cannot receive orders", async () => {
    await withContext(I(), (db) => db.query("update organizations set status = 'SUSPENDED' where id = $1", [f.orgB]));
    await expect(placeOrder(I(), f.orgB, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).rejects.toBeInstanceOf(OrderError);
  });

  it("a customer user id in the internal zone cannot place orders for others (K-02)", async () => {
    await expect(placeOrder({ zone: "internal", userId: f.userA }, f.orgB, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).rejects.toBeInstanceOf(OrderError);
  });
});

describe("lists", () => {
  it("customer list shows only own orders; PRINTORA list shows all", async () => {
    await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    const mine = await listOrders(A());
    expect(mine.every((o) => o.orgId === f.orgA)).toBe(true);
    expect(mine).toHaveLength(1);
    const all = await listOrders(I());
    expect(all.map((o) => o.orgName).sort()).toEqual(["Org A", "Org B"]);
  });
});

describe("database integrity", () => {
  it("order total must equal the sum of its lines (checked at commit)", async () => {
    await expectPgError(withContext(I(), async (db) => {
      const o = await db.query("insert into orders(org_id, total_tiyin, created_by, placed_via) values ($1, 999, $2, 'PRINTORA') returning id", [f.orgA, f.admin]);
      await db.query("insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,'x',100,1,100)", [o.rows[0].id, f.orgA, f.book1]);
    }), { ...PG.raised, message: /does not match lines/ });
  });
  it("an order line cannot point to another organisation's order", async () => {
    await expectPgError(withContext(I(), (db) =>
      db.query("insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,'x',100,1,100)", [f.orderB, f.orgA, f.book1]),
    ), PG.foreignKey("order_items_order_org_fk"));
  });
});
