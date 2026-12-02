/** 065_finance_budgets (PO 02.12.2026): a monthly limit per expense type; 80% warns, above 100% is red. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { budgetAlerts, budgetInput, getBudget, saveBudget } from "@/lib/services/budget";
import { todayActions } from "@/lib/services/todayActions";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let paper: string, income: string;
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  const r = await c.query(sql, args);
  await c.query("commit"); await c.end();
  return r;
}
const today = todayYmd();
const I = () => ({ zone: "internal" as const, userId: f.admin });
const spend = (som: number, date = today) =>
  asMigrator("insert into finance_entries(kind, account, category_id, amount_tiyin, entry_date, is_test, created_by) values ('EXPENSE', 'CASH', $1, $2, $3::date, true, $4) returning id",
    [paper, som * 100, date, f.admin]);

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  await asMigrator("delete from finance_budgets");
  paper = (await asMigrator("select id from finance_categories where kind = 'EXPENSE' and name = 'Qog‘oz'")).rows[0].id;
  income = (await asMigrator("select id from finance_categories where kind = 'INCOME' limit 1")).rows[0].id;
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

describe("expense budget", () => {
  it("no limit — nothing; 85% — a warning in «Bugungi ishlar»; over — red; voided and last month's spending do not count", async () => {
    await spend(850_000);
    expect((await getBudget(I(), today.slice(0, 7), today)).rows.find((r) => r.categoryId === paper)).toMatchObject({ level: "NONE", pct: null, spentTiyin: 85_000_000 });
    await saveBudget(I(), budgetInput.parse({ categoryId: paper, limit: "1 000 000" }));
    expect((await getBudget(I(), today.slice(0, 7), today)).rows.find((r) => r.categoryId === paper)).toMatchObject({ limitTiyin: 100_000_000, pct: 85, level: "WARN" });
    expect(await budgetAlerts(I(), today)).toEqual([{ name: "Qog‘oz", pct: 85, level: "WARN" }]);
    expect((await todayActions(I(), today)).find((a) => a.key === "budget")?.text).toContain("Qog‘oz 85%");

    const wrong = (await spend(200_000)).rows[0].id;
    expect((await budgetAlerts(I(), today))[0]).toMatchObject({ pct: 105, level: "OVER" });
    await asMigrator("update finance_entries set voided_at = now(), voided_by = $2, void_reason = 'xato' where id = $1", [wrong, f.admin]);
    expect((await budgetAlerts(I(), today))[0]).toMatchObject({ pct: 85, level: "WARN" });
    // last month's spending belongs to last month
    const prev = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 15)).toISOString().slice(0, 10);
    await spend(900_000, prev);
    expect((await budgetAlerts(I(), today))[0].pct).toBe(85);
    expect((await getBudget(I(), prev.slice(0, 7), today)).rows.find((r) => r.categoryId === paper)).toMatchObject({ pct: 90, forecastTiyin: null });

    // 0 takes the limit off
    await saveBudget(I(), budgetInput.parse({ categoryId: paper, limit: "0" }));
    expect(await budgetAlerts(I(), today)).toEqual([]);
  });

  it("only expense types; staff only; a wrong sum is refused", async () => {
    await expect(saveBudget(I(), budgetInput.parse({ categoryId: income, limit: "100000" }))).rejects.toThrow("Chiqim turi");
    await expect(saveBudget({ zone: "workspace", orgId: f.orgA, userId: f.userA } as never, budgetInput.parse({ categoryId: paper, limit: "100000" }))).rejects.toThrow();
    expect(budgetInput.safeParse({ categoryId: paper, limit: "abc" }).success).toBe(false);
    await expect(asMigrator("insert into finance_budgets(category_id, limit_tiyin) values ($1, 100)", [income])).rejects.toThrow();
  });
});
