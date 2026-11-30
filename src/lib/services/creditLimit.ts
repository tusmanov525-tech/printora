import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { parseSomToTiyin } from "@/lib/money";
import { DEBT_STATUSES } from "@/lib/services/payments";

/**
 * 047 (PO 30.11.2026): «Qarz limiti» — how much a regular customer may owe. An order is confirmed only while
 * debt + the order stay within it (the database checks it too). Empty = no limit. PRINTORA only — never shown to customers.
 */
export interface CreditInfo { limitTiyin: number | null; debtTiyin: number; freeTiyin: number | null; suggestedTiyin: number | null }
export class CreditError extends Error { constructor(public code: "not_found", message: string) { super(message); } }

export const creditInput = z.object({
  limit: z.union([z.string(), z.number(), z.null()]).transform((v, c) => {
    const s = v == null ? "" : String(v).trim();
    if (s === "") return null;
    const x = /^0+$/.test(s.replace(/\s/g, "")) ? 0 : parseSomToTiyin(s);
    if (x == null) { c.addIssue({ code: "custom", message: "Limitni so‘mda yozing, masalan 5 000 000 (bo‘sh — limitsiz)" }); return z.NEVER; }
    return x;
  }),
});

/** debt now, the limit, what is left; and a suggestion: the customer's average month of confirmed orders (last 90 days) */
export async function creditInfo(ctx: Ctx, orgId: string): Promise<CreditInfo> {
  if (ctx.zone !== "internal") throw new CreditError("not_found", "Mijoz topilmadi"); // PRINTORA only
  return withContext(ctx, async (db) => {
    const r = (await db.query(
      `select g.credit_limit_tiyin,
              (select coalesce(sum(o.total_tiyin - (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null)), 0)
                 from orders o where o.org_id = g.id and o.status = any($2::text[])) as debt,
              (select coalesce(sum(o.total_tiyin), 0) from orders o where o.org_id = g.id and o.status = any($2::text[]) and o.created_at > now() - interval '90 days') as bought
         from organizations g where g.id = $1`, [orgId, DEBT_STATUSES])).rows[0];
    if (!r) throw new CreditError("not_found", "Mijoz topilmadi");
    const limit = r.credit_limit_tiyin == null ? null : Number(r.credit_limit_tiyin);
    const debt = Number(r.debt);
    const month = Number(r.bought) / 3;
    const step = 100_000_00; // 100 000 so'm
    return { limitTiyin: limit, debtTiyin: debt, freeTiyin: limit == null ? null : limit - debt, suggestedTiyin: month > 0 ? Math.ceil(month / step) * step : null };
  });
}

export async function setCreditLimit(ctx: Ctx, orgId: string, limit: number | null): Promise<void> {
  if (ctx.zone !== "internal") throw new CreditError("not_found", "Mijoz topilmadi");
  await withContext(ctx, async (db) => {
    const r = await db.query("update organizations set credit_limit_tiyin = $2 where id = $1 returning id", [orgId, limit]);
    if (!r.rowCount) throw new CreditError("not_found", "Mijoz topilmadi");
    await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId, action: "customer.credit_limit", entity: "organization", entityId: orgId, details: { credit_limit_tiyin: limit } });
  });
}
