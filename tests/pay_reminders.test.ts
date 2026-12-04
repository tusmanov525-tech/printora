/** 072_pay_reminders (PO 04.12.2026): the bot reminds customers about debts — 10 days after delivery is the term. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { paymentInput, recordPayment } from "@/lib/services/payments";
import { getPayReminderAdmin, payReminderInput, remindedToday, runPayReminders, savePayReminder, setOptout } from "@/lib/services/payReminders";
import { todayActions } from "@/lib/services/todayActions";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id?: string | number; text?: string; reply_markup?: { inline_keyboard?: { url?: string }[][] } }[];
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try {
    await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
    const r = await c.query(sql, args); await c.query("commit"); return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { await c.end(); }
}
const T = todayYmd();
const day = (n: number) => new Date(Date.parse(T + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const I = () => ({ zone: "internal" as const, userId: f.admin });
const settings = (x: Partial<{ isEnabled: boolean; daysBefore: string; repeatDays: string }> = {}) => savePayReminder(I(), payReminderInput.parse({
  isEnabled: true, daysBefore: "3", repeatDays: "7", textSoon: "Muddat yaqin:", textLate: "Muddat o‘tdi:", ...x }));
async function delivered(org: string, user: string, daysAgo: number) {
  const { id } = await placeOrder({ zone: "workspace", orgId: org, userId: user }, org, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
  for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]]) await changeOrderStatus(I(), id, statusInput.parse({ from, to }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "READY", to: "DELIVERED", note: "topshirildi" }));
  // an earlier delivery record (the history cannot be changed; the first delivery counts)
  await asMigrator(`insert into order_status_events(order_id, org_id, from_status, to_status, changed_by, changed_at)
                    values ($1, $2, 'READY', 'DELIVERED', $3, ($4::date + time '12:00') at time zone 'Asia/Tashkent')`, [id, org, f.admin, day(-daysAgo)]);
  return id;
}
const run = (d: string) => runPayReminders({ date: d, time: "10:30" });

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  await asMigrator("truncate pay_reminders_sent; update pay_reminder_settings set is_enabled = false where id = 1");
  await asMigrator("insert into telegram_links(user_id, org_id, chat_id) values ($1, $2, 501), ($3, $4, 502)", [f.userA, f.orgA, f.userB, f.orgB]);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await asMigrator("truncate pay_reminders_sent; update pay_reminder_settings set is_enabled = false, updated_by = null where id = 1"); await resetDb(); await closePool(); });

describe("payment reminders", () => {
  it("off at first; before 10:00 nothing; then 3 days before the term, once; a customer's orders in one message with the statement button", async () => {
    const soon = await delivered(f.orgA, f.userA, 8);     // due in 2 days
    const late = await delivered(f.orgA, f.userA, 12);    // 2 days late
    expect(await run(T)).toBeNull();
    await settings();
    expect(await runPayReminders({ date: T, time: "09:30" })).toBeNull();
    expect(await run(T)).toMatchObject({ customers: 1, orders: 2, failed: 0 });
    const m = sent.filter((x) => String(x.chat_id) === "501");
    expect(m).toHaveLength(1);
    expect(m[0].text).toContain("Muddat o‘tdi:");
    expect(m[0].text).toContain("2 kun qoldi");
    expect(m[0].text).toContain("2 kun o‘tdi");
    expect(m[0].reply_markup?.inline_keyboard?.[0][0].url).toContain(`/statement/${f.orgA}`);
    // the same day again → nothing
    expect(await run(T)).toBeNull();
    const kinds = (await asMigrator("select order_id, kind from pay_reminders_sent order by kind")).rows;
    expect(kinds).toEqual([{ order_id: late, kind: "LATE" }, { order_id: soon, kind: "SOON" }]);
    expect(await remindedToday(I(), T)).toBe(1);
    expect((await todayActions(I(), T)).some((a) => a.key === "payRem")).toBe(true);
  });

  it("after the term: late once, then every N days until paid; a paid order and a left-out customer get nothing", async () => {
    await settings();
    const a = await delivered(f.orgA, f.userA, 12);
    await delivered(f.orgB, f.userB, 12);
    await setOptout(I(), { orgId: f.orgB, off: true });
    expect(await run(T)).toMatchObject({ customers: 1, orders: 1 });
    expect(await run(day(3))).toBeNull();
    expect(await run(day(7))).toMatchObject({ orders: 1 });
    expect((await asMigrator("select kind from pay_reminders_sent where order_id = $1 order by sent_on", [a])).rows.map((r) => r.kind)).toEqual(["LATE", "AGAIN"]);
    await recordPayment(I(), a, paymentInput.parse({ amount: "35 000", method: "CASH", paidOn: T }));
    expect(await run(day(14))).toBeNull();
    expect((await getPayReminderAdmin(I())).optout.map((o) => o.orgId)).toEqual([f.orgB]);
    await setOptout(I(), { orgId: f.orgB, off: false });
    expect(await run(day(15))).toMatchObject({ customers: 1 });
    expect(sent.some((x) => String(x.chat_id) === "502")).toBe(true);
  });

  it("settings: limits checked; staff only; every change in the history", async () => {
    expect(payReminderInput.safeParse({ isEnabled: true, daysBefore: "10", repeatDays: "7", textSoon: "aaaaa", textLate: "bbbbb" }).success).toBe(false);
    expect(payReminderInput.safeParse({ isEnabled: true, daysBefore: "3", repeatDays: "2", textSoon: "aaaaa", textLate: "bbbbb" }).success).toBe(false);
    await expect(setOptout({ zone: "workspace", orgId: f.orgA, userId: f.userA } as never, { orgId: f.orgA, off: true })).rejects.toThrow();
    await settings({ isEnabled: false });
    expect((await getPayReminderAdmin(I())).s).toMatchObject({ isEnabled: false, daysBefore: 3, repeatDays: 7 });
    expect((await asMigrator("select count(*)::int as n from audit_log where action = 'telegram.pay_reminder'")).rows[0].n).toBe(1);
  });
});
