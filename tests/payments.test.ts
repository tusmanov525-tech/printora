/**
 * Step 4 — payments and debt (D-41). PO decisions 09.11.2026: debt from CONFIRMED on; payment linked to one order;
 * no payment above the remaining amount; wrong payments are voided with a reason. Rules: db/migrations/009_payments.sql.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { NextRequest } from "next/server";
import { closePool, withContext } from "@/lib/db";
import { createSession } from "@/lib/auth/session";
import { hasPermission, permissionsOf } from "@/lib/auth/permissions";
import { changeOrderStatus, listOrders, orderInput, OrderError, placeOrder, statusInput, type OrderStatus } from "@/lib/services/orders";
import { listDebts, listPayments, orderBalance, PaymentError, paymentInput, recordPayment, voidPayment } from "@/lib/services/payments";
import { POST as paymentsRoute } from "@/app/api/v1/internal/orders/[id]/payments/route";
import { POST as voidRoute } from "@/app/api/v1/internal/payments/[id]/void/route";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("ALLOW_UNVERIFIED_DELIVERY", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
const pay = (amount: string, extra: Partial<{ method: string; paidOn: string; note: string }> = {}) =>
  paymentInput.parse({ amount, method: "CASH", paidOn: today(), ...extra });
const err = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof PaymentError || e instanceof OrderError ? e.code : String(e)));
// PO 13.11.2026 (012): staff confirm DELIVERED with a note how they know the books arrived
const move = (id: string, from: OrderStatus, to: OrderStatus, note?: string) =>
  changeOrderStatus(I(), id, statusInput.parse({ from, to, note: note ?? (to === "DELIVERED" ? "Mijoz telefonda tasdiqladi" : undefined) }));
/** Order of org A: 2 × 35 000 so'm = 70 000 so'm = 7 000 000 tiyin, moved to CONFIRMED. */
async function confirmedOrder() {
  const id = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }))).id;
  await move(id, "NEW", "CONFIRMED");
  return id;
}
const balanceOf = async (ctx: Parameters<typeof listPayments>[0], id: string, status: string, total = 7_000_000) =>
  orderBalance(status, total, await listPayments(ctx, id));
async function owner<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try { await c.query("begin"); await c.query("select set_config('app.zone','internal',true)"); const r = await fn(c); await c.query("commit"); return r; }
  catch (e) { await c.query("rollback").catch(() => undefined); throw e; } finally { await c.end(); }
}

describe("PO rule: debt counts orders from CONFIRMED on", () => {
  it("NEW and CANCELLED orders are not debt; CONFIRMED, PRINTING, READY, DELIVERED are", async () => {
    const n = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).id; // 3 500 000, NEW
    const c = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).id;
    await move(c, "NEW", "CANCELLED", "test");
    const d = await confirmedOrder(); // 7 000 000
    let [mine] = (await listDebts(A())).filter((x) => x.orgId === f.orgA);
    expect([mine.billedTiyin, mine.remainingTiyin, mine.openOrders]).toEqual([7_000_000, 7_000_000, 1]);
    for (const [from, to] of [["CONFIRMED", "PRINTING"], ["PRINTING", "READY"], ["READY", "DELIVERED"]] as const) {
      await move(d, from, to);
      [mine] = (await listDebts(A())).filter((x) => x.orgId === f.orgA);
      expect([to, mine.billedTiyin]).toEqual([to, 7_000_000]);
    }
    const rows = await listOrders(A());
    expect(rows.find((o) => o.id === n)!.remainingTiyin).toBe(0);
    expect(rows.find((o) => o.id === c)!.remainingTiyin).toBe(0);
    expect(rows.find((o) => o.id === d)!.remainingTiyin).toBe(7_000_000);
  });

  it("a payment is accepted only from CONFIRMED on (service and database)", async () => {
    const id = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).id;
    expect(await err(recordPayment(I(), id, pay("1000")))).toBe("status_not_payable");
    await expectPgError(withContext(I(), (db) => db.query(
      "insert into payments(org_id, order_id, amount_tiyin, method, paid_on, created_by) values ($1,$2,100,'CASH',current_date,$3)", [f.orgA, id, f.admin])),
      { ...PG.raised, message: /accepted only from CONFIRMED/ });
  });
});

