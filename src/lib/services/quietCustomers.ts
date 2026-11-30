import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { todayYmd } from "@/lib/services/finance";

/**
 * 049 (PO 30.11.2026): regular customers who went quiet. A customer counts as regular after MIN_ORDERS orders; their usual gap
 * is the average gap between their last orders (up to 6); they are «quiet» when the last order is older than twice that gap
 * and at least MIN_QUIET_DAYS days. Staff call them and write down what was said (customer_followups).
 */
export const MIN_ORDERS = 3;
export const MIN_QUIET_DAYS = 30;
const CALLED_RECENTLY_DAYS = 14;

export interface QuietCustomer {
  orgId: string; name: string; phone: string | null; orders: number; lastOrder: string; daysSince: number; usualGap: number;
  avgOrderTiyin: number; lastRating: number | null;
  lastCall: { note: string; by: string | null; at: string } | null; calledRecently: boolean;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

export async function quietCustomers(ctx: Ctx, today: string = todayYmd()): Promise<QuietCustomer[]> {
  if (ctx.zone !== "internal") return [];
  const rows = await withContext(ctx, async (db) => (await db.query(
    `select g.id, g.name, g.contact_phone,
            (select count(*) from orders o where o.org_id = g.id and o.status <> 'CANCELLED')::int as n,
            (select array_agg(d order by d desc) from (select (o.created_at at time zone 'Asia/Tashkent')::date::text as d from orders o
               where o.org_id = g.id and o.status <> 'CANCELLED' order by o.created_at desc limit 6) x) as dates,
            (select coalesce(avg(o.total_tiyin), 0) from orders o where o.org_id = g.id and o.status <> 'CANCELLED') as avg_sum,
            (select f.rating from order_feedback f where f.org_id = g.id order by f.created_at desc limit 1) as rating,
            (select json_build_object('note', c.note, 'by', u.full_name, 'at', c.created_at) from customer_followups c left join users u on u.id = c.created_by
              where c.org_id = g.id order by c.id desc limit 1) as last_call
       from organizations g
      where g.is_test = $1 and g.status = 'ACTIVE'
        and (select count(*) from orders o where o.org_id = g.id and o.status <> 'CANCELLED') >= $2`, [localTestMode(), MIN_ORDERS])).rows);
  const out: QuietCustomer[] = [];
  for (const r of rows) {
    const dates = (r.dates as string[]) ?? [];
    if (dates.length < MIN_ORDERS) continue;
    const usual = Math.max(1, Math.round(dayDiff(dates[dates.length - 1], dates[0]) / (dates.length - 1)));
    const since = dayDiff(dates[0], today);
    if (since < Math.max(MIN_QUIET_DAYS, 2 * usual)) continue;
    const call = r.last_call as { note: string; by: string | null; at: string } | null;
    out.push({
      orgId: r.id, name: r.name, phone: r.contact_phone ?? null, orders: r.n, lastOrder: dates[0], daysSince: since, usualGap: usual,
      avgOrderTiyin: Math.round(Number(r.avg_sum)), lastRating: r.rating == null ? null : Number(r.rating),
      lastCall: call ? { note: call.note, by: call.by ?? null, at: new Date(call.at).toISOString() } : null,
      calledRecently: !!call && dayDiff(new Date(call.at).toISOString().slice(0, 10), today) < CALLED_RECENTLY_DAYS,
    });
  }
  // not called yet first, then the longest overdue (against their own rhythm)
  return out.sort((a, b) => Number(a.calledRecently) - Number(b.calledRecently) || b.daysSince / b.usualGap - a.daysSince / a.usualGap);
}

export const followupInput = z.object({ orgId: z.string().uuid(), note: z.string().trim().min(3, "Nima gaplashildi — kamida 3 belgi").max(500) });
export async function addFollowup(ctx: Ctx, a: z.infer<typeof followupInput>): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  await withContext(ctx, async (db) => {
    const id = (await db.query("insert into customer_followups(org_id, note, is_test, created_by) values ($1, $2, $3, $4) returning id",
      [a.orgId, a.note, localTestMode(), ctx.userId])).rows[0].id;
    await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId: a.orgId, action: "customer.followup", entity: "customer_followups", entityId: String(id), details: {} });
  });
}
