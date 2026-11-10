/**
 * ChatGPT review of step 4 (payments) — 3 fixes, and PO decisions 09.11.2026
 * (payment note and void reason are internal: not sent to customers).
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { NextRequest } from "next/server";
import { closePool, withContext } from "@/lib/db";
import { createSession } from "@/lib/auth/session";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { isRealDate, listPayments, MIN_VOID_REASON, paymentInput, recordPayment, voidInput, voidPayment } from "@/lib/services/payments";
import { POST as voidRoute } from "@/app/api/v1/internal/payments/[id]/void/route";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
async function confirmedOrder() {
  const id = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }))).id;
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  return id;
}
const rawInsert = (orderId: string, paidOn: string) => withContext(I(), (db) => db.query(
  "insert into payments(org_id, order_id, amount_tiyin, method, paid_on, created_by) values ($1,$2,100,'CASH',$3,$4)", [f.orgA, orderId, paidOn, f.admin]));

describe("fix 1: payment date must be a real calendar date", () => {
  it("non-existent dates are refused, real ones (incl. 29 Feb in a leap year) accepted", () => {
    for (const d of ["2026-02-31", "2026-04-31", "2026-06-31", "2026-09-31", "2026-11-31", "2025-02-29", "2026-02-30", "2026-13-01", "2026-00-10", "2026-01-00", "2026-01-32"]) {
      expect([d, isRealDate(d)]).toEqual([d, false]);
      expect([d, paymentInput.safeParse({ amount: "1", method: "CASH", paidOn: d }).success]).toEqual([d, false]);
    }
    for (const d of ["2024-02-29", "2026-02-28", "2026-04-30", "2026-01-31", "2026-11-01"]) expect([d, isRealDate(d)]).toEqual([d, true]);
    for (const d of ["2026-2-1", "09.11.2026", "2026-02-01T00:00", ""]) expect([d, isRealDate(d)]).toEqual([d, false]);
  });

  it("the error message says the date does not exist", () => {
    const r = paymentInput.safeParse({ amount: "1", method: "CASH", paidOn: "2026-02-31" });
    expect(r.success ? "" : r.error.flatten().fieldErrors.paidOn?.[0]).toBe("Bunday sana yo‘q");
  });

  it("the database refuses such a date too (date type: 22008)", async () => {
    const id = await confirmedOrder();
    await expectPgError(rawInsert(id, "2026-02-31"), { code: "22008" });
    await expectPgError(rawInsert(id, "2026-04-31"), { code: "22008" });
    expect((await rawInsert(id, today())).rowCount).toBe(1);
  });
});

describe("fix 2: the void reason has the same minimum (3 characters) in the API and in the database", () => {
  it("API rule: at least 3 characters after trimming", () => {
    expect(MIN_VOID_REASON).toBe(3);
    for (const r of ["", "  ", "ab", "  ab  ", "a b"]) expect([r, voidInput.safeParse({ reason: r }).success]).toEqual([r, r.trim().length >= 3]);
    expect(voidInput.safeParse({ reason: "abc" }).success).toBe(true);
  });

  it("database rule matches: 'ab' and '  ab  ' refused, 'abc' accepted — even for the owner role", async () => {
    const id = await confirmedOrder();
    const pid = async () => (await recordPayment(I(), id, paymentInput.parse({ amount: "1", method: "CASH", paidOn: today() }))).id;
    const voidRaw = (p: string, reason: string) => withContext(I(), (db) => db.query(
      "update payments set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1", [p, f.admin, reason]));
    const p1 = await pid();
    for (const reason of ["ab", "  ab  ", "", "  "]) await expectPgError(voidRaw(p1, reason), PG.check("payments_void_complete"));
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    try {
      await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
      await expectPgError(c.query("update payments set voided_at = now(), voided_by = $2, void_reason = 'ab' where id = $1", [p1, f.admin]), PG.check("payments_void_complete"));
      await c.query("rollback");
    } finally { await c.end(); }
    expect((await voidRaw(p1, "abc")).rowCount).toBe(1);
  });

  it("API: a 2-character reason → 422 (validation), nothing is voided", async () => {
    const id = await confirmedOrder();
    const p = await recordPayment(I(), id, paymentInput.parse({ amount: "1", method: "CASH", paidOn: today() }));
    const { token } = await createSession(f.admin);
    const res = await voidRoute(new NextRequest(`http://localhost:3000/api/v1/internal/payments/${p.id}/void`, {
      method: "POST", headers: { "content-type": "application/json", host: "localhost:3000", origin: "http://localhost:3000", cookie: `printora_session=${token}` },
      body: JSON.stringify({ reason: "ab" }),
    }), { params: Promise.resolve({ id: p.id }) });
    expect(res.status).toBe(422);
    expect((await listPayments(I(), id))[0].voidedAt).toBeNull();
  });
});

describe("fix 3 (PO 09.11.2026): payment note and void reason are internal", () => {
  it("PRINTORA sees note and reason; the customer gets neither (not even selected from the database)", async () => {
    const id = await confirmedOrder();
    const p = await recordPayment(I(), id, paymentInput.parse({ amount: "10 000", method: "CASH", paidOn: today(), note: "ICHKI: kassir Ali, kvitansiya 77" }));
    await recordPayment(I(), id, paymentInput.parse({ amount: "5 000", method: "CARD", paidOn: today(), note: "ICHKI: terminal 2" }));
    await voidPayment(I(), p.id, "ICHKI: kassir xato kiritdi");

    const staff = await listPayments(I(), id);
    expect(staff.map((x) => [x.note, x.voidReason])).toEqual([["ICHKI: kassir Ali, kvitansiya 77", "ICHKI: kassir xato kiritdi"], ["ICHKI: terminal 2", null]]);

    const mine = await listPayments(A(), id);
    expect(mine.map((x) => [x.amountTiyin, x.method, x.paidOn, x.note, x.voidReason, x.by, x.voidedBy, x.voidedAt !== null])).toEqual([
      [1_000_000, "CASH", today(), null, null, null, null, true],
      [500_000, "CARD", today(), null, null, null, null, false],
    ]);
    expect(JSON.stringify(mine)).not.toContain("ICHKI");
  });
});
