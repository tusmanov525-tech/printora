import { withContext, type Ctx } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { formatUZS } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { quietCustomers } from "@/lib/services/quietCustomers";
import { getWarehouse } from "@/lib/services/warehouse";
import { priceCheck } from "@/lib/services/bookCost";
import { getTaskBoard } from "@/lib/services/payroll";
import { dayCashCount } from "@/lib/services/cashCount";
import { purchasePlan } from "@/lib/services/purchasePlan";
import { listComplaints } from "@/lib/services/complaints";
import { listPurchaseOrders } from "@/lib/services/purchaseOrders";
import { budgetAlerts } from "@/lib/services/budget";
import { PAY_TERM_DAYS } from "@/lib/services/payDiscipline";
import { remindedToday } from "@/lib/services/payReminders";
import { recurringDue } from "@/lib/services/recurring";
import { equipmentAlerts } from "@/lib/services/equipment";
import { t } from "@/i18n";

/**
 * PO 30.11.2026 («1-yo‘l: Bugungi ishlar»): the Owner's report says not only the numbers but what to do — each item is one
 * concrete step with the page that does it. Rules only (no AI, nothing leaves the app). Most urgent first, at most 8.
 */
export interface TodayAction { key: string; icon: string; text: string; href: string; button: string }

// PO 04.12.2026: «Dastur ham xabarlar berishda 10 kunni hisobga olsin» — a debt is late 10 days after the books were handed over
export const OLD_DEBT_DAYS = PAY_TERM_DAYS;
export const WAITING_NEW_DAYS = 1;
export const READY_UNSENT_DAYS = 2;
const MAX = 10;
const list = (a: string[], n = 3) => a.slice(0, n).join(", ") + (a.length > n ? " …" : "");

