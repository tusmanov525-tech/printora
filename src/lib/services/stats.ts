import { withContext, type Ctx } from "@/lib/db";
import { DEBT_STATUSES } from "@/lib/services/payments";
import { localTestMode } from "@/lib/testMode";

/**
 * Presentation demo (PO 10.11.2026): dashboard and report figures for PRINTORA staff.
 * Read-only. Test and real data are never added together: in local test mode the figures cover
 * test organisations only, otherwise real organisations only (PO 2026-11-09, strict separation).
 * "Sales" = orders from CONFIRMED on — the same statuses that count toward debt (D-41).
 * Days are calendar days in Asia/Tashkent.
 */
const TZ = "Asia/Tashkent";

export interface Kpis {
  total: number; today: number; byStatus: Record<string, number>;
  salesTiyin: number; paidTiyin: number; customers: number; isTest: boolean;
}
export interface DayRow { day: string; salesTiyin: number; orders: number }
export interface TopBook { bookId: string; title: string; subject: string | null; level: string | null; copies: number; revenueTiyin: number }

function internalOnly(ctx: Ctx) {
  if (ctx.zone !== "internal") throw new Error("stats are for PRINTORA staff only");
}

export async function dashboardStats(ctx: Ctx, opts: { days?: number; months?: number; top?: number } = {}) {
  internalOnly(ctx);
  const isTest = localTestMode();
  const days = Math.min(Math.max(opts.days ?? 14, 1), 92);
  const months = Math.min(Math.max(opts.months ?? 6, 1), 24);
  const top = Math.min(Math.max(opts.top ?? 5, 1), 50);
  return withContext(ctx, async (db) => {
    const k = (await db.query(
      `select count(*)::int as total,
              count(*) filter (where (o.created_at at time zone '${TZ}')::date = (now() at time zone '${TZ}')::date)::int as today,
              coalesce(sum(o.total_tiyin) filter (where o.status = any($2::text[])), 0) as sales
         from orders o join organizations g on g.id = o.org_id where g.is_test = $1`, [isTest, DEBT_STATUSES])).rows[0];
    const st = (await db.query(
      `select o.status, count(*)::int n from orders o join organizations g on g.id = o.org_id where g.is_test = $1 group by 1`, [isTest])).rows;
    const paid = (await db.query(
      `select coalesce(sum(p.amount_tiyin), 0) as paid from payments p join organizations g on g.id = p.org_id
        where p.voided_at is null and g.is_test = $1`, [isTest])).rows[0].paid;
    const customers = (await db.query("select count(*)::int n from organizations where is_test = $1 and status = 'ACTIVE'", [isTest])).rows[0].n;

    const daily = (await db.query(
      `select to_char(d, 'YYYY-MM-DD') as day,
              coalesce(sum(o.total_tiyin) filter (where o.status = any($2::text[])), 0) as sales,
              count(o.id) filter (where o.status <> 'CANCELLED')::int as orders
         from generate_series((now() at time zone '${TZ}')::date - ($3::int - 1), (now() at time zone '${TZ}')::date, interval '1 day') d
         left join (orders o join organizations g on g.id = o.org_id and g.is_test = $1)
           on (o.created_at at time zone '${TZ}')::date = d::date
        group by d order by d`, [isTest, DEBT_STATUSES, days])).rows;
    const monthly = (await db.query(
      `select to_char(m, 'YYYY-MM') as day,
              coalesce(sum(o.total_tiyin) filter (where o.status = any($2::text[])), 0) as sales,
              count(o.id) filter (where o.status <> 'CANCELLED')::int as orders
         from generate_series(date_trunc('month', now() at time zone '${TZ}') - ($3::int - 1) * interval '1 month',
                              date_trunc('month', now() at time zone '${TZ}'), interval '1 month') m
         left join (orders o join organizations g on g.id = o.org_id and g.is_test = $1)
           on date_trunc('month', o.created_at at time zone '${TZ}') = m
        group by m order by m`, [isTest, DEBT_STATUSES, months])).rows;
    const topBooks = (await db.query(
      `select i.book_id, max(i.title_snapshot) as title, b.subject, b.level,
              sum(i.quantity)::int as copies, sum(i.line_total_tiyin) as revenue
         from order_items i join orders o on o.id = i.order_id join organizations g on g.id = o.org_id
         left join books b on b.id = i.book_id
        where o.status <> 'CANCELLED' and g.is_test = $1
        group by i.book_id, b.subject, b.level order by copies desc, revenue desc limit $2`, [isTest, top])).rows;

    const toDay = (r: Record<string, unknown>): DayRow => ({ day: r.day as string, salesTiyin: Number(r.sales), orders: r.orders as number });
    const kpis: Kpis = {
      total: k.total, today: k.today, byStatus: Object.fromEntries(st.map((r) => [r.status as string, r.n as number])),
      salesTiyin: Number(k.sales), paidTiyin: Number(paid), customers, isTest,
    };
    return {
      kpis,
      daily: daily.map(toDay),
      monthly: monthly.map(toDay),
      topBooks: topBooks.map((r): TopBook => ({
        bookId: r.book_id, title: (r.title as string).replace(/\s*\(TEST\)$/, ""), subject: r.subject ?? null, level: r.level ?? null,
        copies: r.copies, revenueTiyin: Number(r.revenue),
      })),
    };
  });
}
