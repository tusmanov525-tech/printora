/** 054_customer_advances (PO 30.11.2026): money paid before ordering; confirmed orders are paid from it by themselves. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { listDebts, listPayments, voidPayment } from "@/lib/services/payments";
import { advanceAction, AdvanceError, advanceLeft, applyAdvanceAction, listAdvances } from "@/lib/services/advances";
import { financeReport, getFinance, todayYmd } from "@/lib/services/finance";
import { customerStatement } from "@/lib/services/statement";
import { setCreditLimit } from "@/lib/services/creditLimit";
import { fixtures, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = todayYmd();
const adv = (a: Record<string, unknown>) => applyAdvanceAction(I(), f.orgA, advanceAction.parse(a));
async function confirmed(qty: number) {
  const { id, totalTiyin } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  const r = await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  return { id, totalTiyin, warnings: r.warnings };
}
const cash = async () => (await getFinance(I(), { from: today, to: today }, 50)).accounts.find((a) => a.code === "CASH")!.balanceTiyin;

describe("customer advance", () => {
  it("an advance goes into the cash box once; confirmed orders are paid from it until it runs out", async () => {
    const before = await cash();
    const one = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).totalTiyin;
    await adv({ action: "in", amount: String((one * 3) / 100), method: "CASH", paidOn: today, note: "2-chorak uchun" });
    expect(await cash()).toBe(before + one * 3);
    expect(await advanceLeft(A(), f.orgA)).toBe(one * 3); // the customer sees it too
    const o1 = await confirmed(2); // paid in full from the advance
    expect(o1.warnings[0]).toContain("Avansdan");
    expect((await listPayments(I(), o1.id))[0]).toMatchObject({ method: "ADVANCE", amountTiyin: one * 2 });
    const o2 = await confirmed(2); // only 1 left in the advance → half paid, half is debt
    expect((await listPayments(I(), o2.id)).reduce((s, p) => s + p.amountTiyin, 0)).toBe(one);
    expect(await advanceLeft(I(), f.orgA)).toBe(0);
    expect(await cash()).toBe(before + one * 3); // paying from the advance is not new money
    expect((await listDebts(I())).find((d) => d.orgId === f.orgA)!.remainingTiyin).toBe(one);
    // the finance report counts the advance once, when it was paid
    expect((await financeReport(I(), { from: today, to: today, group: "day" })).totals.paymentsTiyin).toBe(one * 3);
    // the statement: the advance in, the two orders; the debt at the end is the same as everywhere
    const st = (await customerStatement(I(), f.orgA, { from: today, to: today }))!;
    expect(st.lines.filter((l) => l.kind === "ADVANCE")).toHaveLength(1);
    expect(st.lines.filter((l) => l.kind === "PAYMENT")).toHaveLength(0);
    expect(st.closingTiyin).toBe(one);
  });

  it("a refund gives back what is left (never more); voiding an advance already spent is refused; voiding the payment returns it", async () => {
    const one = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).totalTiyin;
    await adv({ action: "in", amount: String((one * 2) / 100), method: "BANK_TRANSFER", paidOn: today });
    const o = await confirmed(1);
    await expect(adv({ action: "refund", amount: String((one * 2) / 100), method: "CASH", paidOn: today, note: "mijoz so‘radi" })).rejects.toBeInstanceOf(AdvanceError);
    const inRow = (await listAdvances(I(), f.orgA)).find((r) => r.kind === "IN")!;
    await expect(adv({ action: "void", id: inRow.id, reason: "xato yozildi" })).rejects.toThrow("ishlatilgan");
    await adv({ action: "refund", amount: String(one / 100), method: "CASH", paidOn: today, note: "mijoz so‘radi" });
    expect(await advanceLeft(I(), f.orgA)).toBe(0);
    const pay = (await listPayments(I(), o.id))[0];
    await voidPayment(I(), pay.id, "xato yechildi");
    expect(await advanceLeft(I(), f.orgA)).toBe(one); // the order's money is back in the advance
    expect((await listAdvances(I(), f.orgA)).map((r) => r.kind).sort()).toEqual(["IN", "REFUND", "USED"]);
  });

  it("review 5: an advance paid while confirmed orders are unpaid pays them at once, the oldest first", async () => {
    const o1 = await confirmed(1);
    const o2 = await confirmed(2);
    const one = o1.totalTiyin;
    expect((await listDebts(I())).find((d) => d.orgId === f.orgA)!.remainingTiyin).toBe(one * 3);
    await adv({ action: "in", amount: String((one * 2) / 100), method: "CASH", paidOn: today });
    expect((await listPayments(I(), o1.id)).reduce((s, p) => s + p.amountTiyin, 0)).toBe(one);       // the oldest in full
    expect((await listPayments(I(), o2.id)).reduce((s, p) => s + p.amountTiyin, 0)).toBe(one);       // then what is left
    expect(await advanceLeft(I(), f.orgA)).toBe(0);
    expect((await listDebts(I())).find((d) => d.orgId === f.orgA)!.remainingTiyin).toBe(one);
    await adv({ action: "in", amount: String((one * 5) / 100), method: "CASH", paidOn: today });       // more than owed → the rest stays
    expect(await advanceLeft(I(), f.orgA)).toBe(one * 4);
    expect((await listDebts(I())).find((d) => d.orgId === f.orgA)!.remainingTiyin).toBe(0);
  });

  it("the debt limit counts the advance; customers cannot write advances", async () => {
    const one = (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).totalTiyin;
    await setCreditLimit(I(), f.orgA, 0);
    await adv({ action: "in", amount: String((one * 3) / 100), method: "CASH", paidOn: today });
    await confirmed(3); // limit 0, but the advance pays it all → allowed
    await expect(confirmed(1)).rejects.toThrow("Qarz limitidan oshadi");
    await expect(applyAdvanceAction(A() as never, f.orgA, advanceAction.parse({ action: "in", amount: "1000", method: "CASH", paidOn: today }))).rejects.toBeInstanceOf(AdvanceError);
    await expect(withContext(A(), (db) => db.query(
      "insert into customer_advances(org_id, kind, amount_tiyin, method, paid_on, is_test, created_by) values ($1, 'IN', 100, 'CASH', current_date, true, $2)", [f.orgA, f.userA]))).rejects.toThrow();
  });
});