describe("PO rule: payment linked to one order, never above its remaining amount", () => {
  it("partial then final payment: paid and remaining follow; the order is then fully paid", async () => {
    const id = await confirmedOrder();
    expect((await recordPayment(I(), id, pay("30 000"))).remainingTiyin).toBe(4_000_000);
    expect((await recordPayment(I(), id, pay("40000", { method: "BANK_TRANSFER", note: "kvitansiya 15" }))).remainingTiyin).toBe(0);
    expect(await balanceOf(I(), id, "CONFIRMED")).toEqual({ inDebt: true, paidTiyin: 7_000_000, remainingTiyin: 0 });
    expect(await err(recordPayment(I(), id, pay("0,01")))).toBe("above_remaining");
  });

  it("above the remaining amount is refused — by the service and by the database", async () => {
    const id = await confirmedOrder();
    const e = await recordPayment(I(), id, pay("70 000,01")).then(() => null, (x) => x as PaymentError);
    expect([e?.code, e?.remainingTiyin]).toEqual(["above_remaining", 7_000_000]);
    await expectPgError(withContext(I(), (db) => db.query(
      "insert into payments(org_id, order_id, amount_tiyin, method, paid_on, created_by) values ($1,$2,7000001,'CASH',current_date,$3)", [f.orgA, id, f.admin])),
      PG.check("payments_not_above_remaining"));
    expect((await listPayments(I(), id))).toEqual([]);
  });

  it("two payments entered at the same moment cannot together exceed the remaining amount", async () => {
    const id = await confirmedOrder();
    const r = await Promise.all([err(recordPayment(I(), id, pay("50 000"))), err(recordPayment(I(), id, pay("50 000")))]);
    expect(r.sort()).toEqual(["above_remaining", "ok"]);
    expect((await balanceOf(I(), id, "CONFIRMED")).paidTiyin).toBe(5_000_000);
  });

  it("validation: positive so'm amount with at most 2 decimals, known method, not a future date", () => {
    const base = { method: "CASH", paidOn: today() };
    for (const a of ["0", "-5", "abc", "", "1,234", "10.5.5"]) expect([a, paymentInput.safeParse({ ...base, amount: a }).success]).toEqual([a, false]);
    expect(paymentInput.parse({ ...base, amount: "150 000,50" }).amount).toBe(15_000_050);
    expect(paymentInput.safeParse({ ...base, amount: "1", method: "CRYPTO" }).success).toBe(false);
    expect(paymentInput.safeParse({ ...base, amount: "1", paidOn: "2999-01-01" }).success).toBe(false);
    expect(paymentInput.safeParse({ ...base, amount: "1", paidOn: "09.11.2026" }).success).toBe(false);
  });

  it("the payment and the order belong to the same organisation (composite FK)", async () => {
    const id = await confirmedOrder();
    await expectPgError(owner((c) => c.query(
      "insert into payments(org_id, order_id, amount_tiyin, method, paid_on, created_by) values ($1,$2,100,'CASH',current_date,$3)", [f.orgB, id, f.admin])),
      PG.foreignKey("payments_order_org_fk"));
  });
});

describe("PO rule: a wrong payment is voided with a reason — never deleted or edited", () => {
  it("void with reason: excluded from paid, stays in history with who/when/why", async () => {
    const id = await confirmedOrder();
    const p = await recordPayment(I(), id, pay("70000"));
    await voidPayment(I(), p.id, "Summa xato kiritilgan");
    const list = await listPayments(I(), id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ amountTiyin: 7_000_000, voidReason: "Summa xato kiritilgan", voidedBy: "Admin", by: "Admin" });
    expect(await balanceOf(I(), id, "CONFIRMED")).toEqual({ inDebt: true, paidTiyin: 0, remainingTiyin: 7_000_000 });
    expect((await recordPayment(I(), id, pay("70 000"))).remainingTiyin).toBe(0); // the correct one can be entered again
  });

  it("a voided payment cannot be voided again or changed; a reason is mandatory", async () => {
    const id = await confirmedOrder();
    const p = await recordPayment(I(), id, pay("1000"));
    await expectPgError(withContext(I(), (db) => db.query("update payments set voided_at = now(), voided_by = $2 where id = $1", [p.id, f.admin])), PG.check("payments_void_complete"));
    await voidPayment(I(), p.id, "xato");
    expect(await err(voidPayment(I(), p.id, "yana"))).toBe("already_voided");
    await expectPgError(owner((c) => c.query("update payments set void_reason = 'boshqa' where id = $1", [p.id])), { ...PG.raised, message: /already voided/ });
  });

  it("nobody can edit or delete a payment (column rights for the app, trigger for the owner role)", async () => {
    const id = await confirmedOrder();
    const p = await recordPayment(I(), id, pay("1000"));
    await expectPgError(withContext(I(), (db) => db.query("update payments set amount_tiyin = 1 where id = $1", [p.id])), PG.denied);
    await expectPgError(withContext(I(), (db) => db.query("delete from payments where id = $1", [p.id])), PG.denied);
    await expectPgError(owner((c) => c.query("update payments set amount_tiyin = 1 where id = $1", [p.id])), { ...PG.raised, message: /cannot be edited/ });
  });

  it("a payment is voided only in the name of the current staff member", async () => {
    const id = await confirmedOrder();
    const p = await recordPayment(I(), id, pay("1000"));
    await expectPgError(withContext(I(), (db) => db.query("update payments set voided_at = now(), voided_by = $2, void_reason = 'x' where id = $1", [p.id, f.userA])),
      { ...PG.raised, message: /in the name of the current user/ });
  });
});

