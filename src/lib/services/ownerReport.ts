import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import { getFinance } from "@/lib/services/finance";
import { dayCashCount } from "@/lib/services/cashCount";
import { quietCustomers } from "@/lib/services/quietCustomers";
import { monthSummary, monthSummaryText, prevMonth } from "@/lib/services/monthSummary";
import { priceCheck } from "@/lib/services/bookCost";
import { actionButtons, todayActions, type TodayAction } from "@/lib/services/todayActions";
import { dayBoard } from "@/lib/services/attendance";
import { sendPayslips } from "@/lib/services/payslips";
import { listDebts } from "@/lib/services/payments";
import { getProductionQueue } from "@/lib/services/production";
import { getTaskBoard, getPayroll } from "@/lib/services/payroll";
import { getWarehouse } from "@/lib/services/warehouse";
import { isLinked, sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { nowTashkent, todayTashkent } from "@/lib/services/messages";
import { getSalesPlan, type SalesPlan } from "@/lib/services/salesTarget";

/**
 * PO 27.11.2026 (033): every evening (default 21:00) the Owner gets one Telegram message with the day and the overall
 * state — orders, money, cash, debts, production, work waiting for approval, low stock, salary owed. The numbers are
 * read with the Owner's own rights, so the report shows exactly what the Owner sees in the app.
 */
export interface OwnerReport {
  date: string;
  newOrders: number; newOrdersTiyin: number;
  paymentsTiyin: number; otherIncomeTiyin: number; expenseTiyin: number;
  cashTiyin: number; debtTiyin: number; debtOrgs: number;
  waiting: number; printing: number; readyToday: number;
  tasksWaiting: number; tasksLate: number;
  lowStock: string[]; salaryOwedTiyin: number;
  /** 042: open orders due today or tomorrow, and those already late */
  dueSoon: number; dueLate: number;
  /** 046: was the cash counted that day, and the difference of the last count */
  cashCount?: { diffTiyin: number } | null;
  /** 049: regular customers who went quiet and were not called in the last two weeks */
  quietToCall?: number;
  /** PO 30.11.2026: books selling at a loss or below the wanted margin at today's costs */
  thinMargin?: { loss: number; low: number; minPct: number };
  /** PO 30.11.2026: «Bugungi ishlar» — what to do, most urgent first */
  actions?: TodayAction[];
  /** 069: the month's sales target */
  plan?: SalesPlan;
  /** 055: who came today */
  attendance?: { came: number; total: number; late: number };
}

export async function buildOwnerReport(ctx: Ctx, date: string): Promise<OwnerReport> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  const isTest = localTestMode();
  const day = { from: date, to: date };
  const [fin, debts, queue, board, wh, pay] = await Promise.all([
    getFinance(ctx, day, 1), listDebts(ctx, { onlyOpen: true }), getProductionQueue(ctx), getTaskBoard(ctx), getWarehouse(ctx, "MATERIAL"), getPayroll(ctx, day),
  ]);
  const counts = await withContext(ctx, async (db) => (await db.query(
    `select
       (select count(*) from orders o join organizations g on g.id = o.org_id
         where g.is_test = $1 and o.status <> 'CANCELLED' and (o.created_at at time zone 'Asia/Tashkent')::date = $2::date) as n,
       (select coalesce(sum(o.total_tiyin), 0) from orders o join organizations g on g.id = o.org_id
         where g.is_test = $1 and o.status <> 'CANCELLED' and (o.created_at at time zone 'Asia/Tashkent')::date = $2::date) as s,
       (select count(distinct e.order_id) from order_status_events e join orders o on o.id = e.order_id join organizations g on g.id = o.org_id
         where g.is_test = $1 and e.to_status = 'READY' and (e.changed_at at time zone 'Asia/Tashkent')::date = $2::date) as ready,
       (select count(*) from orders o join organizations g on g.id = o.org_id
         where g.is_test = $1 and o.status in ('NEW', 'CONFIRMED', 'PRINTING') and o.due_date between $2::date and $2::date + 1) as due_soon,
       (select count(*) from orders o join organizations g on g.id = o.org_id
         where g.is_test = $1 and o.status in ('NEW', 'CONFIRMED', 'PRINTING') and o.due_date < $2::date) as due_late`,
    [isTest, date])).rows[0]);
  return {
    date,
    newOrders: Number(counts.n), newOrdersTiyin: Number(counts.s),
    paymentsTiyin: fin.totals.paymentsTiyin, otherIncomeTiyin: fin.totals.incomeTiyin - fin.totals.paymentsTiyin, expenseTiyin: fin.totals.expenseTiyin,
    cashTiyin: fin.accounts.reduce((s, a) => s + a.balanceTiyin, 0),
    debtTiyin: debts.reduce((s, d) => s + Math.max(0, d.remainingTiyin), 0), debtOrgs: debts.filter((d) => d.remainingTiyin > 0).length,
    waiting: queue.waiting.length, printing: queue.printing.length, readyToday: Number(counts.ready),
    tasksWaiting: board.tasks.filter((x) => x.status === "DONE").length, tasksLate: board.tasks.filter((x) => x.late).length,
    lowStock: wh.items.filter((i) => i.low).map((i) => `${i.name} (${i.stock} ${i.unit})`),
    salaryOwedTiyin: pay.people.reduce((s, p) => s + Math.max(0, p.owedTiyin), 0),
    dueSoon: Number(counts.due_soon), dueLate: Number(counts.due_late),
    cashCount: await dayCashCount(ctx, date),
    quietToCall: (await quietCustomers(ctx, date)).filter((c) => !c.calledRecently).length,
    actions: await todayActions(ctx, date),
    plan: await getSalesPlan(ctx, date).catch(() => undefined),
    attendance: await dayBoard(ctx, date).then((d) => ({ came: d.rows.filter((r) => r.checkIn).length, total: d.rows.length, late: d.rows.filter((r) => r.late).length })),
    thinMargin: await priceCheck(ctx).then((p) => ({ loss: p.rows.filter((x) => x.level === "LOSS").length, low: p.rows.filter((x) => x.level === "LOW").length, minPct: p.minMarginPct })),
  };
}

