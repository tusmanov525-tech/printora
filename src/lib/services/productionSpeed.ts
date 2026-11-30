import { withContext, type Ctx } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";
import { etaInputsDb } from "@/lib/services/eta";

/** 060 (PO 1.12.2026): «Ishlab chiqarish tezligi» — how long the steps take, month by month (median days), and the pace now. */
export interface SpeedMonth { month: string; orders: number; toConfirm: number | null; toPrint: number | null; printing: number | null; total: number | null; onTime: number | null }
export async function productionSpeed(ctx: Ctx): Promise<{ months: SpeedMonth[]; perDay: number; queueCopies: number }> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  return withContext(ctx, async (db) => {
    const rows = (await db.query(
      `with ev as (
         select o.id, o.created_at, o.eta_date,
                (select min(e.changed_at) from order_status_events e where e.order_id = o.id and e.to_status = 'CONFIRMED') as c,
                (select min(e.changed_at) from order_status_events e where e.order_id = o.id and e.to_status = 'PRINTING') as p,
                (select min(e.changed_at) from order_status_events e where e.order_id = o.id and e.to_status = 'READY') as r
           from orders o join organizations g on g.id = o.org_id where g.is_test = $1)
       select to_char(r at time zone 'Asia/Tashkent', 'YYYY-MM') as m, count(*)::int as n,
              percentile_cont(0.5) within group (order by extract(epoch from (c - created_at)) / 86400) as a,
              percentile_cont(0.5) within group (order by extract(epoch from (p - c)) / 86400) as b,
              percentile_cont(0.5) within group (order by extract(epoch from (r - p)) / 86400) as pr,
              percentile_cont(0.5) within group (order by extract(epoch from (r - created_at)) / 86400) as t,
              count(*) filter (where eta_date is not null and (r at time zone 'Asia/Tashkent')::date <= eta_date)::int as ok,
              count(*) filter (where eta_date is not null)::int as with_eta
         from ev where r is not null and r > now() - interval '12 months' group by 1 order by 1 desc`, [localTestMode()])).rows;
    const inp = await etaInputsDb(db, ctx);
    const d = (x: unknown) => (x == null ? null : Math.round(Number(x) * 10) / 10);
    return {
      months: rows.map((r) => ({ month: r.m, orders: r.n, toConfirm: d(r.a), toPrint: d(r.b), printing: d(r.pr), total: d(r.t), onTime: r.with_eta ? Math.round((r.ok / r.with_eta) * 100) : null })),
      perDay: Math.round(inp.perDay), queueCopies: inp.queueCopies,
    };
  });
}