describe("cancelling: an order with active payments cannot be cancelled", () => {
  it("refused while a payment is active; allowed after the payment is voided", async () => {
    const id = await confirmedOrder();
    const p = await recordPayment(I(), id, pay("1000"));
    expect(await err(move(id, "CONFIRMED", "CANCELLED", "mijoz voz kechdi"))).toBe("has_payments");
    await expectPgError(withContext(I(), async (db) => {
      await db.query("select set_config('app.status_note', 'x', true)");
      await db.query("update orders set status = 'CANCELLED' where id = $1", [id]);
    }), PG.check("orders_no_cancel_with_payments"));
    await voidPayment(I(), p.id, "buyurtma bekor qilinadi");
    expect(await move(id, "CONFIRMED", "CANCELLED", "mijoz voz kechdi")).toMatchObject({ status: "CANCELLED" });
    expect((await listDebts(I())).find((d) => d.orgId === f.orgA)!.billedTiyin).toBe(0);
  });
});

describe("customer cabinet (D-41): read-only, own organisation only", () => {
  it("the customer sees payments and debt of its own orders, without staff names", async () => {
    const id = await confirmedOrder();
    const p = await recordPayment(I(), id, pay("20 000", { note: "naqd" }));
    await voidPayment(I(), p.id, "xato summa");
    await recordPayment(I(), id, pay("25 000"));
    const mine = await listPayments(A(), id);
    // PO 09.11.2026: note and void reason are internal — the customer sees the «voided» mark only
    expect(mine.map((x) => [x.amountTiyin, x.by, x.voidedBy, x.voidReason, x.note, x.voidedAt !== null])).toEqual([[2_000_000, null, null, null, null, true], [2_500_000, null, null, null, null, false]]);
    const [d] = await listDebts(A());
    expect([d.orgId, d.billedTiyin, d.paidTiyin, d.remainingTiyin]).toEqual([f.orgA, 7_000_000, 2_500_000, 4_500_000]);
    expect((await listDebts(A())).map((x) => x.orgId)).toEqual([f.orgA]); // no other customers
  });

  it("another customer sees nothing; customers cannot add or void payments", async () => {
    const id = await confirmedOrder();
    const p = await recordPayment(I(), id, pay("1000"));
    expect(await listPayments(B(), id)).toEqual([]);
    expect(await err(recordPayment(A(), id, pay("1000")))).toBe("not_allowed");
    expect(await err(voidPayment(A(), p.id, "men"))).toBe("not_allowed");
    await expectPgError(withContext(A(), (db) => db.query(
      "insert into payments(org_id, order_id, amount_tiyin, method, paid_on, created_by) values ($1,$2,100,'CASH',current_date,$3)", [f.orgA, id, f.userA])), PG.rls);
    expect((await withContext(A(), (db) => db.query("update payments set voided_at = now(), voided_by = $2, void_reason = 'x' where id = $1", [p.id, f.userA]))).rowCount).toBe(0);
  });

  it("a staff member cannot record a payment in another staff member's name", async () => {
    const id = await confirmedOrder();
    await expectPgError(withContext(I(), (db) => db.query(
      "insert into payments(org_id, order_id, amount_tiyin, method, paid_on, created_by) values ($1,$2,100,'CASH',current_date,$3)", [f.orgA, id, f.userA])), PG.rls);
  });
});

