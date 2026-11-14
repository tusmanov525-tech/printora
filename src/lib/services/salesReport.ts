import { withContext, type Ctx } from "@/lib/db";
import { DEBT_STATUSES } from "@/lib/services/payments";
import { localTestMode } from "@/lib/testMode";

/**
 * Sales report for a chosen interval (PO 14.11.2026: "Hisobotlarda interval": choose year / month / day;
 * by years; by months). Orders are counted by the day they were placed (Asia/Tashkent). "Sales" = orders from
 * CONFIRMED on (same rule as debt, D-41); the order count leaves out cancelled orders. Test and real data are
 * never added together (same rule as the dashboard).
 */
const TZ = "Asia/Tashkent";
export type Group = "day" | "month" | "year";
export interface Period { key: string; orders: number; salesTiyin: number; copies: number }
export interface ReportRange { from: string; to: string; group: Group }

const iso = (d: Date) => d.toISOString().slice(0, 10);
export const todayYmd = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const valid = (s: string | undefined | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && iso(new Date(s + "T00:00:00Z")) === s;
const MAX_POINTS = { day: 400, month: 240, year: 50 } as const;

/** Cleans up what came from the address bar: valid dates, from ≤ to, a sensible grouping for the length. Default: this month by days. */
export function normalizeRange(q: { from?: string | null; to?: string | null; group?: string | null }, today = todayYmd()): ReportRange {
  let to = valid(q.to) ? q.to : today;
  let from = valid(q.from) ? q.from : to.slice(0, 8) + "01";
  if (from > to) [from, to] = [to, from];
  if (from < "2020-01-01") from = "2020-01-01";
  if (to < from) to = from;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  let group: Group = q.group === "year" || q.group === "month" || q.group === "day" ? q.group : days > 62 ? (days > 800 ? "year" : "month") : "day";
  if (group === "day" && days > MAX_POINTS.day) group = "month";
  if (group === "month" && days > MAX_POINTS.month * 31) group = "year";
  return { from, to, group };
}

export async function salesReport(ctx: Ctx, range: ReportRange, top = 20) {
  if (ctx.zone !== "internal") throw new Error("reports are for PRINTORA staff only");
  const isTest = localTestMode();
  const { from, to, group } = range;
  const fmt = group === "day" ? "YYYY-MM-DD" : group === "month" ? "YYYY-MM" : "YYYY";
  const day = `(o.created_at at time zone '${TZ}')::date`;
  return withContext(ctx, async (db) => {
    const periods = (await db.query(
      `with p as (select generate_series(date_trunc($4, $2::date::timestamp), date_trunc($4, $3::date::timestamp), ('1 ' || $4)::interval) as start),
            o as (select o.id, o.status, o.total_tiyin, date_trunc($4, ${day}::timestamp) as bucket,
                         (select coalesce(sum(i.quantity), 0) from order_items i where i.order_id = o.id) as copies
                    from orders o join organizations g on g.id = o.org_id
                   where g.is_test = $1 and ${day} between $2::date and $3::date)
       select to_char(p.start, '${fmt}') as key,
              count(o.id) filter (where o.status <> 'CANCELLED')::int as orders,
              coalesce(sum(o.total_tiyin) filter (where o.status = any($5::text[])), 0) as sales,
              coalesce(sum(o.copies) filter (where o.status = any($5::text[])), 0)::int as copies
         from p left join o on o.bucket = p.start group by p.start order by p.start`,
      [isTest, from, to, group, DEBT_STATUSES])).rows
      .map((r): Period => ({ key: r.key, orders: r.orders, salesTiyin: Number(r.sales), copies: r.copies }));
    const st = (await db.query(
      `select o.status, count(*)::int n from orders o join organizations g on g.id = o.org_id
        where g.is_test = $1 and ${day} between $2::date and $3::date group by 1`, [isTest, from, to])).rows;
    const paid = (await db.query(
      `select coalesce(sum(p.amount_tiyin), 0) as paid from payments p join organizations g on g.id = p.org_id
        where p.voided_at is null and g.is_test = $1 and p.paid_on between $2::date and $3::date`, [isTest, from, to])).rows[0].paid;
    const books = (await db.query(
      `select i.book_id, max(i.title_snapshot) as title, b.subject, b.level, sum(i.quantity)::int as copies, sum(i.line_total_tiyin) as revenue
         from order_items i join orders o on o.id = i.order_id join organizations g on g.id = o.org_id left join books b on b.id = i.book_id
        where o.status = any($4::text[]) and g.is_test = $1 and ${day} between $2::date and $3::date
        group by i.book_id, b.subject, b.level order by copies desc, revenue desc limit $5`, [isTest, from, to, DEBT_STATUSES, Math.min(Math.max(top, 1), 200)])).rows;
    const years = (await db.query(
      `select distinct extract(year from ${day})::int as y from orders o join organizations g on g.id = o.org_id where g.is_test = $1 order by 1 desc`, [isTest])).rows.map((r) => r.y as number);
    return {
      range, isTest, periods,
      totals: { orders: periods.reduce((s, p) => s + p.orders, 0), salesTiyin: periods.reduce((s, p) => s + p.salesTiyin, 0), copies: periods.reduce((s, p) => s + p.copies, 0), paidTiyin: Number(paid) },
      byStatus: Object.fromEntries(st.map((r) => [r.status as string, r.n as number])) as Record<string, number>,
      topBooks: books.map((r) => ({ title: String(r.title).replace(/\s*\(TEST\)$/, ""), subject: (r.subject as string) ?? null, level: (r.level as string) ?? null, copies: r.copies as number, revenueTiyin: Number(r.revenue) })),
      years: years.length ? years : [Number(todayYmd().slice(0, 4))],
    };
  });
}

const MONTHS = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
/** "2026-11-14" → "14.11.2026"; "2026-11" → "Noyabr 2026"; "2026" → "2026-yil" */
export function periodLabel(key: string): string {
  if (key.length === 10) return `${key.slice(8, 10)}.${key.slice(5, 7)}.${key.slice(0, 4)}`;
  if (key.length === 7) return `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  return `${key}-yil`;
}
export const monthName = (m: number) => MONTHS[m - 1];
/** last day of a month, e.g. (2026, 2) → "2026-02-28" */
export const monthEnd = (y: number, m: number) => iso(new Date(Date.UTC(y, m, 0)));
