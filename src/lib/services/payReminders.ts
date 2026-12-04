import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { formatUZS } from "@/lib/money";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { nowTashkent, todayTashkent } from "@/lib/services/messages";
import { PAY_TERM_DAYS } from "@/lib/services/payDiscipline";
import { t } from "@/i18n";
import { payReminderText, type Line } from "@/lib/payReminderText";

/**
 * 072 (PO 04.12.2026): «To‘lov eslatmasi» — the bot reminds a customer about an unpaid delivered order: some days before the
 * term (10 days after delivery) ends, on the first day it is late, then every N days until paid. One message per customer a
 * day (its orders together), with a «Hisob-kitob varag‘i» button. From 10:00, by the scheduled job; off at first.
 */
export interface PayReminderSettings { isEnabled: boolean; daysBefore: number; repeatDays: number; textSoon: string; textLate: string }
export interface PayReminderLogRow { sentOn: string; orgId: string; orgName: string; code: string; kind: "SOON" | "LATE" | "AGAIN"; dueOn: string; remainingTiyin: number; chats: number }
export interface PayReminderAdmin { s: PayReminderSettings; log: PayReminderLogRow[]; optout: { orgId: string; orgName: string }[] }

export const payReminderInput = z.object({
  isEnabled: z.boolean(),
  daysBefore: z.coerce.number().int().min(1, "Kamida 1 kun").max(PAY_TERM_DAYS - 1, `Ko‘pi bilan ${PAY_TERM_DAYS - 1} kun`),
  repeatDays: z.coerce.number().int().min(3, "Kamida 3 kun").max(30, "Ko‘pi bilan 30 kun"),
  textSoon: z.string().trim().min(5, "Matn juda qisqa").max(400, "Matn juda uzun"),
  textLate: z.string().trim().min(5, "Matn juda qisqa").max(400, "Matn juda uzun"),
});
export const optoutInput = z.object({ orgId: z.string().uuid(), off: z.boolean() });

export async function getPayReminderAdmin(ctx: Ctx): Promise<PayReminderAdmin> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  return withContext(ctx, async (db) => {
    const r = (await db.query("select * from pay_reminder_settings where id = 1")).rows[0];
    const log = (await db.query(
      `select x.sent_on::text as sent_on, x.org_id, g.name, g.order_prefix, o.org_number, x.kind, x.due_on::text as due_on, x.remaining_tiyin, x.chats
         from pay_reminders_sent x join organizations g on g.id = x.org_id join orders o on o.id = x.order_id
        where x.is_test = $1 order by x.sent_at desc, x.id desc limit 60`, [localTestMode()])).rows;
    const optout = (await db.query(
      "select x.org_id, g.name from pay_reminder_optout x join organizations g on g.id = x.org_id where g.is_test = $1 order by g.name", [localTestMode()])).rows;
    return {
      s: { isEnabled: r?.is_enabled ?? false, daysBefore: r?.days_before ?? 3, repeatDays: r?.repeat_days ?? 7, textSoon: r?.text_soon ?? "", textLate: r?.text_late ?? "" },
      log: log.map((x) => ({ sentOn: x.sent_on, orgId: x.org_id, orgName: x.name, code: orderCode(x.order_prefix, x.org_number), kind: x.kind,
        dueOn: x.due_on, remainingTiyin: Number(x.remaining_tiyin), chats: x.chats })),
      optout: optout.map((x) => ({ orgId: x.org_id, orgName: x.name })),
    };
  });
}

export async function savePayReminder(ctx: Ctx, a: z.infer<typeof payReminderInput>): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  await withContext(ctx, async (db) => {
    await db.query(
      "update pay_reminder_settings set is_enabled = $1, days_before = $2, repeat_days = $3, text_soon = $4, text_late = $5, updated_by = $6, updated_at = now() where id = 1",
      [a.isEnabled, a.daysBefore, a.repeatDays, a.textSoon, a.textLate, ctx.userId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "telegram.pay_reminder", entity: "pay_reminder_settings", entityId: "1",
      details: { isEnabled: a.isEnabled, daysBefore: a.daysBefore, repeatDays: a.repeatDays } });
  });
}

/** is this customer left out? */
export async function isOptedOut(ctx: Ctx, orgId: string): Promise<boolean> {
  return withContext(ctx, async (db) => !!(await db.query("select 1 from pay_reminder_optout where org_id = $1", [orgId])).rowCount);
}

export async function setOptout(ctx: Ctx, a: z.infer<typeof optoutInput>): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  await withContext(ctx, async (db) => {
    if (a.off) await db.query("insert into pay_reminder_optout(org_id, created_by) values ($1, $2) on conflict (org_id) do nothing", [a.orgId, ctx.userId]);
    else await db.query("delete from pay_reminder_optout where org_id = $1", [a.orgId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId: a.orgId, action: "telegram.pay_reminder_optout", entity: "organizations", entityId: a.orgId, details: { off: a.off } });
  });
}

/** how many customers got a reminder that day (for «Bugungi ishlar») */
export async function remindedToday(ctx: Ctx, date: string): Promise<number> {
  return withContext(ctx, async (db) => Number((await db.query(
    "select count(distinct org_id)::int as n from pay_reminders_sent where sent_on = $1::date and is_test = $2", [date, localTestMode()])).rows[0].n));
}

/** the scheduled job: from 10:00, once a day per order; one message per customer chat */
export async function runPayReminders(at: { date: string; time: string } = { date: todayTashkent(), time: nowTashkent() }): Promise<{ customers: number; orders: number; failed: number } | null> {
  if (!telegramConfigured() || at.time < "10:00") return null;
  const { rows, s } = await withContext({ zone: "cron" }, async (db) => ({
    rows: (await db.query(
      "select org_id, org_name, order_id, order_prefix, org_number, kind, due_on::text as due_on, remaining_tiyin, chat_id from pay_reminder_start($1::date, $2)",
      [at.date, localTestMode()])).rows,
    s: (await db.query("select text_soon, text_late from pay_reminder_settings where id = 1")).rows[0],
  }));
  if (!rows.length) return null;
  const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const byOrg = new Map<string, { name: string; chats: Set<string>; lines: Map<string, Line> }>();
  for (const r of rows) {
    const g = byOrg.get(r.org_id) ?? { name: r.org_name, chats: new Set<string>(), lines: new Map<string, Line>() };
    g.chats.add(String(r.chat_id));
    g.lines.set(r.order_id, { code: orderCode(r.order_prefix, r.org_number), kind: r.kind, dueOn: r.due_on, remainingTiyin: Number(r.remaining_tiyin) });
    byOrg.set(r.org_id, g);
  }
  let failed = 0, orders = 0;
  for (const [orgId, g] of byOrg) {
    const lines = [...g.lines.values()].sort((a, b) => a.dueOn.localeCompare(b.dueOn));
    orders += lines.length;
    const text = payReminderText({ orgName: g.name, lead: lines.some((l) => l.kind !== "SOON") ? s?.text_late ?? "" : s?.text_soon ?? "", lines, today: at.date });
    const kb = { inline_keyboard: [[{ text: t("prem.tgButton"), url: `${base}/statement/${orgId}` }]] };
    for (const chat of g.chats) {
      try { if (!(await sendMessage(chat, text, kb))) failed++; } catch { failed++; }
    }
  }
  return { customers: byOrg.size, orders, failed };
}
