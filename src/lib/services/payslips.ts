import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { formatUZS } from "@/lib/money";
import { getPayroll, type PayKind } from "@/lib/services/payroll";
import { monthSheet } from "@/lib/services/attendance";
import { monthEnd, monthName } from "@/lib/services/salesReport";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { t } from "@/i18n";

/**
 * PO 1.12.2026: «Ish haqi varag‘i» — each staff member's month: days at work and late (055), piece work by stage and the
 * monthly salary (030/035), what was paid in the month, and what is owed now. Sent to their own Telegram on the 1st;
 * staff with the payroll right see all and may send one again.
 */
export interface Payslip {
  userId: string; name: string; position: string | null; month: string; days: number; late: number;
  byStage: Partial<Record<PayKind, number>>; earnedTiyin: number; paidTiyin: number; owedTiyin: number; linked: boolean;
}

export async function payslips(ctx: Ctx, month: string): Promise<Payslip[]> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  const [y, m] = month.split("-").map(Number);
  const range = { from: `${month}-01`, to: monthEnd(y, m) };
  const p = await getPayroll(ctx, range);
  const att = new Map((await monthSheet(ctx, month)).map((r) => [r.userId, r]));
  const extra = await withContext(ctx, async (db) => {
    const paid = new Map((await db.query(
      "select user_id, sum(amount_tiyin) as s from salary_payments where is_test = $1 and voided_at is null and pay_date between $2::date and $3::date group by user_id",
      [localTestMode(), range.from, range.to])).rows.map((r) => [r.user_id as string, Number(r.s)]));
    const linked = new Set((await db.query("select user_id from telegram_links where org_id is null")).rows.map((r) => r.user_id as string));
    return { paid, linked };
  });
  const ids = new Set([...p.people.map((x) => x.userId), ...[...att.values()].filter((a) => a.days > 0).map((a) => a.userId)]);
  return [...ids].map((id): Payslip => {
    const pp = p.people.find((x) => x.userId === id);
    const a = att.get(id);
    return { userId: id, name: pp?.name ?? a?.name ?? "", position: pp?.position ?? null, month, days: a?.days ?? 0, late: a?.late ?? 0,
      byStage: pp?.byStage ?? {}, earnedTiyin: pp?.earnedTiyin ?? 0, paidTiyin: extra.paid.get(id) ?? 0, owedTiyin: pp?.owedTiyin ?? 0, linked: extra.linked.has(id) };
  }).filter((s) => s.earnedTiyin > 0 || s.paidTiyin > 0 || s.days > 0).sort((a, b) => a.name.localeCompare(b.name));
}

export function payslipText(s: Payslip): string {
  const work = Object.entries(s.byStage).filter(([k, v]) => k !== "MONTHLY" && v).map(([k, v]) => `${t(`pay.stage.${k}`)} ${formatUZS(v!)}`);
  const workSum = Object.entries(s.byStage).filter(([k]) => k !== "MONTHLY").reduce((a, [, v]) => a + (v ?? 0), 0);
  const L = (k: string, p: Record<string, string | number> = {}) => t(`slip.${k}`, p);
  return [
    L("tgTitle", { m: `${monthName(Number(s.month.slice(5, 7)))} ${s.month.slice(0, 4)}` }), L("tgName", { name: s.name }),
    ...(s.days ? [L("tgDays", { d: s.days, l: s.late })] : []),
    ...(workSum ? [L("tgWork", { sum: formatUZS(workSum), list: work.join(", ") })] : []),
    ...(s.byStage.MONTHLY ? [L("tgMonthly", { sum: formatUZS(s.byStage.MONTHLY) })] : []),
    L("tgEarned", { sum: formatUZS(s.earnedTiyin) }), L("tgPaid", { sum: formatUZS(s.paidTiyin) }), L("tgOwed", { sum: formatUZS(Math.max(0, s.owedTiyin)) }),
  ].join("\n");
}

/** sends the payslips of a month (all, or one person) to the staff members' own chats */
export async function sendPayslips(ctx: Ctx, month: string, userId?: string): Promise<{ sent: number; skipped: number }> {
  if (ctx.zone !== "internal" || !ctx.userId || !telegramConfigured()) return { sent: 0, skipped: 0 };
  const list = (await payslips(ctx, month)).filter((s) => !userId || s.userId === userId);
  const chats = await withContext(ctx, async (db) => new Map((await db.query("select user_id, chat_id from telegram_links where org_id is null")).rows
    .map((r) => [r.user_id as string, String(r.chat_id)])));
  let sent = 0, skipped = 0;
  for (const s of list) {
    const c = chats.get(s.userId);
    if (!c) { skipped++; continue; }
    if (await sendMessage(c, payslipText(s))) sent++; else skipped++;
  }
  await withContext(ctx, (db) => audit(db, { zone: "internal", actorUserId: ctx.userId, action: "payroll.payslips_sent", entity: "payroll", entityId: month, details: { sent, skipped, one: userId ?? null } }));
  return { sent, skipped };
}
