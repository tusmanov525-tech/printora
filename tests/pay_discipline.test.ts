/** PO 04.12.2026: «To‘lov intizomi» — how a customer usually pays (counted, nothing stored). */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { paymentInput, recordPayment } from "@/lib/services/payments";
import { gradeOf, payDiscipline } from "@/lib/services/payDiscipline";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
const T = todayYmd();
const back = (n: number) => new Date(Date.parse(T + "T00:00:00Z") - n * 86_400_000).toISOString().slice(0, 10);
const I = () => ({ zone: "internal" as const, userId: f.admin });
async function delivered(daysAgo: number) {
  const { id } = await placeOrder({ zone: "workspace", orgId: f.orgA, userId: f.userA }, f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
  for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]]) await changeOrderStatus(I(), id, statusInput.parse({ from, to }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "READY", to: "DELIVERED", note: "topshirildi" }));
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  // the history cannot be changed — an earlier delivery record is added instead (the first delivery counts)
  await c.query(`insert into order_status_events(order_id, org_id, from_status, to_status, changed_by, changed_at)
                 values ($1, $2, 'READY', 'DELIVERED', $3, ($4::date + time '12:00') at time zone 'Asia/Tashkent')`, [id, f.orgA, f.admin, back(daysAgo)]);
  await c.query("commit"); await c.end();
  return id;
}
const pay = (id: string, som: string, daysAgo: number) => recordPayment(I(), id, paymentInput.parse({ amount: som, method: "CASH", paidOn: back(daysAgo) }));

beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterAll(async () => { vi.unstubAllEnvs(); await resetDb(); await closePool(); });

describe("payment habit", () => {
  it("grades: on time → good; one late → sometimes; mostly late or 30+ days over → often (term: 10 days); too few → no grade", () => {
    const o = (d: number, p: number | null) => ({ deliveredOn: back(d), paidOn: p == null ? null : back(p), totalTiyin: 100, paidTiyin: p == null ? 0 : 100 });
    expect(gradeOf("x", [], T).grade).toBe("NEW");
    expect(gradeOf("x", [o(100, 90)], T).grade).toBe("NEW");
    expect(gradeOf("x", [o(100, 90), o(50, 45)], T)).toMatchObject({ grade: "GOOD", avgDays: 8, lateCount: 0 });
    expect(gradeOf("x", [o(100, 90), o(80, 75), o(100, 80)], T)).toMatchObject({ grade: "SOMETIMES", lateCount: 1, maxLateDays: 10 });
    expect(gradeOf("x", [o(200, 160), o(120, 80), o(30, 25)], T)).toMatchObject({ grade: "OFTEN", lateCount: 2 });
    expect(gradeOf("x", [o(100, 30), o(50, 45), o(40, 35)], T)).toMatchObject({ grade: "OFTEN", maxLateDays: 60 });
    // still unpaid and past the term → counted as late and overdue now
    expect(gradeOf("x", [o(50, 45), o(20, null)], T)).toMatchObject({ grade: "SOMETIMES", overdueNow: 1, overdueTiyin: 100, maxLateDays: 10 });
  });

  it("from real orders and payments: the day the sum was reached counts; a payment before delivery is 0 days", async () => {
    const a = await delivered(100); await pay(a, "20 000", 95); await pay(a, "15 000", 90);   // 35 000 → paid in full 10 days after
    const b = await delivered(70); await pay(b, "35 000", 72);                               // paid before delivery
    await delivered(15);                                                                     // unpaid, 5 days late now
    const d = await payDiscipline(I(), [f.orgA, f.orgB], T);
    expect(d.get(f.orgA)).toMatchObject({ orders: 3, paidOrders: 2, avgDays: 5, lateCount: 1, maxLateDays: 5, overdueNow: 1, overdueTiyin: 3_500_000, grade: "SOMETIMES" });
    expect(d.get(f.orgB)).toMatchObject({ orders: 0, grade: "NEW" });
    await expect(payDiscipline({ zone: "workspace", orgId: f.orgA, userId: f.userA } as never, [f.orgA], T)).rejects.toThrow();
  });
});
