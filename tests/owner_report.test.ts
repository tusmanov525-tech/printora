/**
 * 033_owner_report (PO 27.11.2026): «Owner har har kuni ertalab yoki kechqurunga umumiy holat bo'yicha bot orqali HISOBOT
 * berib turuvchi qilishimiz kerak.» + «Ha, 21:00». Telegram itself is never called: fetch is replaced by a recorder.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { paymentInput, recordPayment } from "@/lib/services/payments";
import { applyOwnerReport, buildOwnerReport, getOwnerReportSettings, ownerReportInput, ownerReportText, runOwnerReport } from "@/lib/services/ownerReport";
import { todayTashkent } from "@/lib/services/messages";
import { appUrl, fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let owner: string;
let sent: { chat_id: string; text: string }[];
const today = todayTashkent();
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  vi.stubEnv("APP_BASE_URL", "https://demo.example");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { sent.push(JSON.parse(init?.body ?? "{}")); return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  owner = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000070','Tolib',true) returning id")).rows[0].id;
  await c.query("insert into internal_roles(user_id, role) values ($1,'PLATFORM_OWNER')", [owner]);
  await c.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, null, 700), ($2, null, 701)", [owner, f.admin]); // the manager is linked too — gets nothing
  await c.query("delete from owner_report_runs");
  await c.query("update owner_report_settings set is_enabled = true, send_time = '21:00'");
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const O = () => ({ zone: "internal" as const, userId: owner });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const sp = (x: string) => x.replace(/ /g, " ");

describe("the Owner's daily report", () => {
  it("counts the day: new orders, money in, cash, customer debt, production", async () => {
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 10 }] }));
    await changeOrderStatus(O(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    await recordPayment(O(), id, paymentInput.parse({ amount: "100 000", method: "CASH", paidOn: today }));
    const r = await buildOwnerReport(O(), today);
    expect(r.newOrders).toBeGreaterThanOrEqual(1);
    expect(r.paymentsTiyin).toBe(10_000_000);
    expect(r.cashTiyin).toBe(10_000_000);
    expect(r.debtTiyin).toBeGreaterThan(0);
    expect(r.waiting).toBeGreaterThanOrEqual(1);
    const text = sp(ownerReportText(r));
    expect(text).toMatch(/kunlik hisobot/);
    expect(text).toMatch(/Bugun tushgan pul: 100 000 so‘m/);
    expect(text).toMatch(/https:\/\/demo\.example\/internal$/);
  });

  it("goes once a day at the Owner's hour, only to the Owner's own Telegram", async () => {
    expect(await runOwnerReport({ date: today, time: "20:59" })).toBeNull(); // not its time yet
    expect(sent).toHaveLength(0);
    expect(await runOwnerReport({ date: today, time: "21:00" })).toEqual({ recipients: 1, failed: 0 });
    // (on the 1st of a month the «Oy yakuni» goes right after it, to the same chat)
    const daily = today.endsWith("-01") ? 2 : 1;
    expect([...new Set(sent.map((s) => String(s.chat_id)))]).toEqual(["700"]);
    expect(sent).toHaveLength(daily);
    expect(await runOwnerReport({ date: today, time: "21:15" })).toBeNull(); // never twice the same day
    expect(sent).toHaveLength(daily);
    expect((await getOwnerReportSettings(O())).lastSent).toBe(today);
  });

  it("the Owner changes the hour or switches it off; «Hozir sinab ko‘rish» sends now; the scheduler only through its functions", async () => {
    await applyOwnerReport(O(), ownerReportInput.parse({ action: "save", isEnabled: true, hour: 8 }));
    expect(await getOwnerReportSettings(O())).toMatchObject({ isEnabled: true, hour: 8, linked: true });
    expect(await runOwnerReport({ date: today, time: "08:00" })).toEqual({ recipients: 1, failed: 0 });
    sent.length = 0;
    await applyOwnerReport(O(), ownerReportInput.parse({ action: "save", isEnabled: false, hour: 21 }));
    expect(await runOwnerReport({ date: "2099-01-01", time: "21:00" })).toBeNull();
    expect(await applyOwnerReport(O(), ownerReportInput.parse({ action: "sendNow" }))).toEqual({ sent: true });
    expect(sent.map((s) => String(s.chat_id))).toEqual(["700"]);
    expect(() => ownerReportInput.parse({ action: "save", isEnabled: true, hour: 23 })).toThrow();
    const m = new pg.Client({ connectionString: appUrl() });
    // the app role cannot start a run outside the scheduler
    try {
      await m.connect();
      await expect(m.query("select * from owner_report_start(current_date, '21:00')")).rejects.toThrow(/cron only/);
    } finally { await m.end().catch(() => {}); }
  });
});
