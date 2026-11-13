/**
 * 012_order_receipt — PO 13.11.2026: the customer confirms in their cabinet that the books arrived, or PRINTORA
 * staff confirm with a note how they know. DELIVERED never without such a record; the record never changes.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, confirmReceipt, getOrder, OrderError, orderInput, placeOrder, receiptInput, statusInput, type OrderStatus } from "@/lib/services/orders";
import { appUrl, expectPgError, fixtures, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const err = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof OrderError ? e.code : String(e)));
const move = (id: string, from: OrderStatus, to: OrderStatus, note?: string) => changeOrderStatus(I(), id, statusInput.parse({ from, to, note }));
async function orderAt(status: "NEW" | "CONFIRMED" | "PRINTING" | "READY") {
  const id = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).id;
  const path = ["NEW", "CONFIRMED", "PRINTING", "READY"] as const;
  for (let i = 1; i <= path.indexOf(status); i++) await move(id, path[i - 1], path[i]);
  return id;
}
const receive = (ctx: ReturnType<typeof A>, id: string, name = "Ali Valiyev", note?: string) => confirmReceipt(ctx, id, receiptInput.parse({ name, note }));

describe("customer confirms receipt (PO 13.11.2026, option b)", () => {
  it("a READY order becomes DELIVERED; who received it is kept; the history names the customer", async () => {
    const id = await orderAt("READY");
    expect(await receive(A(), id, "Ali Valiyev", "Hammasi joyida")).toEqual({ status: "DELIVERED" });
    const o = (await getOrder(I(), id))!;
    expect(o.status).toBe("DELIVERED");
    expect(o.receipt).toMatchObject({ via: "CUSTOMER", name: "Ali Valiyev", note: "Hammasi joyida", by: "Owner A" });
    expect(o.history.at(-1)).toMatchObject({ from: "READY", to: "DELIVERED", by: "Owner A" });
    expect((await getOrder(A(), id))!.receipt).toMatchObject({ via: "CUSTOMER", name: "Ali Valiyev", by: null });
  });

  it("only READY orders, only the own organisation's", async () => {
    const early = await orderAt("PRINTING");
    expect(await err(receive(A(), early))).toBe("status_conflict");
    const id = await orderAt("READY");
    expect(await err(receive(B(), id))).toBe("not_found"); // another customer
    expect(await err(confirmReceipt(I(), id, receiptInput.parse({ name: "Admin" })))).toBe("status_not_allowed");
    await receive(A(), id);
    expect(await err(receive(A(), id))).toBe("status_conflict"); // already delivered
  });

  it("the database function refuses another organisation's order even when called directly", async () => {
    const id = await orderAt("READY");
    await expect(withContext(B(), (db) => db.query("select confirm_order_received($1, 'Begona', null)", [id]))).rejects.toMatchObject({ code: PG.raised.code });
    expect((await getOrder(I(), id))!.status).toBe("READY");
  });

  it("a customer still cannot update orders directly", async () => {
    const id = await orderAt("READY");
    const r = await withContext(A(), (db) => db.query("update orders set status = 'DELIVERED', received_via = 'CUSTOMER', received_name = 'Men' where id = $1", [id]));
    expect(r.rowCount).toBe(0);
  });
});

describe("staff confirm and the database rules", () => {
  it("staff confirm with a note; the customer does not see the staff note or name", async () => {
    const id = await orderAt("READY");
    await move(id, "READY", "DELIVERED", "Mijoz telefonda tasdiqladi");
    expect((await getOrder(I(), id))!.receipt).toMatchObject({ via: "STAFF", note: "Mijoz telefonda tasdiqladi", by: "Admin" });
    expect((await getOrder(A(), id))!.receipt).toMatchObject({ via: "STAFF", note: null, by: null });
  });

  it("the database refuses DELIVERED without a receipt record, and a record never changes", async () => {
    const id = await orderAt("READY");
    const c = new pg.Client({ connectionString: appUrl() });
    await c.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.zone','internal',true), set_config('app.user_id',$1,true)", [f.admin]);
      await expectPgError(c.query("update orders set status = 'DELIVERED' where id = $1", [id]), PG.raised);
      await c.query("rollback");
      await c.query("begin");
      await c.query("select set_config('app.zone','internal',true), set_config('app.user_id',$1,true)", [f.admin]);
      // staff cannot pretend the customer confirmed
      await expectPgError(c.query("update orders set status = 'DELIVERED', received_via = 'CUSTOMER', received_name = 'Soxta' where id = $1", [id]), PG.raised);
      await c.query("rollback");
    } finally { await c.end(); }
    await move(id, "READY", "DELIVERED", "Mijoz telefonda tasdiqladi");
    await expectPgError(withContext(I(), (db) => db.query("update orders set received_note = 'boshqa' where id = $1", [id])), PG.raised);
  });

  it("receipt name must be at least 2 characters", () => {
    expect(receiptInput.safeParse({ name: "A" }).success).toBe(false);
    expect(receiptInput.safeParse({ name: "Ali" }).success).toBe(true);
  });
});