const base = () => (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
export function ownerReportText(r: OwnerReport): string {
  const L = (key: string, p: Record<string, string | number> = {}) => t(`ownerReport.${key}`, p);
  const lines = [
    L("title", { date: formatDate(r.date) }),
    "",
    L("orders", { n: r.newOrders, sum: formatUZS(r.newOrdersTiyin) }),
    ...(r.plan?.targetTiyin ? [L("plan", { sold: formatUZS(r.plan.soldTiyin), target: formatUZS(r.plan.targetTiyin), p: r.plan.pct ?? 0 }),
      (r.plan.pct ?? 0) >= 100 ? L("planDone") : L("planNeed", { sum: formatUZS(r.plan.needPerDayTiyin ?? 0), n: r.plan.daysLeft })
        + (r.plan.forecastTiyin != null ? " · " + L("planPace", { sum: formatUZS(r.plan.forecastTiyin) }) : "")] : []),
    L("money", { in: formatUZS(r.paymentsTiyin + r.otherIncomeTiyin), out: formatUZS(r.expenseTiyin) }),
    ...(r.otherIncomeTiyin ? [L("otherIncome", { sum: formatUZS(r.otherIncomeTiyin) })] : []),
    "",
    L("cash", { sum: formatUZS(r.cashTiyin) }),
    ...(r.cashCount === undefined ? [] : [!r.cashCount ? L("cashNone") : r.cashCount.diffTiyin === 0 ? L("cashOk")
      : L("cashDiff", { sum: (r.cashCount.diffTiyin > 0 ? "+" : "−") + formatUZS(Math.abs(r.cashCount.diffTiyin)) })]),
    L("debts", { sum: formatUZS(r.debtTiyin), n: r.debtOrgs }),
    L("salary", { sum: formatUZS(r.salaryOwedTiyin) }),
    "",
    L("production", { waiting: r.waiting, printing: r.printing, ready: r.readyToday }),
    L("tasks", { waiting: r.tasksWaiting, late: r.tasksLate }),
    ...(r.attendance && r.attendance.came > 0 ? [L("attendance", { c: r.attendance.came, n: r.attendance.total, l: r.attendance.late })] : []),
    ...(r.dueSoon || r.dueLate ? [L("due", { soon: r.dueSoon, late: r.dueLate })] : []),
    ...(r.quietToCall ? [L("quiet", { n: r.quietToCall })] : []),
    ...(r.thinMargin && r.thinMargin.loss + r.thinMargin.low > 0 ? [L("thinMargin", { n: r.thinMargin.loss + r.thinMargin.low, p: r.thinMargin.minPct, loss: r.thinMargin.loss })] : []),
    r.lowStock.length ? L("lowStock", { list: r.lowStock.slice(0, 5).join(", ") + (r.lowStock.length > 5 ? " …" : "") }) : L("stockOk"),
    "",
    ...(r.actions && r.actions.length
      ? [L("todo"), ...r.actions.map((a, k) => `${k + 1}. ${a.icon} ${a.text}`), ""]
      : r.actions ? [L("todoNone"), ""] : []),
    `${base()}/internal`,
  ];
  return lines.join("\n");
}

/** the scheduled run (called with the other daily messages): once a day at the Owner's hour */
export async function runOwnerReport(at: { date: string; time: string } = { date: todayTashkent(), time: nowTashkent() }): Promise<{ recipients: number; failed: number } | null> {
  if (!telegramConfigured()) return null;
  const cron = { zone: "cron" as const };
  const owners = await withContext(cron, async (db) =>
    (await db.query("select user_id, chat_id from owner_report_start($1::date, $2::time)", [at.date, at.time])).rows as { user_id: string; chat_id: string }[]);
  if (!owners.length) return null;
  let failed = 0;
  let slipsSent = false;
  for (const o of owners) {
    try {
      const rep = await buildOwnerReport({ zone: "internal", userId: o.user_id }, at.date);
      if (!(await sendMessage(String(o.chat_id), ownerReportText(rep), actionButtons(rep.actions ?? [])))) failed++;
      // PO 30.11.2026: on the 1st — «Oy yakuni» of the month that just ended
      if (at.date.endsWith("-01")) {
        await sendMessage(String(o.chat_id), monthSummaryText(await monthSummary({ zone: "internal", userId: o.user_id }, prevMonth(at.date.slice(0, 7)), at.date)));
        // PO 1.12.2026: and every staff member's payslip of that month — once, whoever the Owners are
        if (!slipsSent) { slipsSent = true; await sendPayslips({ zone: "internal", userId: o.user_id }, prevMonth(at.date.slice(0, 7))).catch((e) => console.warn("payslips failed:", (e as Error).message)); }
      }
    } catch (e) {
      failed++;
      console.warn("owner report failed:", (e as Error).message);
    }
  }
  await withContext(cron, (db) => db.query("select owner_report_finish($1::date, $2, $3)", [at.date, owners.length, failed]));
  return { recipients: owners.length, failed };
}

// ---- the setting (Owner only) ----
export interface OwnerReportSettings { isEnabled: boolean; hour: number; lastSent: string | null; linked: boolean; configured: boolean }
export async function getOwnerReportSettings(ctx: Ctx): Promise<OwnerReportSettings> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  const tg = telegramConfigured();
  const r = await withContext(ctx, async (db) => (await db.query(
    "select s.is_enabled, extract(hour from s.send_time)::int as h, (select max(run_date)::text from owner_report_runs) as last from owner_report_settings s where id = 1")).rows[0]);
  return { isEnabled: r?.is_enabled ?? true, hour: r?.h ?? 21, lastSent: r?.last ?? null, linked: tg ? await isLinked(ctx) : false, configured: tg };
}
export const ownerReportInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), isEnabled: z.boolean(), hour: z.number().int().min(6, "06:00 dan").max(22, "22:00 gacha") }),
  z.object({ action: z.literal("sendNow") }),
]);
export async function applyOwnerReport(ctx: Ctx, a: z.infer<typeof ownerReportInput>): Promise<{ sent?: boolean }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  if (a.action === "save") {
    await withContext(ctx, async (db) => {
      await db.query("update owner_report_settings set is_enabled = $1, send_time = make_time($2, 0, 0), updated_by = $3, updated_at = now() where id = 1",
        [a.isEnabled, a.hour, ctx.userId]);
      await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "owner_report.settings", entity: "owner_report_settings", entityId: "1", details: { is_enabled: a.isEnabled, hour: a.hour } });
    });
    return {};
  }
  // «Hozir sinab ko‘rish»: today's report to the person's own chat now (the evening one still goes as usual)
  const chat = await withContext(ctx, async (db) => (await db.query("select chat_id from telegram_links where user_id = $1 and org_id is null", [ctx.userId])).rows[0]?.chat_id);
  if (!chat) return { sent: false };
  const rep = await buildOwnerReport(ctx, todayTashkent());
  return { sent: await sendMessage(String(chat), ownerReportText(rep), actionButtons(rep.actions ?? [])) };
}
