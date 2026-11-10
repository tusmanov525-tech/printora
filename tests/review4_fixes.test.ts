/** Tests for review №4 findings K-14, K-15 (ChatGPT, 2026-11-08). */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, withContext } from "@/lib/db";
import { orderInput, placeOrder } from "@/lib/services/orders";
import { expectPgError, fixtures, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterAll(async () => { await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });
// a raw order insert with one valid line, so only the policy decides
const rawOrder = (created_by: string | null, via: string) => async (db: import("pg").PoolClient) => {
  const o = await db.query("insert into orders(org_id, total_tiyin, created_by, placed_via) values ($1, 3500000, $2, $3) returning id", [f.orgA, created_by, via]);
  await db.query("insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,'Book 1',3500000,1,3500000)", [o.rows[0].id, f.orgA, f.book1]);
};

describe("K-14: author and channel of an order are enforced by the database", () => {
  it("customer cannot record another user as the author", async () => {
    await expectPgError(withContext(A(), rawOrder(f.userB, "WORKSPACE")), PG.rls);
    await expectPgError(withContext(A(), rawOrder(null, "WORKSPACE")), PG.rls);
  });
  it("customer cannot mark an order as placed by PRINTORA", async () => {
    await expectPgError(withContext(A(), rawOrder(f.userA, "PRINTORA")), PG.rls);
  });
  it("staff must record themselves and channel PRINTORA", async () => {
    await expectPgError(withContext(I(), rawOrder(f.admin, "WORKSPACE")), PG.rls);
    await expectPgError(withContext(I(), rawOrder(f.userA, "PRINTORA")), PG.rls);
  });
  it("the correct combinations work (customer and staff)", async () => {
    await withContext(A(), rawOrder(f.userA, "WORKSPACE"));
    await withContext(I(), rawOrder(f.admin, "PRINTORA"));
    const r = await placeOrder(I(), f.orgB, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    expect(r.code).toBe("OB-000002"); // D-66: per-organisation number (fixture order of org B is OB-000001)
  });
});

describe("K-15: staff may update only status and updated_at", () => {
  const cols: [string, string][] = [
    ["org_id", "org_id = (select id from organizations where name = 'Org B')"],
    ["created_by", "created_by = null"],
    ["placed_via", "placed_via = 'PRINTORA'"],
    ["total_tiyin", "total_tiyin = 1"],
    ["note", "note = 'x'"],
    ["number", "number = 999"],
  ];
  for (const [name, set] of cols) {
    it(`UPDATE of ${name} is refused`, async () => {
      const id = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).id;
      await expectPgError(withContext(I(), (db) => db.query(`update orders set ${set} where id = $1`, [id])), PG.denied);
    });
  }
  it("UPDATE of status and updated_at is allowed", async () => {
    const id = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).id;
    const r = await withContext(I(), (db) => db.query("update orders set status = 'CONFIRMED', updated_at = now() where id = $1", [id]));
    expect(r.rowCount).toBe(1);
  });
});
