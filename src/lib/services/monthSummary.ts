import { withContext, type Ctx } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";
import { formatUZS } from "@/lib/money";
import { DEBT_STATUSES } from "@/lib/services/payments";
import { monthEnd, monthName, salesReport, todayYmd } from "@/lib/services/salesReport";
import { profitReport } from "@/lib/services/bookCost";
import { quietCustomers } from "@/lib/services/quietCustomers";
import { defectReport } from "@/lib/services/defects";
import { t } from "@/i18n";

/**
 * PO 30.11.2026: «Oy yakuni» — one month at a glance, compared with the month before: sales, profit, orders and copies,
 * new and quiet customers, the best customers and books, the average rating, the debt at the end of the month.
 * Same rules as the other reports (sales = confirmed orders by the day they were placed). Sent to the Owner on the 1st.
 */
export interface MonthSummary {
  month: string; from: string; to: string; partial: boolean;
  salesTiyin: number; prevSalesTiyin: number; profitTiyin: number; prevProfitTiyin: number; marginPct: number | null; profitIncomplete: boolean;
  orders: number; copies: number; newCustomers: number; quietCustomers: number;
  topCustomers: { name: string; salesTiyin: number }[]; topBooks: { title: string; copies: number }[];
  avgRating: number | null; ratings: number; debtEndTiyin: number;
  /** 051: spoiled copies of the month, by stage */
  defects: { qty: number; costTiyin: number; byStage: { stage: string; qty: number; costTiyin: number }[] };
  /** 056: complaints of the month and how many were decided */
  complaints: { total: number; decided: number };
}

