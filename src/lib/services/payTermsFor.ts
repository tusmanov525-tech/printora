import { withContext, type Ctx } from "@/lib/db";

/** 050: the nasiya terms for one customer — null unless PRINTORA marked them trusted and nasiya is on */
export async function payTermsFor(ctx: Ctx, orgId: string): Promise<{ markupPct: number; days: number } | null> {
  const r = await withContext(ctx, async (db) => (await db.query("select credit_markup_pct, fast_pay_days from pay_terms_for($1)", [orgId])).rows[0]);
  return r ? { markupPct: Number(r.credit_markup_pct), days: Number(r.fast_pay_days) } : null;
}
