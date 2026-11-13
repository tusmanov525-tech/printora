/**
 * 011_order_delivery — delivery details in their own fields (PO 10.11.2026, 13.11.2026 option b):
 * all three or none; after placing only PRINTORA staff change them, with a reason, never after
 * DELIVERED/CANCELLED; every change is kept; the history (with its reason) is internal.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeDelivery, changeOrderStatus, deliveryChangeInput, getOrder, OrderError, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { appUrl, expectPgError, fixtures, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("ALLOW_UNVERIFIED_DELIVERY", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const D = { name: "Ali Valiyev", phone: "901234567", address: "Toshkent, Chilonzor 5" };
const err = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof OrderError ? e.code : String(e)));
const place = async () => (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }], delivery: D }))).id;
const change = (id: string, x: Partial<typeof D> & { reason: string }) => changeDelivery(I(), id, deliveryChangeInput.parse({ ...D, ...x }));

describe("delivery details (011)", () => {
  it("staff change them with a reason; the change and the reason are kept", async () => {
    const id = await place();
    await change(id, { address: "Toshkent, Yunusobod 4", reason: "Mijoz telefonda yangi manzil aytdi" });
    const o = (await getOrder(I(), id))!;
    expect(o.delivery!.address).toBe("Toshkent, Yunusobod 4");
    expect(o.deliveryHistory).toHaveLength(1);
    expect(o.deliveryHistory[0]).toMatchObject({
      before: { address: "Toshkent, Chilonzor 5" }, after: { address: "Toshkent, Yunusobod 4" }, reason: "Mijoz telefonda yangi manzil aytdi", by: "Admin",
    });
  });

  it("customers see the current details but never the history (internal reason)", async () => {
    const id = await place();
    await change(id, { name: "Vali Aliyev", reason: "Boshqa odam qabul qiladi" });
    const o = (await getOrder(A(), id))!;
    expect(o.delivery!.name).toBe("Vali Aliyev");
    expect(o.deliveryHistory).toEqual([]);
    const rows = await withContext(A(), (db) => db.query("select * from order_delivery_events"));
    expect(rows.rowCount).toBe(0); // RLS
  });

  it("a customer cannot change them (no UPDATE on orders for customers)", async () => {
    const id = await place();
    const r = await withContext(A(), async (db) => {
      await db.query("select set_config('app.delivery_reason', 'o‘zim', true)");
      return db.query("update orders set delivery_address = 'Boshqa manzil 1' where id = $1", [id]);
    });
    expect(r.rowCount).toBe(0);
    expect((await getOrder(A(), id))!.delivery!.address).toBe(D.address);
    expect(await err(changeDelivery(A(), id, deliveryChangeInput.parse({ ...D, reason: "test" })))).toBe("status_not_allowed");
  });

  it("the database refuses a change without a reason, whoever runs it", async () => {
    const id = await place();
    const c = new pg.Client({ connectionString: appUrl() });
    await c.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.zone','internal',true), set_config('app.user_id',$1,true)", [f.admin]);
      await expectPgError(c.query("update orders set delivery_address = 'Boshqa manzil 1' where id = $1", [id]), PG.raised);
    } finally { await c.query("rollback").catch(() => undefined); await c.end(); }
  });

  it("refuses after DELIVERED or CANCELLED, and a change that changes nothing", async () => {
    const id = await place();
    expect(await err(change(id, { reason: "hech narsa" }))).toBe("delivery_unchanged");
    for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"], ["READY", "DELIVERED"]] as const) {
      await changeOrderStatus(I(), id, statusInput.parse({ from, to, note: to === "DELIVERED" ? "Mijoz telefonda tasdiqladi" : undefined }));
    }
    expect(await err(change(id, { address: "Toshkent, Sergeli 2", reason: "kech qoldi" }))).toBe("delivery_final");
    const c2 = await place();
    await changeOrderStatus(I(), c2, statusInput.parse({ from: "NEW", to: "CANCELLED", note: "test" }));
    expect(await err(change(c2, { address: "Toshkent, Sergeli 2", reason: "kech qoldi" }))).toBe("delivery_final");
  });

  it("all three fields or none (database check); orders without them still work", async () => {
    const id = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).id;
    expect((await getOrder(A(), id))!.delivery).toBeNull();
    await expectPgError(
      withContext(A(), (db) => db.query(
        "insert into orders(org_id, total_tiyin, created_by, placed_via, delivery_name) values ($1, 0, $2, 'WORKSPACE', 'Faqat ism')", [f.orgA, f.userA])),
      PG.check("orders_delivery_complete"),
    );
  });

  it("the reason must have at least 3 characters", () => {
    expect(deliveryChangeInput.safeParse({ ...D, reason: "ab" }).success).toBe(false);
    expect(deliveryChangeInput.safeParse({ ...D, reason: "abc" }).success).toBe(true);
  });
});
