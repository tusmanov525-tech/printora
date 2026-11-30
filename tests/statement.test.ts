/** PO 30.11.2026: «Hisob-kitob varag‘i» (akt sverka) — debt at the start, orders, payments, debt at the end. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { listDebts, paymentInput, recordPayment, voidPayment } from "@/lib/services/payments";
import { customerStatement, defaultPeriod, statementInput } from "@/lib/services/statement";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
async function confirmed(qty: number) {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  return id;
}
const pay = (orderId: string, amount: number, paidOn: string) =>
  recordPayment(I(), orderId, paymentInput.parse({ amount: String(amount / 100), method: "CASH", paidOn }));

describe("customer statement", () => {
  it("opening + sold − paid = closing; it matches the debt list; voided payments and new (unconfirmed) orders are left out", async () => {
    const today = todayYmd();
    const o1 = await confirmed(4);
    const o2 = await confirmed(2);
    await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 9 }] })); // NEW — not a debt yet
    const yesterday = new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
    const p1 = await pay(o1, 1_000_00, yesterday);
    await pay(o2, 500_00, today);
    const bad = await pay(o2, 1_000_00, today);
    await voidPayment(I(), bad.id, "xato kiritildi");

    const st = (await customerStatement(I(), f.orgA, { from: today, to: today }))!;
    const debt = (await listDebts(I())).find((d) => d.orgId === f.orgA)!.remainingTiyin;
    expect(st.closingTiyin).toBe(debt);
    expect(st.openingTiyin).toBe(-1_000_00); // paid yesterday for orders placed today
    expect(st.lines.filter((l) => l.kind === "ORDER")).toHaveLength(2);
    expect(st.lines.filter((l) => l.kind === "PAYMENT").map((l) => l.creditTiyin)).toEqual([500_00]);
    expect(st.lines.at(-1)!.balanceTiyin).toBe(st.closingTiyin);
    expect(st.openingTiyin + st.billedTiyin - st.paidTiyin).toBe(st.closingTiyin);
    expect(p1.id).toBeTruthy();

    // the whole history in one period starts from zero
    const all = (await customerStatement(I(), f.orgA, { from: "2020-01-01", to: today }))!;
    expect(all.openingTiyin).toBe(0);
    expect(all.closingTiyin).toBe(debt);
  });

  it("a customer sees only its own; the period is checked", async () => {
    await confirmed(1);
    const today = todayYmd();
    expect(await customerStatement(A(), f.orgA, defaultPeriod(today))).not.toBeNull();
    expect(await customerStatement(B(), f.orgA, defaultPeriod(today))).toBeNull();
    expect(statementInput.safeParse({ from: "2026-12-01", to: "2026-11-01" }).success).toBe(false);
    expect(statementInput.safeParse({ from: "2026-02-30", to: "2026-03-01" }).success).toBe(false);
    expect(defaultPeriod("2026-11-30")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });
});
