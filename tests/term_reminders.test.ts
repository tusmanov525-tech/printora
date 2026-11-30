/** 053_term_reminders (PO 30.11.2026): before a new school term each customer gets its own reminder with its last books. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { getTermSettings, runTermReminders, saveTermSettings, termSettingsInput, termStats } from "@/lib/services/termReminders";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: string | number; text: string }[];
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  await c.query(sql, args);
  await c.query("commit"); await c.end();
}
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  vi.stubEnv("APP_BASE_URL", "https://demo.example");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  await asMigrator("insert into term_reminder_settings(id) values (1) on conflict (id) do update set is_enabled = false, term_starts = array['09-02','11-10','01-12','03-30'], days_before = 14");
  await asMigrator("insert into telegram_links(user_id, org_id, chat_id) values ($1, $2, 501)", [f.userA, f.orgA]);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
async function lastOrder() {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 25 }] }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  return id;
}

describe("term reminders", () => {
  it("off by default; switched on: 14 days before 12.01 the customer gets its books and a link, once", async () => {
    const id = await lastOrder();
    expect(await runTermReminders({ date: "2026-12-29", time: "10:00" })).toBeNull(); // switched off
    await saveTermSettings(I(), termSettingsInput.parse({ isEnabled: true, termStarts: ["01-12", "09-02"], daysBefore: "14" }));
    expect(await getTermSettings(I())).toEqual({ isEnabled: true, termStarts: ["01-12", "09-02"], daysBefore: 14 });
    expect(await runTermReminders({ date: "2026-12-28", time: "10:00" })).toBeNull(); // 15 days before — too early
    expect(await runTermReminders({ date: "2026-12-29", time: "08:30" })).toBeNull(); // not before 09:00
    expect(await runTermReminders({ date: "2026-12-29", time: "09:00" })).toEqual({ customers: 1, failed: 0 });
    const msg = sent.find((m) => String(m.chat_id) === "501")!;
    expect(msg.text).toContain("yangi chorak (12.01)");
    expect(msg.text).toContain("Book 1 — 25 dona");
    expect(msg.text).toContain(`https://demo.example/workspace/orders/${id}?reorder=1`);
    expect(await runTermReminders({ date: "2027-01-05", time: "10:00" })).toBeNull(); // same term — not twice
    expect(await runTermReminders({ date: "2027-01-12", time: "10:00" })).toBeNull(); // the term has started
  });

  it("the result shows who ordered after the reminder", async () => {
    await lastOrder();
    await saveTermSettings(I(), termSettingsInput.parse({ isEnabled: true, termStarts: ["01-12"], daysBefore: "60" }));
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
    // a term start within the next 60 days
    const d = new Date(Date.parse(today + "T00:00:00Z") + 20 * 86400000).toISOString().slice(5, 10);
    await saveTermSettings(I(), termSettingsInput.parse({ isEnabled: true, termStarts: [d], daysBefore: "30" }));
    await runTermReminders({ date: today, time: "10:00" });
    expect(await termStats(I())).toMatchObject({ sent: 1, ordered: 0 });
    await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 5 }] }));
    expect(await termStats(I())).toMatchObject({ sent: 1, ordered: 1 });
  });

  it("customers without an order or Telegram get nothing; staff only; bad dates are refused", async () => {
    await saveTermSettings(I(), termSettingsInput.parse({ isEnabled: true, termStarts: ["01-12"], daysBefore: "14" }));
    expect(await runTermReminders({ date: "2026-12-29", time: "10:00" })).toBeNull(); // no confirmed order yet
    expect(termSettingsInput.safeParse({ isEnabled: true, termStarts: ["02-30"], daysBefore: 14 }).success).toBe(false);
    expect(termSettingsInput.safeParse({ isEnabled: true, termStarts: [], daysBefore: 14 }).success).toBe(false);
    await expect(getTermSettings(A())).rejects.toThrow();
    await expect(withContext(A(), (db) => db.query("select * from term_reminder_start(current_date, true)"))).rejects.toThrow(/cron only/);
  });
});
