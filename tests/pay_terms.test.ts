/** 048_pay_terms (PO 30.11.2026): «Tez to‘lov» keeps the price, «Nasiya» costs more; a late fast payment moves to the nasiya price («A variant»). */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, creditUnit, getOrder, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { listDebts, paymentInput, recordPayment } from "@/lib/services/payments";
import { runLatePayReprice } from "@/lib/services/payTerms";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: string | number; text: string }[];
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  await c.query(sql, args);
  await c.query("commit"); await c.end();
}
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  await asMigrator("update site_settings set credit_markup_pct = 8, fast_pay_days = 7 where id = 1");
  await asMigrator("update organizations set allow_credit = true where id = $1", [f.orgA]); // 050: a trusted customer
  await asMigrator("insert into telegram_links(user_id, org_id, chat_id) values ($1, $2, 501)", [f.userA, f.orgA]);
});
afterEach(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); await asMigrator("update site_settings set credit_markup_pct = 0, fast_pay_days = 7 where id = 1"); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const order = (payTerm?: "FAST" | "CREDIT", qty = 3) => placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }], ...(payTerm ? { payTerm } : {}) }));
async function delivered(id: string) {
  for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]]) await changeOrderStatus(I(), id, statusInput.parse({ from, to }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "READY", to: "DELIVERED", note: "mijozga topshirildi" }));
}
const daysLater = (n: number) => new Date(Date.parse(todayYmd() + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

describe("pay terms", () => {
  it("fast keeps the usual price, nasiya is 8% dearer per line (whole so‘m); switched off = nothing changes", async () => {
    const fast = await order("FAST");
    const o1 = (await getOrder(A(), fast.id))!;
    const unit = o1.items[0].unitTiyin;
    expect(o1).toMatchObject({ payTerm: "FAST", creditPct: 8, payDays: 7, payDue: null, repricedAt: null });
    const credit = await order("CREDIT");
    const o2 = (await getOrder(A(), credit.id))!;
    expect(o2.items[0].unitTiyin).toBe(creditUnit(unit, 8));
    expect(o2.totalTiyin).toBe(creditUnit(unit, 8) * 3);
    expect(o2).toMatchObject({ payTerm: "CREDIT", fastTotalTiyin: unit * 3 });
    expect(creditUnit(12_000, 8)).toBe(13_000); // 120 so‘m → 129.6 → 130 so‘m
    await asMigrator("update site_settings set credit_markup_pct = 0 where id = 1");
    await expect(order("CREDIT")).rejects.toThrow("nasiya ochilmagan"); // switched off: no nasiya
    const off = await order("FAST");
    expect((await getOrder(A(), off.id))!).toMatchObject({ payTerm: null, totalTiyin: unit * 3 });
  });

  it("A: paid late → the nasiya price, once, the customer is told; paid in time or nasiya → unchanged", async () => {
    const late = await order("FAST");
    const onTime = await order("FAST");
    const credit = await order("CREDIT");
    for (const o of [late, onTime, credit]) await delivered(o.id);
    const unit = (await getOrder(A(), late.id))!.items[0].unitTiyin;
    await recordPayment(I(), onTime.id, paymentInput.parse({ amount: String(onTime.totalTiyin / 100), method: "CASH", paidOn: todayYmd() }));
    await recordPayment(I(), late.id, paymentInput.parse({ amount: String(unit / 100), method: "CASH", paidOn: todayYmd() })); // part only

    expect((await runLatePayReprice(daysLater(7))).orders).toBe(0); // the 7th day is still in time
    expect((await runLatePayReprice(daysLater(8))).orders).toBe(1);
    const o = (await getOrder(A(), late.id))!;
    expect(o).toMatchObject({ payTerm: "CREDIT", totalTiyin: creditUnit(unit, 8) * 3, fastTotalTiyin: unit * 3 });
    expect(o.repricedAt).not.toBeNull();
    expect(o.items[0].unitTiyin).toBe(creditUnit(unit, 8));
    const debt = (await listDebts(I())).find((d) => d.orgId === f.orgA)!;
    expect(debt.remainingTiyin).toBe(creditUnit(unit, 8) * 3 - unit + creditUnit(unit, 8) * 3); // late (rest) + the nasiya order
    expect(sent.find((m) => String(m.chat_id) === "501")?.text).toContain("nasiya narxiga o‘tkazildi");
    expect((await getOrder(A(), onTime.id))!.payTerm).toBe("FAST");
    expect((await runLatePayReprice(daysLater(20))).orders).toBe(0); // never twice
  });

  it("a not-delivered order is never repriced; nobody but the job can change prices", async () => {
    const o = await order("FAST");
    expect((await runLatePayReprice(daysLater(30))).orders).toBe(0);
    await expect(withContext(I(), (db) => db.query("update order_items set unit_price_tiyin = 1 where order_id = $1", [o.id]))).rejects.toThrow();
    await expect(withContext(I(), (db) => db.query("select * from reprice_late_fast_orders(current_date, true)"))).rejects.toThrow(/cron only/);
    await expect(withContext(I(), (db) => db.query("update orders set pay_term = 'CREDIT' where id = $1", [o.id]))).rejects.toThrow();
  });

  it("050: only a trusted customer gets the choice; others order as before and cannot order on nasiya; visitors never see the terms", async () => {
    await asMigrator("update organizations set allow_credit = false where id = $1", [f.orgA]);
    const plain = await order();
    expect((await getOrder(A(), plain.id))!).toMatchObject({ payTerm: null });
    await expect(order("CREDIT")).rejects.toThrow("nasiya ochilmagan");
    const B = { zone: "workspace" as const, orgId: f.orgB, userId: f.userB };
    expect((await withContext(B, (db) => db.query("select * from pay_terms_for($1)", [f.orgA]))).rowCount).toBe(0);
    const pub = (await withContext({ zone: "auth" as const }, (db) => db.query("select * from public_site()"))).rows[0];
    expect(pub).not.toHaveProperty("credit_markup_pct");
    await expect(withContext(I(), (db) => db.query(
      "insert into orders(org_id, total_tiyin, created_by, placed_via, pay_term, credit_pct, pay_days) values ($1, 0, $2, 'PRINTORA', 'CREDIT', 8, 7)", [f.orgA, f.admin]))).rejects.toThrow(/trusted/);
  });
});

describe("review 30.11.2026: discount and nasiya together", () => {
  it("the discount shown is list − fast price, never negative; nasiya is added on top of the discounted price", async () => {
    await asMigrator("update organizations set discount_pct = 7 where id = $1", [f.orgA]);
    const { id } = await order("CREDIT");
    const o = (await getOrder(A(), id))!;
    const it = o.items[0];
    const fast = Math.round(((it.listUnitTiyin ?? 0) * 93) / 100 / 100) * 100;
    expect(it.unitTiyin).toBe(creditUnit(fast, 8));
    expect(o.savedTiyin).toBe(((it.listUnitTiyin ?? 0) - fast) * 3);
    expect(o.savedTiyin).toBeGreaterThan(0);
    await asMigrator("update organizations set discount_pct = 0 where id = $1", [f.orgA]);
  });
});