const ym = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export function prevMonth(m: string): string { const [y, mo] = m.split("-").map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`; }
export function monthRange(m: string, today = todayYmd()): { from: string; to: string; partial: boolean } {
  const [y, mo] = m.split("-").map(Number);
  const end = monthEnd(y, mo);
  return { from: `${m}-01`, to: end > today ? today : end, partial: end > today };
}
export const monthLabel = (m: string) => `${monthName(Number(m.slice(5, 7)))} ${m.slice(0, 4)}`;

export async function monthSummary(ctx: Ctx, month: string, today = todayYmd()): Promise<MonthSummary> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  if (!ym(month)) throw new Error("bad month");
  const r = monthRange(month, today);
  const p = monthRange(prevMonth(month), today);
  const [sales, prevSales, profit, prevProfit] = await Promise.all([
    salesReport(ctx, { from: r.from, to: r.to, group: "month" }, 3), salesReport(ctx, { from: p.from, to: p.to, group: "month" }, 1),
    profitReport(ctx, r), profitReport(ctx, p),
  ]);
  const isTest = localTestMode();
  const x = await withContext(ctx, async (db) => (await db.query(
    `select
       (select count(*) from organizations g where g.is_test = $1 and (g.created_at at time zone 'Asia/Tashkent')::date between $2::date and $3::date)::int as new_orgs,
       (select coalesce(avg(f.rating), 0) from order_feedback f where f.is_test = $1 and (f.created_at at time zone 'Asia/Tashkent')::date between $2::date and $3::date) as avg_rating,
       (select count(*) from order_feedback f where f.is_test = $1 and (f.created_at at time zone 'Asia/Tashkent')::date between $2::date and $3::date)::int as ratings,
       (select coalesce(sum(o.total_tiyin), 0) from orders o join organizations g on g.id = o.org_id
         where g.is_test = $1 and o.status = any($4::text[]) and (o.created_at at time zone 'Asia/Tashkent')::date <= $3::date)
       - (select coalesce(sum(pm.amount_tiyin), 0) from payments pm join orders o on o.id = pm.order_id join organizations g on g.id = o.org_id
         where g.is_test = $1 and pm.voided_at is null and o.status = any($4::text[]) and pm.paid_on <= $3::date
           and (o.created_at at time zone 'Asia/Tashkent')::date <= $3::date) as debt_end`,
    [isTest, r.from, r.to, DEBT_STATUSES])).rows[0]);
  return {
    month, from: r.from, to: r.to, partial: r.partial,
    salesTiyin: sales.totals.salesTiyin, prevSalesTiyin: prevSales.totals.salesTiyin,
    profitTiyin: profit.totals.profitTiyin, prevProfitTiyin: prevProfit.totals.profitTiyin, marginPct: profit.totals.marginPct, profitIncomplete: profit.incomplete > 0,
    orders: sales.totals.orders, copies: sales.totals.copies, newCustomers: x.new_orgs, quietCustomers: (await quietCustomers(ctx, r.to)).length,
    topCustomers: [...profit.customers].sort((a, b) => b.salesTiyin - a.salesTiyin).slice(0, 3).map((c) => ({ name: c.name.replace(/\s*\(TEST\)$/, ""), salesTiyin: c.salesTiyin })),
    topBooks: sales.topBooks.slice(0, 3).map((b) => ({ title: b.title, copies: b.copies })),
    avgRating: x.ratings ? Math.round(Number(x.avg_rating) * 10) / 10 : null, ratings: x.ratings, debtEndTiyin: Number(x.debt_end),
    complaints: await withContext(ctx, async (db) => {
      const c = (await db.query(`select count(*)::int n, count(*) filter (where status <> 'OPEN')::int d from complaints
        where is_test = $1 and (created_at at time zone 'Asia/Tashkent')::date between $2::date and $3::date`, [isTest, r.from, r.to])).rows[0];
      return { total: c.n, decided: c.d };
    }),
    defects: await defectReport(ctx, r).then((d) => ({ qty: d.qty, costTiyin: d.costTiyin, byStage: d.byStage })),
  };
}

/** "↑ 12%" / "↓ 3%" / "" (no base) */
export function change(now: number, before: number): string {
  if (!before) return "";
  const p = Math.round(((now - before) / Math.abs(before)) * 100);
  return p === 0 ? "≈" : p > 0 ? `↑ ${p}%` : `↓ ${-p}%`;
}

export function monthSummaryText(s: MonthSummary): string {
  const L = (k: string, p: Record<string, string | number> = {}) => t(`month.${k}`, p);
  const prev = monthName(Number(prevMonth(s.month).slice(5, 7))).toLowerCase();
  const cmp = (a: number, b: number) => (b ? ` (${change(a, b)} ${L("vs", { m: prev })})` : "");
  const lines = [
    L("tgTitle", { m: monthLabel(s.month) }),
    "",
    L("sales", { sum: formatUZS(s.salesTiyin) }) + cmp(s.salesTiyin, s.prevSalesTiyin),
    L("profit", { sum: formatUZS(s.profitTiyin) }) + cmp(s.profitTiyin, s.prevProfitTiyin) + (s.profitIncomplete ? " *" : ""),
    L("orders", { n: s.orders, c: s.copies }),
    L("customers", { n: s.newCustomers, q: s.quietCustomers }),
    ...(s.topCustomers.length ? [L("topCustomers", { list: s.topCustomers.map((c) => c.name).join(", ") })] : []),
    ...(s.topBooks.length ? [L("topBooks", { list: s.topBooks.map((b) => `${b.title} (${b.copies})`).join(", ") })] : []),
    ...(s.avgRating != null ? [L("rating", { r: s.avgRating, n: s.ratings })] : []),
    L("debt", { sum: formatUZS(s.debtEndTiyin) }),
    ...(s.defects.qty ? [L("defects", { n: s.defects.qty, sum: formatUZS(s.defects.costTiyin) })] : []),
    ...(s.complaints.total ? [L("complaints", { n: s.complaints.total, d: s.complaints.decided })] : []),
    ...(s.profitIncomplete ? ["", L("incomplete")] : []),
    "",
    `${(process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "")}/internal/reports/month?m=${s.month}`,
  ];
  return lines.join("\n");
}
