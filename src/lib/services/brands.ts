import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";

/**
 * 063 (PO 02.12.2026): a brand groups branches. Each branch stays its own customer (own orders, own account);
 * a book attached to one branch is shared by all branches of its brand.
 */
export interface BrandInfo { brand: { id: string; name: string } | null; branches: { id: string; name: string }[]; brands: { id: string; name: string; count: number }[] }
export const brandInput = z.object({
  brandId: z.union([z.literal(""), z.string().uuid()]).optional().nullable().transform((v) => v || null),
  newName: z.string().trim().max(200).optional().transform((v) => v || null),
});

const strip = (s: string) => String(s).replace(/\s*\(TEST\)$/, "");

export async function brandInfo(ctx: Ctx, orgId: string): Promise<BrandInfo | null> {
  if (ctx.zone !== "internal") return null;
  return withContext(ctx, async (db) => {
    const o = (await db.query("select g.brand_id, g.is_test, b.name from organizations g left join brands b on b.id = g.brand_id where g.id = $1", [orgId])).rows[0];
    if (!o) return null;
    const branches = o.brand_id ? (await db.query("select id, name from organizations where brand_id = $1 and id <> $2 order by name", [o.brand_id, orgId])).rows : [];
    const brands = (await db.query("select b.id, b.name, (select count(*) from organizations g where g.brand_id = b.id)::int as n from brands b where b.is_test = $1 order by b.name", [o.is_test])).rows;
    return {
      brand: o.brand_id ? { id: o.brand_id, name: o.name } : null,
      branches: branches.map((r) => ({ id: r.id, name: strip(r.name) })),
      brands: brands.map((r) => ({ id: r.id, name: r.name, count: r.n })),
    };
  });
}

export async function setBrand(ctx: Ctx, orgId: string, a: z.infer<typeof brandInput>): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  await withContext(ctx, async (db) => {
    const o = (await db.query("select brand_id, is_test from organizations where id = $1 for update", [orgId])).rows[0];
    if (!o) throw new Error("Mijoz topilmadi");
    let brandId = a.brandId;
    if (a.newName) {
      const ex = (await db.query("select id from brands where is_test = $1 and lower(btrim(name)) = lower(btrim($2))", [o.is_test, a.newName])).rows[0];
      brandId = ex ? ex.id : (await db.query("insert into brands(name, is_test, created_by) values ($1, $2, $3) returning id", [a.newName, o.is_test, ctx.userId])).rows[0].id;
    } else if (brandId) {
      if (!(await db.query("select 1 from brands where id = $1 and is_test = $2", [brandId, o.is_test])).rowCount) throw new Error("Brend topilmadi");
    }
    if ((o.brand_id ?? null) === brandId) return;
    await db.query("update organizations set brand_id = $2 where id = $1", [orgId, brandId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId, action: "org.brand", entity: "organization", entityId: orgId, details: { old: o.brand_id ?? null, new: brandId } });
  });
}
