/** PO 30.11.2026: «Oy yakuni» — the month at a glance, compared with the month before; sent to the Owner on the 1st. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { paymentInput, recordPayment } from "@/lib/services/payments";
import { change, monthRange, monthSummary, monthSummaryText, prevMonth } from "@/lib/services/monthSummary";
import { fixtures, migratorUrl, resetDb } from "./helpers";
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
/** a confirmed order of orgA placed on that day */
async function orderOn(day: string, qty: number) {
  const { id, totalTiyin } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("update orders set created_at = ($2::date + time '10:00') at time zone 'Asia/Tashkent' where id = $1", [id, day]);
  await c.end();
  return { id, totalTiyin };
}

describe("month summary", () => {
  it("sales and orders of the month, the change against the month before, the debt at its end", async () => {
    const oct = await orderOn("2026-10-10", 2);
    const nov1 = await orderOn("2026-11-05", 3);
    await orderOn("2026-11-20", 1);
    await recordPayment(I(), oct.id, paymentInput.parse({ amount: String(oct.totalTiyin / 100), method: "CASH", paidOn: "2026-10-15" }));
    const s = await monthSummary(I(), "2026-11", "2026-12-01");
    const unit = nov1.totalTiyin / 3;
    // orders: these two, plus the fixture's new (unconfirmed) order of orgB when it was placed in November (it is placed «today»)
    expect(s.orders).toBe(2 + (today().startsWith("2026-11") ? 1 : 0));
    expect(s).toMatchObject({ from: "2026-11-01", to: "2026-11-30", partial: false, copies: 4, // copies and sales: confirmed only
      salesTiyin: unit * 4, prevSalesTiyin: unit * 2 });
    expect(s.debtEndTiyin).toBe(unit * 4); // October was paid
    expect(s.topCustomers[0].salesTiyin).toBe(unit * 4);
    const text = monthSummaryText(s);
    expect(text).toContain("Noyabr 2026 yakuni");
    expect(text).toContain("↑ 100%");
    const oct2 = await monthSummary(I(), "2026-10", "2026-12-01");
    expect(oct2.debtEndTiyin).toBe(0);
  });

  it("helpers: month before, a running month stops today, the change arrow", () => {
    expect(prevMonth("2026-01")).toBe("2025-12");
    expect(monthRange("2026-11", "2026-11-17")).toEqual({ from: "2026-11-01", to: "2026-11-17", partial: true });
    expect(change(112, 100)).toBe("↑ 12%");
    expect(change(97, 100)).toBe("↓ 3%");
    expect(change(5, 0)).toBe("");
  });

  it("staff only", async () => {
    await expect(monthSummary(A(), "2026-11")).rejects.toThrow();
  });
});