export async function todayActions(ctx: Ctx, date: string): Promise<TodayAction[]> {
  if (ctx.zone !== "internal" || !ctx.userId) return [];
  const isTest = localTestMode();
  const out: TodayAction[] = [];
  const add = (key: string, icon: string, params: Record<string, string | number>, href: string) =>
    out.push({ key, icon, text: t(`today.${key}`, params), href, button: t(`today.btn.${key}`) });

  const q = await withContext(ctx, async (db) => {
    const orders = (await db.query(
      `select o.id, g.order_prefix, o.org_number, o.status, o.due_date::text as due,
              (o.created_at at time zone 'Asia/Tashkent')::date::text as placed,
              coalesce((select max(e.changed_at) from order_status_events e where e.order_id = o.id and e.to_status = 'READY'), o.updated_at) as ready_at,
              o.dispatched_at
         from orders o join organizations g on g.id = o.org_id
        where g.is_test = $1 and o.status in ('NEW', 'CONFIRMED', 'PRINTING', 'READY')`, [isTest])).rows;
    const pastEta = (await db.query(
      `select g.order_prefix, o.org_number from orders o join organizations g on g.id = o.org_id
        where g.is_test = $1 and o.status in ('CONFIRMED', 'PRINTING') and o.eta_date < $2::date and (o.due_date is null or o.due_date >= $2::date)`, [isTest, date])).rows;
    const debts = (await db.query(
      `select g.id, g.name, sum(o.total_tiyin - (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null)) as owed
         from orders o join organizations g on g.id = o.org_id
        where g.is_test = $1 and o.status = 'DELIVERED'
          and (select min((e.changed_at at time zone 'Asia/Tashkent')::date) from order_status_events e where e.order_id = o.id and e.to_status = 'DELIVERED') < $2::date - $3::int
        group by g.id, g.name having sum(o.total_tiyin - (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null)) > 0
        order by 3 desc`, [isTest, date, OLD_DEBT_DAYS])).rows;
    return { orders, debts, pastEta };
  });
  const code = (r: { order_prefix: string; org_number: number }) => orderCode(r.order_prefix, r.org_number);
  const days = (from: string) => Math.round((Date.parse(date + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
  const tomorrow = new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);

  // 1. late, and due today/tomorrow but not ready yet
  const open = q.orders.filter((o) => ["NEW", "CONFIRMED", "PRINTING"].includes(o.status));
  const late = open.filter((o) => o.due && o.due < date);
  if (late.length) add("late", "⏰", { n: late.length, list: list(late.map(code)) }, "/internal/production");
  const soon = open.filter((o) => o.due && o.due >= date && o.due <= tomorrow);
  if (soon.length) add("soon", "🔜", { n: soon.length, list: list(soon.map(code)) }, "/internal/production");
  // 1a. 060: past the day the customer was told (the due-date ones are counted above)
  if (q.pastEta.length) add("eta", "⏱️", { n: q.pastEta.length, list: list(q.pastEta.map(code)) }, "/internal/production");
  // 1b. 056: customers' complaints without a decision
  const cmp = (await listComplaints(ctx, { openOnly: true }).catch(() => [])).filter((c) => c.status === "OPEN");
  if (cmp.length) add("complaint", "⚠️", { n: cmp.length, list: list(cmp.map((c) => `${c.orgName} (${c.orderCode})`), 2) }, "/internal/complaints");
  // review 4 (02.12.2026): a broken machine and an unpaid rent come before the routine items (the list keeps 10)
  // 066 (PO 02.12.2026): a recurring expense due today or late this month and not paid
  const rec = await recurringDue(ctx, date).catch(() => []);
  if (rec.length) add("recurring", rec.some((x) => x.status === "LATE" || x.prevUnpaid) ? "🔴" : "🔁", { n: rec.length, list: list(rec.map((x) => `${x.name} ${formatUZS(x.amountTiyin)}`), 3) }, "/internal/finance?tab=recurring");
  // 067 (PO 02.12.2026): a broken machine, a service due
  const eqs = await equipmentAlerts(ctx, date).catch(() => []);
  if (eqs.length) add("equipment", eqs.some((x) => x.broken) ? "🔴" : "🔧", { list: list(eqs.map((x) => `${x.name} — ${x.broken ? t("eq.isBroken").toLowerCase() : t("today.eqService")}`), 3) }, "/internal/equipment");
  // 2. new orders nobody confirmed
  const waiting = q.orders.filter((o) => o.status === "NEW" && days(o.placed) >= WAITING_NEW_DAYS);
  if (waiting.length) add("confirm", "🆕", { n: waiting.length, list: list(waiting.map(code)) }, "/internal/orders?status=NEW");
  // 3. ready but not sent
  const unsent = q.orders.filter((o) => o.status === "READY" && !o.dispatched_at && days(new Date(o.ready_at).toISOString().slice(0, 10)) >= READY_UNSENT_DAYS);
  if (unsent.length) add("dispatch", "🚚", { n: unsent.length, list: list(unsent.map(code)) }, "/internal/delivery");
  // 4. old debts
  if (q.debts.length) add("debt", "💰", { n: q.debts.length, d: OLD_DEBT_DAYS,
    list: list(q.debts.map((d) => `${String(d.name).replace(/\s*\(TEST\)$/, "")} ${formatUZS(Number(d.owed))}`), 2) }, "/internal/debts");
  // 5. quiet customers to call
  const quiet = (await quietCustomers(ctx, date)).filter((c) => !c.calledRecently);
  if (quiet.length) add("call", "📞", { n: quiet.length,
    list: list(quiet.map((c) => `${c.name.replace(/\s*\(TEST\)$/, "")}${c.phone ? ` (${formatPhone(c.phone)})` : ""}`), 2) }, "/internal/quiet-customers");
  // 6. work waiting for approval
  const board = await getTaskBoard(ctx).catch(() => null);
  const toApprove = board ? board.tasks.filter((x) => x.status === "DONE").length : 0;
  if (toApprove) add("approve", "✅", { n: toApprove }, "/internal/tasks");
  // 7. materials that will run out within days (the queue and the usual use), then other low stock
  const urgent = (await purchasePlan(ctx, date).catch(() => [])).filter((r) => r.level === "URGENT" && r.buy > 0);
  if (urgent.length) add("buy", "🛒", { n: urgent.length,
    list: list(urgent.map((r) => t("today.buyItem", { name: r.name, d: r.daysLeft ?? 0, q: r.buy, unit: r.unit })), 2) }, "/internal/purchase-plan");
  const latePo = (await listPurchaseOrders(ctx, true).catch(() => [])).filter((p) => p.late);
  if (latePo.length) add("po", "🚛", { n: latePo.length, list: list(latePo.map((p) => `№${p.id} ${p.supplierName}`), 2) }, "/internal/purchase-orders");
  const low = ((await getWarehouse(ctx, "MATERIAL").catch(() => null))?.items.filter((i) => i.low) ?? []).filter((i) => !urgent.some((u) => u.itemId === i.id));
  if (low.length) add("stock", "📦", { n: low.length, list: list(low.map((i) => i.name)) }, "/internal/warehouse");
  // 8. books sold at a loss
  const loss = (await priceCheck(ctx).catch(() => null))?.rows.filter((r) => r.level === "LOSS") ?? [];
  if (loss.length) add("price", "🏷️", { n: loss.length, list: list(loss.map((r) => r.title), 2) }, "/internal/reports/prices");
  // 9. the cash box was not counted today
  // 065 (PO 02.12.2026): an expense type at 80% of its monthly limit or above (percent only)
  const bud = await budgetAlerts(ctx, date).catch(() => []);
  if (bud.length) add("budget", bud.some((x) => x.level === "OVER") ? "🔴" : "🎯", { n: bud.length, list: list(bud.map((x) => `${x.name} ${x.pct}%`), 3) }, "/internal/finance?tab=budget");
  // 072 (PO 04.12.2026): the bot reminded customers about their debt today
  const rem = await remindedToday(ctx, date).catch(() => 0);
  if (rem) add("payRem", "🔔", { n: rem }, "/internal/messages?tab=pay");
  if ((await dayCashCount(ctx, date)) === null) add("cash", "🧮", {}, "/internal/finance");
  return out.slice(0, MAX);
}

/** Telegram buttons (one per row) — only for a real https address (Telegram refuses others) */
export function actionButtons(actions: TodayAction[]): unknown | undefined {
  const base = (process.env.APP_BASE_URL ?? "").replace(/\/+$/, "");
  if (!/^https:\/\//.test(base) || !actions.length) return undefined;
  return { inline_keyboard: actions.map((a) => [{ text: `${a.icon} ${a.button}`, url: base + a.href }]) };
}
