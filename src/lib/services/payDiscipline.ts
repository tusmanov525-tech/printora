import { withContext, type Ctx } from "@/lib/db";

/**
 * PO 04.12.2026 («Yuqorida yozgan g'oyang ham yaxshi ekan»): «To‘lov intizomi» — how a customer usually pays, for PRINTORA staff.
 * Counted from what is already there (orders delivered in the last 12 months and their payments) — nothing is stored.
 *   * an order counts from the day it was delivered; it is paid on the day its payments first reached its sum;
 *   * late = paid (or still unpaid) more than PAY_TERM_DAYS after delivery (the same 10 days as in the contract, 2.3).
 */
import { PAY_TERM_DAYS } from "@/lib/payTerm";
export { PAY_TERM_DAYS };
export type PayGrade = "GOOD" | "SOMETIMES" | "OFTEN" | "NEW";
export interface PayDiscipline {
  orgId: string; grade: PayGrade;
  orders: number; paidOrders: number; avgDays: number | null;
  lateCount: number; maxLateDays: number;
  overdueNow: number; overdueTiyin: number;
}
export interface OrderPay { deliveredOn: string; paidOn: string | null; totalTiyin: number; paidTiyin: number }

const days = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);

/** pure: one customer's orders → the grade (tested on its own) */
export function gradeOf(orgId: string, rows: OrderPay[], today: string): PayDiscipline {
  let paid = 0, sumDays = 0, late = 0, maxLate = 0, overdueNow = 0, overdueTiyin = 0;
  for (const r of rows) {
    const took = r.paidOn ? Math.max(0, days(r.deliveredOn, r.paidOn)) : days(r.deliveredOn, today);
    const over = took - PAY_TERM_DAYS;
    if (r.paidOn) { paid++; sumDays += took; }
    if (over > 0) {
      late++; maxLate = Math.max(maxLate, over);
      if (!r.paidOn) { overdueNow++; overdueTiyin += Math.max(0, r.totalTiyin - r.paidTiyin); }
    }
  }
  const n = rows.length;
  const grade: PayGrade = late === 0 ? (n >= 2 ? "GOOD" : "NEW")
    : (late >= 2 && late / n >= 0.5) || maxLate >= 30 ? "OFTEN" : "SOMETIMES";
  return { orgId, grade, orders: n, paidOrders: paid, avgDays: paid ? Math.round(sumDays / paid) : null, lateCount: late, maxLateDays: maxLate, overdueNow, overdueTiyin };
}

/** staff only; orgIds = null → every customer */
export async function payDiscipline(ctx: Ctx, orgIds: string[] | null, today: string): Promise<Map<string, PayDiscipline>> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  const rows = await withContext(ctx, async (db) => (await db.query(
    `with d as (
       select o.id, o.org_id, o.total_tiyin,
              (select min((e.changed_at at time zone 'Asia/Tashkent')::date) from order_status_events e where e.order_id = o.id and e.to_status = 'DELIVERED') as delivered_on
         from orders o
        where o.status = 'DELIVERED' and o.total_tiyin > 0 and ($1::uuid[] is null or o.org_id = any($1::uuid[]))
     )
     select d.org_id, d.total_tiyin, d.delivered_on::text as delivered_on,
            (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = d.id and p.voided_at is null) as paid,
            (select min(q.paid_on)::text from (
               select p.paid_on, sum(p.amount_tiyin) over (order by p.paid_on, p.created_at, p.id) as cum
                 from payments p where p.order_id = d.id and p.voided_at is null) q where q.cum >= d.total_tiyin) as paid_on
       from d where d.delivered_on is not null and d.delivered_on >= $2::date - 365 and d.delivered_on <= $2::date`,
    [orgIds, today])).rows);
  const by = new Map<string, OrderPay[]>();
  for (const r of rows) {
    const a = by.get(r.org_id) ?? [];
    a.push({ deliveredOn: r.delivered_on, paidOn: r.paid_on, totalTiyin: Number(r.total_tiyin), paidTiyin: Number(r.paid) });
    by.set(r.org_id, a);
  }
  const out = new Map<string, PayDiscipline>();
  for (const id of orgIds ?? [...by.keys()]) out.set(id, gradeOf(id, by.get(id) ?? [], today));
  return out;
}
