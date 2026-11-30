import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { nowTashkent, todayTashkent } from "@/lib/services/messages";
import { t } from "@/i18n";

/**
 * 053 (PO 30.11.2026): «Chorak oldidan eslatma» — N days before a school term each customer gets its own Telegram message
 * with the books of its last order and a link that puts them into the cart again. Sent once per customer and term,
 * in the morning (from 09:00), by the scheduled job.
 */
export interface TermSettings { isEnabled: boolean; termStarts: string[]; daysBefore: number }
export interface TermStats { termStart: string | null; sent: number; ordered: number; rows: { orgName: string; sentAt: string; orderedAt: string | null }[] }

const mmdd = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Sanani OO-KK ko‘rinishida yozing (masalan 09-02)")
  .refine((s) => !Number.isNaN(Date.parse(`2024-${s}T00:00:00Z`)) && new Date(`2024-${s}T00:00:00Z`).toISOString().slice(5, 10) === s, "Bunday sana yo‘q");
export const termSettingsInput = z.object({
  isEnabled: z.boolean(),
  termStarts: z.array(mmdd).min(1, "Kamida bitta sana").max(8).transform((a) => [...new Set(a)].sort()),
  daysBefore: z.coerce.number().int().min(1, "Kamida 1 kun").max(60, "Ko‘pi bilan 60 kun"),
});

export async function getTermSettings(ctx: Ctx): Promise<TermSettings> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  const r = await withContext(ctx, async (db) => (await db.query("select is_enabled, term_starts, days_before from term_reminder_settings where id = 1")).rows[0]);
  return { isEnabled: r?.is_enabled ?? false, termStarts: r?.term_starts ?? ["09-02", "11-10", "01-12", "03-30"], daysBefore: r?.days_before ?? 14 };
}
export async function saveTermSettings(ctx: Ctx, a: z.infer<typeof termSettingsInput>): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  await withContext(ctx, async (db) => {
    await db.query("update term_reminder_settings set is_enabled = $1, term_starts = $2, days_before = $3, updated_by = $4, updated_at = now() where id = 1",
      [a.isEnabled, a.termStarts, a.daysBefore, ctx.userId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "telegram.term_reminder", entity: "term_reminder_settings", entityId: "1", details: { ...a } });
  });
}

/** the last term reminded: who got it and who ordered after it */
export async function termStats(ctx: Ctx): Promise<TermStats> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  return withContext(ctx, async (db) => {
    const isTest = localTestMode();
    const last = (await db.query("select max(term_start)::text as d from term_reminders_sent where is_test = $1", [isTest])).rows[0]?.d ?? null;
    if (!last) return { termStart: null, sent: 0, ordered: 0, rows: [] };
    const rows = (await db.query(
      `select g.name, t.sent_at, (select min(o.created_at) from orders o where o.org_id = t.org_id and o.status <> 'CANCELLED' and o.created_at > t.sent_at) as ordered_at
         from term_reminders_sent t join organizations g on g.id = t.org_id where t.is_test = $1 and t.term_start = $2::date order by ordered_at nulls last, g.name`,
      [isTest, last])).rows;
    return { termStart: last, sent: rows.length, ordered: rows.filter((r) => r.ordered_at).length,
      rows: rows.map((r) => ({ orgName: r.name, sentAt: new Date(r.sent_at).toISOString(), orderedAt: r.ordered_at ? new Date(r.ordered_at).toISOString() : null })) };
  });
}

export function termReminderText(r: { orgName: string; termStart: string; items: { title: string; qty: number }[]; link: string }): string {
  const [, m, d] = r.termStart.split("-");
  const books = r.items.slice(0, 6).map((i) => t("term2.tgBook", { title: i.title, n: i.qty })).join("\n");
  return [t("term2.tgHello", { org: r.orgName.replace(/\s*\(TEST\)$/, ""), d: `${d}.${m}` }), "", t("term2.tgLast"), books, "", t("term2.tgLink"), r.link].join("\n");
}

/** the scheduled job: from 09:00, once per customer and term */
export async function runTermReminders(at: { date: string; time: string } = { date: todayTashkent(), time: nowTashkent() }): Promise<{ customers: number; failed: number } | null> {
  if (!telegramConfigured() || at.time < "09:00") return null;
  const rows = await withContext({ zone: "cron" }, async (db) => (await db.query("select org_id, org_name, term_start::text as term_start, order_id, chat_id, items from term_reminder_start($1::date, $2)", [at.date, localTestMode()])).rows);
  if (!rows.length) return null;
  const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  let failed = 0;
  for (const r of rows) {
    const text = termReminderText({ orgName: r.org_name, termStart: r.term_start as string /* text: a Date would shift a day in UTC+5 */, items: r.items ?? [],
      link: `${base}/workspace/orders/${r.order_id}?reorder=1` });
    try { if (!(await sendMessage(String(r.chat_id), text))) failed++; } catch { failed++; }
  }
  return { customers: new Set(rows.map((r) => r.org_id)).size, failed };
}
