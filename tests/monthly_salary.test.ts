/**
 * 035_monthly_salary (PO 27.11.2026): «Ha, bor» (staff with a fixed monthly salary) + «Ha, 1-sanada» (counted on the 1st
 * for the whole month, so an advance can be paid mid-month).
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { applyPayrollAction, getMyPay, getPayroll, getPayrollSheet, payrollAction, PayrollError, runSalaryAccrual } from "@/lib/services/payroll";
import { todayYmd } from "@/lib/services/finance";
import { appUrl, fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let buh: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  buh = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000066','Hisobchi',true) returning id")).rows[0].id;
  await c.query("insert into internal_roles(user_id, role) values ($1,'PRINTORA_ADMIN')", [buh]);
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const ALL = { production: true, payroll: true, finance: true };
const act = (a: Record<string, unknown>, can = ALL) => applyPayrollAction(I(), payrollAction.parse(a), can);
const err = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof PayrollError ? e.code : (e as Error).message; } };
const today = todayYmd();
const thisMonth = today.slice(0, 8) + "01";
const year = { from: today.slice(0, 4) + "-01-01", to: today };
const owed = async () => (await getMyPay({ zone: "internal", userId: buh }, year)).owedTiyin;

describe("fixed monthly salary", () => {
  it("set → this month counts at once; an advance is paid; the 1st of next month counts once; it shows in the sheet", async () => {
    expect(await err(act({ action: "setSalaries", salaries: [{ userId: buh, amount: "3 000 000" }] }, { production: true, payroll: false, finance: false }))).toBe("forbidden");
    await act({ action: "setSalaries", salaries: [{ userId: buh, amount: "3 000 000" }] });
    expect(await owed()).toBe(300_000_000);
    expect((await getPayroll(I(), year)).salaries).toEqual([{ userId: buh, amountTiyin: 300_000_000 }]);
    // an advance mid-month — allowed, the month is already counted
    await act({ action: "pay", userId: buh, amount: "1 000 000", date: today, account: "CASH", note: "avans" });
    expect(await owed()).toBe(200_000_000);
    // saving the same amount again writes nothing new
    await act({ action: "setSalaries", salaries: [{ userId: buh, amount: "3 000 000" }] });
    expect(await owed()).toBe(200_000_000);
    // the scheduler: this month is already there; on the 1st of next month — once
    expect(await runSalaryAccrual(today)).toBe(0);
    const next = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1)).toISOString().slice(0, 10);
    expect(await runSalaryAccrual(next)).toBe(1);
    expect(await runSalaryAccrual(next)).toBe(0);
    // the sheet and «Mening ish haqim» show the salary line
    const sheet = await getPayrollSheet(I(), { from: thisMonth, to: today });
    expect(sheet.rows.find((r) => r.userId === buh)).toMatchObject({ byStage: { MONTHLY: 300_000_000 }, earnedTiyin: 300_000_000, paidTiyin: 100_000_000 });
    const mine = await getMyPay({ zone: "internal", userId: buh }, { from: thisMonth, to: today });
    expect(mine.work.map((w) => [w.stage, w.amountTiyin])).toEqual([["MONTHLY", 300_000_000]]);
    expect(mine.work[0].title).toMatch(/^Oylik maosh — /);
  });

  it("a wrong month is voided (not if already paid) and written by hand (half a month); staff only; the scheduler only via its function", async () => {
    await act({ action: "setSalaries", salaries: [{ userId: buh, amount: "3 000 000" }] });
    const line = (await getMyPay({ zone: "internal", userId: buh }, year)).work.find((w) => w.stage === "MONTHLY")!;
    await act({ action: "pay", userId: buh, amount: "2 500 000", date: today, account: "CASH" });
    expect(await err(act({ action: "voidAccrual", id: line.id, reason: "15-sanada kirgan" }))).toBe("invalid"); // already paid
    await act({ action: "voidPayment", id: (await getPayroll(I(), year)).payments[0].id, reason: "xato" });
    await act({ action: "voidAccrual", id: line.id, reason: "15-sanada kirgan" });
    expect(await owed()).toBe(0);
    await act({ action: "addAccrual", userId: buh, month: today.slice(0, 7), amount: "1 500 000", note: "yarim oy" });
    expect(await owed()).toBe(150_000_000);
    expect(await err(act({ action: "addAccrual", userId: buh, month: today.slice(0, 7), amount: "100" }))).toBe("exists");
    expect(await err(act({ action: "addAccrual", userId: buh, month: "2099-01", amount: "100" }))).toBe("invalid");
    expect(await err(act({ action: "addAccrual", userId: f.userA, month: today.slice(0, 7), amount: "100" }))).toBe("invalid"); // a customer
    const m = new pg.Client({ connectionString: appUrl() });
    try {
      await m.connect();
      await expect(m.query("select salary_accrue(current_date)")).rejects.toThrow(/cron only/);
    } finally { await m.end().catch(() => {}); }
  });
});
