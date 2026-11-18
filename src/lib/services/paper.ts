import { z } from "zod";
import type { PoolClient } from "pg";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { parseSomToTiyin } from "@/lib/money";

/**
 * Paper types (PO 19.11.2026, migration 026): the customer chooses the paper of each book; a dearer paper adds
 * «+X so'm per page» to the book's price. The usual paper has no surcharge. The surcharge of an order line is fixed
 * when the order is placed (pages × per-page surcharge, added to the unit price).
 */
export interface PaperType { id: string; name: string; itemId: string | null; itemName: string | null; surchargePerPageTiyin: number; isDefault: boolean; isActive: boolean }

export class PaperError extends Error {
  constructor(public code: "forbidden" | "not_found" | "invalid" | "name_taken", message: string) { super(message); }
}

/** surcharge for one copy of a book */
export const paperSurcharge = (perPageTiyin: number, pages: number | null) => (pages ? perPageTiyin * pages : 0);

export async function loadPaperTypes(db: PoolClient): Promise<PaperType[]> {
  const r = await db.query(
    `select p.id, p.name, p.item_id, i.name as item_name, p.surcharge_per_page_tiyin, p.is_default, p.is_active
       from paper_types p left join wh_items i on i.id = p.item_id
      order by p.is_active desc, p.is_default desc, p.surcharge_per_page_tiyin, p.name`);
  return r.rows.map((x) => ({ id: x.id, name: x.name, itemId: x.item_id ?? null, itemName: x.item_name ?? null,
    surchargePerPageTiyin: Number(x.surcharge_per_page_tiyin), isDefault: x.is_default, isActive: x.is_active }));
}

/** customers: the active list; staff: everything */
export async function listPaperTypes(ctx: Ctx): Promise<PaperType[]> {
  return withContext(ctx, (db) => loadPaperTypes(db));
}

const som = z.union([z.string(), z.number()]).transform((v, c) => {
  if (String(v).trim() === "") return 0;
  const t = parseSomToTiyin(String(v));
  if (t == null || t > 1_000_000) { c.addIssue({ code: z.ZodIssueCode.custom, message: "1 bet uchun qo‘shimcha narxni to‘g‘ri kiriting (0 — 10 000 so‘m)" }); return z.NEVER; }
  return t;
});
export const paperAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), id: z.string().uuid().optional(), name: z.string().trim().min(2, "Kamida 2 belgi").max(80),
    itemId: z.union([z.literal(""), z.string().uuid()]).optional().transform((v) => (v ? v : null)), surchargePerPage: som, isActive: z.boolean() }),
  z.object({ action: z.literal("setDefault"), id: z.string().uuid() }),
]);
export type PaperAction = z.infer<typeof paperAction>;

export async function applyPaperAction(ctx: Ctx, a: PaperAction): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new PaperError("forbidden", "Faqat PRINTORA xodimi");
  try {
    await withContext(ctx, async (db) => {
      if (a.action === "save") {
        if (a.itemId && !(await db.query("select 1 from wh_items where id = $1 and kind = 'MATERIAL'", [a.itemId])).rowCount) throw new PaperError("not_found", "Ombordagi mahsulot topilmadi");
        let id = a.id;
        if (id) {
          const cur = await db.query("select is_default from paper_types where id = $1", [id]);
          if (!cur.rowCount) throw new PaperError("not_found", "Topilmadi");
          if (cur.rows[0].is_default && !a.isActive) throw new PaperError("invalid", "Asosiy qog‘ozni yashirib bo‘lmaydi — avval boshqasini asosiy qiling");
          await db.query("update paper_types set name = $2, item_id = $3, surcharge_per_page_tiyin = $4, is_active = $5, updated_at = now() where id = $1",
            [id, a.name, a.itemId, a.surchargePerPage, a.isActive]);
        } else {
          const first = !(await db.query("select 1 from paper_types")).rowCount; // the first paper type becomes the default
          id = (await db.query("insert into paper_types(name, item_id, surcharge_per_page_tiyin, is_active, is_default) values ($1, $2, $3, $4, $5) returning id",
            [a.name, a.itemId, a.surchargePerPage, a.isActive || first, first])).rows[0].id as string;
        }
        await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "paper.save", entity: "paper_types", entityId: id, details: { name: a.name, surcharge_per_page_tiyin: a.surchargePerPage, is_active: a.isActive } });
      } else {
        const r = await db.query("select is_active from paper_types where id = $1", [a.id]);
        if (!r.rowCount) throw new PaperError("not_found", "Topilmadi");
        if (!r.rows[0].is_active) throw new PaperError("invalid", "Yashirilgan qog‘ozni asosiy qilib bo‘lmaydi");
        await db.query("update paper_types set is_default = false, updated_at = now() where is_default and id <> $1", [a.id]);
        await db.query("update paper_types set is_default = true, updated_at = now() where id = $1", [a.id]);
        await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "paper.default", entity: "paper_types", entityId: a.id, details: {} });
      }
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new PaperError("name_taken", "Bunday nomli qog‘oz bor");
    throw e;
  }
}