describe("test and real data never mix (PO 2026-11-09)", () => {
  it("a test staff account cannot record a payment for a real organisation's order", async () => {
    const realOrder = await owner(async (c) => {
      const org = (await c.query("insert into organizations(name, is_test, order_prefix) values ('Real org', false, 'RP') returning id")).rows[0].id;
      const book = (await c.query("insert into books(title, subject, price_tiyin, is_test) values ('Real book', 'Math', 1000, false) returning id")).rows[0].id;
      const o = (await c.query("insert into orders(org_id, total_tiyin) values ($1, 1000) returning id", [org])).rows[0].id;
      await c.query("insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,'x',1000,1,1000)", [o, org, book]);
      await c.query("update orders set status = 'CONFIRMED' where id = $1", [o]);
      return o as string;
    });
    expect(await err(recordPayment(I(), realOrder, pay("5")))).toBe("test_data_mix");
  });
});

describe("API and permissions", () => {
  const call = async (handler: typeof paymentsRoute, path: string, id: string, body: unknown, token?: string) => {
    const headers: Record<string, string> = { "content-type": "application/json", host: "localhost:3000", origin: "http://localhost:3000" };
    if (token) headers.cookie = `printora_session=${token}`;
    const res = await handler(new NextRequest(`http://localhost:3000${path}`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    return { status: res.status, body: await res.json() };
  };

  it("payments.manage only for PLATFORM_OWNER and PRINTORA_ADMIN", () => {
    // 018: rights come from the position (Owner: all; Rahbar: its list; anything else: none)
    expect(hasPermission({ permissions: permissionsOf({ isOwner: true, permissions: [] }) }, "payments.manage")).toBe(true);
    expect(hasPermission({ permissions: permissionsOf({ isOwner: false, permissions: ["payments.manage"] }) }, "payments.manage")).toBe(true);
    expect(hasPermission({ permissions: permissionsOf({ isOwner: false, permissions: ["orders.view"] }) }, "payments.manage")).toBe(false);
    for (const r of [null, "OWNER", "ADMIN", "PRINTORA_STAFF"]) expect(hasPermission(r as never, "payments.manage")).toBe(false); // a role name alone gives nothing
  });

  it("staff: 201 then 422 above_remaining on the amount field; void: 200 then 409", async () => {
    const id = await confirmedOrder();
    const { token } = await createSession(f.admin);
    const ok = await call(paymentsRoute, `/api/v1/internal/orders/${id}/payments`, id, { amount: "60 000", method: "CARD", paidOn: today() }, token);
    expect([ok.status, ok.body.remainingTiyin]).toEqual([201, 1_000_000]);
    const big = await call(paymentsRoute, `/api/v1/internal/orders/${id}/payments`, id, { amount: "20 000", method: "CASH", paidOn: today() }, token);
    expect([big.status, big.body.error.code, Object.keys(big.body.error.details)]).toEqual([422, "above_remaining", ["amount"]]);
    const v = await call(voidRoute, `/api/v1/internal/payments/${ok.body.id}/void`, ok.body.id, { reason: "karta qaytarildi" }, token);
    expect(v.status).toBe(200);
    const again = await call(voidRoute, `/api/v1/internal/payments/${ok.body.id}/void`, ok.body.id, { reason: "yana" }, token);
    expect([again.status, again.body.error.code]).toEqual([409, "already_voided"]);
  });

  it("customer session → 403; no session → 401; void without reason → 422", async () => {
    const id = await confirmedOrder();
    const cust = await createSession(f.userA);
    expect((await call(paymentsRoute, `/api/v1/internal/orders/${id}/payments`, id, { amount: "1", method: "CASH", paidOn: today() }, cust.token)).status).toBe(403);
    expect((await call(paymentsRoute, `/api/v1/internal/orders/${id}/payments`, id, { amount: "1", method: "CASH", paidOn: today() })).status).toBe(401);
    const p = await recordPayment(I(), id, pay("1"));
    const { token } = await createSession(f.admin);
    expect((await call(voidRoute, `/api/v1/internal/payments/${p.id}/void`, p.id, { reason: " " }, token)).status).toBe(422);
  });

  it("every payment and void is in the audit log", async () => {
    const id = await confirmedOrder();
    const p = await recordPayment(I(), id, pay("1000"));
    await voidPayment(I(), p.id, "audit test");
    const a = await withContext(I(), (db) => db.query("select action, details->>'amount_tiyin' amt from audit_log where entity = 'payment' and entity_id = $1 order by id", [p.id]));
    expect(a.rows).toEqual([{ action: "payment.create", amt: "100000" }, { action: "payment.void", amt: "100000" }]);
  });
});
