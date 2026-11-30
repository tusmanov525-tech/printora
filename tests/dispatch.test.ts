/** 045_delivery (PO 30.11.2026): 100+ copies — PRINTORA delivers; fewer — by taxi (the customer pays); «Jo‘natildi» tells the customer. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, getOrder, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { applyDeliveryAction, deliveryAction, DeliveryError, listDeliveries } from "@/lib/services/delivery";
import { getSiteSettings, publicSite, saveSiteSettings, siteInput } from "@/lib/services/landing";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: string | number; text: string }[];
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  await c.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, $2, 501)", [f.userA, f.orgA]);
  await c.query("update site_settings set delivery_free_from = 100 where id = 1");
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
async function ready(qty: number) {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]]) await changeOrderStatus(I(), id, statusInput.parse({ from, to }));
  return id;
}

describe("delivery method and dispatch", () => {
  it("the method is set by copies: 100 and more — Printora, fewer — taxi; the Owner moves the line", async () => {
    const { id: small } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 99 }] }));
    const { id: big } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 100 }] }));
    expect((await getOrder(A(), small))!.deliveryMethod).toBe("TAXI");
    expect((await getOrder(A(), big))!.deliveryMethod).toBe("PRINTORA");
    const cur = await getSiteSettings(I());
    await saveSiteSettings(I(), siteInput.parse({ ...Object.fromEntries(Object.entries(cur).map(([k, v]) => [k, v ?? ""])), deliveryFreeFrom: "50" }));
    expect((await publicSite()).deliveryFreeFrom).toBe(50);
    const { id: mid } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 60 }] }));
    expect((await getOrder(A(), mid))!.deliveryMethod).toBe("PRINTORA");
  });

  it("taxi: driver's phone and car → the customer gets a Telegram message and sees it on the order; then handed over", async () => {
    const id = await ready(5);
    expect((await listDeliveries(I())).find((r) => r.id === id)).toMatchObject({ method: "TAXI", copies: 5, dispatch: null });
    await applyDeliveryAction(I(), deliveryAction.parse({ action: "dispatch", orderId: id, taxiPhone: "90 123 45 67", taxiCar: "50 A 123 BC" }));
    const msg = sent.find((m) => String(m.chat_id) === "501");
    expect(msg?.text).toContain("taksi bilan yo‘lga chiqdi");
    expect(msg?.text).toContain("+998 90 123 45 67");
    expect(msg?.text).toContain("50 A 123 BC");
    const o = (await getOrder(A(), id))!;
    expect(o.dispatch).toMatchObject({ taxiPhone: "+998901234567", taxiCar: "50 A 123 BC", courier: null });
    await changeOrderStatus(I(), id, statusInput.parse({ from: "READY", to: "DELIVERED", note: "Taksi haydovchisi topshirdi" }));
    expect((await listDeliveries(I())).some((r) => r.id === id)).toBe(false);
    await expect(applyDeliveryAction(I(), deliveryAction.parse({ action: "setMethod", orderId: id, method: "PRINTORA" }))).rejects.toBeInstanceOf(DeliveryError);
  });

  it("Printora: a staff member is chosen; only a ready order is sent; switching the method clears the dispatch", async () => {
    const id = await ready(120);
    await expect(applyDeliveryAction(I(), deliveryAction.parse({ action: "dispatch", orderId: id }))).rejects.toThrow("Kim olib borishini");
    await expect(applyDeliveryAction(I(), deliveryAction.parse({ action: "dispatch", orderId: id, courierId: f.userA }))).rejects.toThrow("PRINTORA xodimi emas");
    await applyDeliveryAction(I(), deliveryAction.parse({ action: "dispatch", orderId: id, courierId: f.admin }));
    expect((await getOrder(A(), id))!.dispatch).toMatchObject({ courier: "Admin", taxiPhone: null });
    expect(sent.find((m) => String(m.chat_id) === "501")?.text).toContain("Olib boruvchi: Admin");
    await applyDeliveryAction(I(), deliveryAction.parse({ action: "setMethod", orderId: id, method: "TAXI" }));
    expect((await getOrder(A(), id))!).toMatchObject({ deliveryMethod: "TAXI", dispatch: null });
    const { id: fresh } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }));
    await expect(applyDeliveryAction(I(), deliveryAction.parse({ action: "dispatch", orderId: fresh, taxiPhone: "+998901234567" }))).rejects.toThrow("Tayyor");
  });

  it("customers cannot send or change it, not even in the database; a wrong phone is refused", async () => {
    const id = await ready(3);
    await expect(applyDeliveryAction(A() as never, deliveryAction.parse({ action: "setMethod", orderId: id, method: "PRINTORA" }))).rejects.toBeInstanceOf(DeliveryError);
    const r = await withContext(A(), (db) => db.query("update orders set delivery_method = 'PRINTORA' where id = $1", [id]).catch(() => ({ rowCount: 0 })));
    expect(r.rowCount).toBe(0);
    expect(deliveryAction.safeParse({ action: "dispatch", orderId: id, taxiPhone: "12" }).success).toBe(false);
    await expect(withContext(I(), (db) => db.query("update orders set dispatched_at = now() where id = $1", [id]))).rejects.toThrow(/orders_dispatch_complete/);
  });
});
