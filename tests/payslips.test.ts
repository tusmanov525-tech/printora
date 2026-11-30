/** PO 1.12.2026: «Ish haqi varag‘i» — each staff member's month, sent to their own Telegram. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { payslips, payslipText, sendPayslips } from "@/lib/services/payslips";
import { correctDay } from "@/lib/services/attendance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: string | number; text: string }[];
const MONTH = "2026-11";
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("insert into attendance_settings(id) values (1) on conflict (id) do update set work_start = '09:00', grace_minutes = 10");
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  await c.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, null, 900)", [f.admin]);
  // a monthly salary for November and a payment in November
  await c.query("insert into salary_accruals(user_id, month, amount_tiyin, is_test, created_by) values ($1, '2026-11-01', 200000000, true, $1)", [f.admin]);
  const cat = (await c.query("select id from finance_categories where kind = 'EXPENSE' limit 1")).rows[0].id;
  const fe = (await c.query("insert into finance_entries(kind, account, category_id, amount_tiyin, entry_date, is_test, created_by) values ('EXPENSE', 'CASH', $2, 150000000, '2026-11-25', true, $1) returning id", [f.admin, cat])).rows[0].id;
  await c.query("insert into salary_payments(user_id, amount_tiyin, pay_date, finance_entry_id, is_test, created_by) values ($1, 150000000, '2026-11-25', $2, true, $1)", [f.admin, fe]);
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });

describe("payslips", () => {
  it("the month: days at work, monthly salary, paid in the month, owed now; sent to the person's own chat", async () => {
    await correctDay(I(), { userId: f.admin, date: "2026-11-10", checkIn: "09:30", checkOut: "18:00", reason: "sinov kuni" });
    const [s] = await payslips(I(), MONTH);
    expect(s).toMatchObject({ userId: f.admin, days: 1, late: 1, earnedTiyin: 200000000, paidTiyin: 150000000, owedTiyin: 50000000, linked: true });
    const text = payslipText(s);
    expect(text).toContain("Noyabr 2026 — ish haqi varag‘i");
    expect(text).toMatch(/Oylik maosh: 2\s000\s000/);
    expect(text).toMatch(/Qoldiq \(beriladi\): 500\s000/);
    expect(await sendPayslips(I(), MONTH)).toEqual({ sent: 1, skipped: 0 });
    expect(sent.find((m) => String(m.chat_id) === "900")?.text).toContain("ish haqi varag‘i");
  });

  it("a month with nothing gives no payslips; staff only", async () => {
    expect(await payslips(I(), "2026-05")).toEqual([]);
    await expect(payslips({ zone: "workspace", orgId: f.orgA, userId: f.userA } as never, MONTH)).rejects.toThrow();
  });
});
