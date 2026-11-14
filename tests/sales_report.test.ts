/** Report interval (PO 14.11.2026): choose the dates; by days, by months, by years. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { monthEnd, normalizeRange, periodLabel, salesReport } from "@/lib/services/salesReport";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });

/** A confirmed order of org A (qty × 35 000 so'm) placed on the given day (noon, Tashkent). */
async function confirmedOn(day: string, qty: number) {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("update orders set created_at = ($2 || ' 12:00:00+05')::timestamptz where id = $1", [id, day]);
  await c.end();
  return id;
}

describe("normalizeRange", () => {
  it("defaults to this month by days; swaps reversed dates; ignores nonsense", () => {
    expect(normalizeRange({}, "2026-11-14")).toEqual({ from: "2026-11-01", to: "2026-11-14", group: "day" });
    expect(normalizeRange({ from: "2026-03-10", to: "2026-01-05" }, "2026-11-14")).toMatchObject({ from: "2026-01-05", to: "2026-03-10" });
    expect(normalizeRange({ from: "2026-02-31", to: "x", group: "week" }, "2026-11-14")).toEqual({ from: "2026-11-01", to: "2026-11-14", group: "day" });
  });
  it("picks a sensible grouping for long intervals and never too many points", () => {
    expect(normalizeRange({ from: "2026-01-01", to: "2026-11-14" }, "2026-11-14").group).toBe("month");
    expect(normalizeRange({ from: "2022-01-01", to: "2026-11-14" }, "2026-11-14").group).toBe("year");
    expect(normalizeRange({ from: "2023-01-01", to: "2026-11-14", group: "day" }, "2026-11-14").group).toBe("month");
    expect(normalizeRange({ from: "2026-01-01", to: "2026-11-14", group: "year" }, "2026-11-14").group).toBe("year");
  });
  it("labels and month ends", () => {
    expect([periodLabel("2026-11-14"), periodLabel("2026-11"), periodLabel("2026")]).toEqual(["14.11.2026", "Noyabr 2026", "2026-yil"]);
    expect([monthEnd(2026, 2), monthEnd(2024, 2), monthEnd(2026, 12)]).toEqual(["2026-02-28", "2024-02-29", "2026-12-31"]);
  });
});

describe("salesReport", () => {
  it("by days: every day of the interval, orders on their day; outside the interval not counted", async () => {
    await confirmedOn("2026-03-02", 2);
    await confirmedOn("2026-03-02", 1);
    await confirmedOn("2026-03-05", 4);
    await confirmedOn("2026-04-01", 10); // outside
    const r = await salesReport(I(), { from: "2026-03-01", to: "2026-03-05", group: "day" });
    expect(r.periods.map((p) => [p.key, p.orders, p.copies, p.salesTiyin])).toEqual([
      ["2026-03-01", 0, 0, 0], ["2026-03-02", 2, 3, 10_500_000], ["2026-03-03", 0, 0, 0], ["2026-03-04", 0, 0, 0], ["2026-03-05", 1, 4, 14_000_000]]);
    expect(r.totals).toMatchObject({ orders: 3, copies: 7, salesTiyin: 24_500_000 });
    expect(r.topBooks[0]).toMatchObject({ title: "Book 1", copies: 7 });
    expect(r.byStatus).toEqual({ CONFIRMED: 3 });
  });

  it("by months and by years", async () => {
    await confirmedOn("2025-12-31", 1);
    await confirmedOn("2026-01-01", 2);
    await confirmedOn("2026-03-15", 3);
    const m = await salesReport(I(), { from: "2026-01-01", to: "2026-03-31", group: "month" });
    expect(m.periods.map((p) => [p.key, p.copies])).toEqual([["2026-01", 2], ["2026-02", 0], ["2026-03", 3]]);
    const y = await salesReport(I(), { from: "2025-01-01", to: "2026-12-31", group: "year" });
    expect(y.periods.map((p) => [p.key, p.copies, p.salesTiyin])).toEqual([["2025", 1, 3_500_000], ["2026", 5, 17_500_000]]);
    expect(y.years).toEqual(expect.arrayContaining([2025, 2026]));
  });

  it("staff only; real and test data are not mixed", async () => {
    await expect(salesReport(A(), normalizeRange({}))).rejects.toThrow(/staff only/);
    await confirmedOn("2026-03-02", 2);
    vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "0");
    expect((await salesReport(I(), { from: "2026-03-01", to: "2026-03-05", group: "day" })).totals.orders).toBe(0);
  });
});
