import { withContext, type Ctx } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";
import { customerStatement, statementInput } from "@/lib/services/statement";

/**
 * 064 (PO 02.12.2026): «Brend bo‘yicha hisob-kitob» — every branch of a brand on one sheet for a period: debt at the start,
 * books taken, paid, debt at the end (the same numbers as each branch's own statement). Accounts stay per branch.
 * Staff see every branch; a customer user only the branches they are a member of.
 */
export interface BrandRow { orgId: string; name: string; prefix: string; openingTiyin: number; billedTiyin: number; paidTiyin: number; closingTiyin: number; orders: number }
export interface BrandStatement {
  brand: { id: string; name: string }; from: string; to: string; rows: BrandRow[];
  totals: { openingTiyin: number; billedTiyin: number; paidTiyin: number; closingTiyin: number; orders: number };
  /** a customer sees only the branches they are a member of (the database does not show it the others, not even their number) */
  partial: boolean;
}

export async function brandStatement(ctx: Ctx, brandId: string, period: { from: string; to: string }, memberOrgIds?: string[]): Promise<BrandStatement | null> {
  const { from, to } = statementInput.parse(period);
  if (ctx.zone !== "internal" && ctx.zone !== "workspace") return null;
  if (ctx.zone === "workspace" && !memberOrgIds?.length) return null;
  const found = await withContext(ctx, async (db) => {
    const b = (await db.query("select id, name, is_test from brands where id = $1", [brandId])).rows[0];
    if (!b) return null;
    const orgs = (await db.query("select id, name from organizations where brand_id = $1 and ($2::uuid[] is null or id = any($2::uuid[])) order by name",
      [brandId, ctx.zone === "workspace" ? memberOrgIds : null])).rows as { id: string; name: string }[];
    return { b, orgs };
  });
  if (!found || (ctx.zone === "internal" && found.b.is_test !== localTestMode()) || !found.orgs.length) return null;
  const rows: BrandRow[] = [];
  for (const o of found.orgs) {
    // each branch read as itself — a customer through its own membership, staff as staff
    const c: Ctx = ctx.zone === "workspace" ? { zone: "workspace", userId: ctx.userId, orgId: o.id } : ctx;
    const st = await customerStatement(c, o.id, { from, to });
    if (!st) continue;
    rows.push({ orgId: o.id, name: st.org.name.replace(/\s*\(TEST\)$/, ""), prefix: st.org.prefix, openingTiyin: st.openingTiyin, billedTiyin: st.billedTiyin,
      paidTiyin: st.paidTiyin, closingTiyin: st.closingTiyin, orders: st.lines.filter((l) => l.kind === "ORDER").length });
  }
  if (!rows.length) return null;
  const sum = (k: keyof Omit<BrandRow, "orgId" | "name" | "prefix">) => rows.reduce((s, r) => s + r[k], 0);
  return {
    brand: { id: found.b.id, name: String(found.b.name) }, from, to, rows,
    totals: { openingTiyin: sum("openingTiyin"), billedTiyin: sum("billedTiyin"), paidTiyin: sum("paidTiyin"), closingTiyin: sum("closingTiyin"), orders: sum("orders") },
    partial: ctx.zone === "workspace",
  };
}

/** the brand of the active branch when the user is a member of two or more of its branches (for the customer's link) */
export async function myBrandLink(ctx: Ctx, memberOrgIds: string[]): Promise<string | null> {
  if (ctx.zone !== "workspace" || !ctx.orgId || memberOrgIds.length < 2) return null;
  return withContext(ctx, async (db) => {
    const r = (await db.query(
      `select g.brand_id from organizations g where g.id = $1 and g.brand_id is not null
          and (select count(*) from organizations x where x.brand_id = g.brand_id and x.id = any($2::uuid[])) >= 2`, [ctx.orgId, memberOrgIds])).rows[0];
    return r?.brand_id ?? null;
  });
}
