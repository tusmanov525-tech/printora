/** 069_sales_targets (PO 02.12.2026): the month's target, sold so far, a day's need, last month to the same day. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { getSalesPlan, saveTarget, targetInput } from "@/lib/services/salesTarget";
import { buildOwnerReport, ownerReportText } from "@/lib/services/ownerReport";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try {
    await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
    const r = await c.query(sql, args);
    await c.query("commit");
    return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { await c.end(); }
}
const T = todayYmd();
const M = T.slice(0, 7);
const shift = (k: number) => new Date(Date.UTC(Number(M.slice(0, 4)), Number(M.slice(5, 7)) - 1 + k, 1)).toISOString().slice(0, 7);
const I = () => ({ zone: "internal" as const, userId: f.admin });
const save = (month: string, target: string) => saveTarget(I(), targetInput.parse({ month, target }), T);
async function confirmed(q: number) {
  const { id } = await placeOrder({ zone: "workspace", orgId: f.orgA, userId: f.userA }, f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: q }] }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  return { id, total: Number((await asMigrator("select total_tiyin from orders where id = $1", [id])).rows[0].total_tiyin) };
}

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  await asMigrator("truncate sales_targets"); // a setting that outlives resetDb
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await asMigrator("truncate sales_targets"); await resetDb(); await closePool(); });

describe("sales target", () => {
  it("sold so far = confirmed orders of the month; a new (not confirmed) order does not count", async () => {
    const base = (await getSalesPlan(I(), T)).soldTiyin;
    const a = await confirmed(2);
    await placeOrder({ zone: "workspace", orgId: f.orgA, userId: f.userA }, f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 5 }] }));
    const p = await getSalesPlan(I(), T);
    expect(p).toMatchObject({ month: M, targetTiyin: null, pct: null, needPerDayTiyin: null, soldTiyin: base + a.total });
  });

  it("with a target: percent, a day's need, the pace; last month to the same day; the results of past months", async () => {
    const a = await confirmed(3);
    // an order of last month (moved to its 1st day)
    const old = await confirmed(1);
    await asMigrator("update orders set created_at = ($2 || '-01 12:00:00+05')::timestamptz where id = $1", [old.id, shift(-1)]);
    await save(M, "1 000 000");
    const p = await getSalesPlan(I(), T);
    const sold = p.soldTiyin;
    expect(sold).toBeGreaterThanOrEqual(a.total);
    expect(p.targetTiyin).toBe(100_000_000);
    expect(p.pct).toBe(Math.round((sold / 100_000_000) * 100));
    expect(p.daysLeft).toBe(p.days - p.day + 1);
    expect(p.needPerDayTiyin).toBe(Math.ceil(Math.max(0, 100_000_000 - sold) / p.daysLeft / 10_000) * 10_000);
    expect(p.forecastTiyin).toBe(p.day >= 3 ? Math.round((sold / p.day) * p.days / 100) * 100 : null);
    expect(p.prevSameDayTiyin).toBeGreaterThanOrEqual(old.total);
    expect(p.prevTotalTiyin).toBeGreaterThanOrEqual(old.total);
    // a past month's target, written straight in → its result in the history
    await asMigrator("insert into sales_targets(month, target_tiyin) values (($1 || '-01')::date, $2)", [shift(-1), old.total * 2]);
    expect((await getSalesPlan(I(), T)).history[0]).toMatchObject({ month: shift(-1), targetTiyin: old.total * 2 });
    // the Owner's report has the line
    expect(ownerReportText(await buildOwnerReport(I(), T))).toContain("Oylik savdo rejasi");
  });

  it("only this month or the next; 0 takes it off; staff only; wrong sums refused", async () => {
    await save(shift(1), "2 000 000");
    expect((await getSalesPlan(I(), T)).nextTargetTiyin).toBe(200_000_000);
    await expect(save(shift(-1), "1000")).rejects.toThrow("shu oy yoki keyingi");
    await save(M, "5000"); await save(M, "0");
    expect((await getSalesPlan(I(), T)).targetTiyin).toBeNull();
    await expect(saveTarget({ zone: "workspace", orgId: f.orgA, userId: f.userA } as never, targetInput.parse({ month: M, target: "1" }), T)).rejects.toThrow();
    expect(targetInput.safeParse({ month: M, target: "abc" }).success).toBe(false);
    expect(targetInput.safeParse({ month: "2026-13", target: "1" }).success).toBe(false);
    const au = (await asMigrator("select count(*)::int as n from audit_log where action = 'sales.target'")).rows[0].n;
    expect(au).toBe(3);
  });
});
