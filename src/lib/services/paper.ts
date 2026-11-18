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
export interface PaperType { id: string; name: string; itemId: string | null; itemName: string | null; surchargePerPageTiyin: number; isDefault: boolean; isActive: boolean; formatId: string; formatCode: "A4" | "A5" }
/** 027 (PO 19.11.2026): A4 = the book's price; A5 = a percentage of it that PRINTORA sets */
export interface BookFormat {
  id: string; code: "A4" | "A5"; pricePct: number; sheetShare: number; isDefault: boolean; isActive: boolean;
  /** 028 (PO 19.11.2026): the cover added to every copy — a cover service of the price calculator, at today's price */
  coverItemId: string | null; coverName: string | null; coverTiyin: number | null;
}

export class PaperError extends Error {
  constructor(public code: "forbidden" | "not_found" | "invalid" | "name_taken", message: string) { super(message); }
}

/** surcharge for one copy of a book */
export const paperSurcharge = (perPageTiyin: number, pages: number | null) => (pages ? perPageTiyin * pages : 0);
/** 027: the book's price in a format — a percentage of the A4 price, rounded to whole so'm */
export const formatPrice = (priceTiyin: number, pct: number) => Math.round((priceTiyin * pct) / 100 / 100) * 100;

export async function loadFormats(db: PoolClient): Promise<BookFormat[]> {
  const r = await db.query(
    `select f.id, f.code, f.price_pct, f.sheet_share, f.is_default, f.is_active, f.cover_item_id, i.name as cover_name,
            (select p.price_tiyin from price_item_prices p where p.item_id = f.cover_item_id and p.valid_from <= (now() at time zone 'Asia/Tashkent')::date order by p.valid_from desc limit 1) as cover_price
       from book_formats f left join price_items i on i.id = f.cover_item_id order by f.sort`);
  return r.rows.map((x) => ({ id: x.id, code: x.code, pricePct: x.price_pct, sheetShare: Number(x.sheet_share), isDefault: x.is_default, isActive: x.is_active,
    coverItemId: x.cover_item_id ?? null, coverName: x.cover_name ?? null, coverTiyin: x.cover_price != null ? Number(x.cover_price) : null }));
}
export async function listFormats(ctx: Ctx): Promise<BookFormat[]> {
  return withContext(ctx, (db) => loadFormats(db));
}

export async function loadPaperTypes(db: PoolClient): Promise<PaperType[]> {
  const r = await db.query(
    `select p.id, p.name, p.item_id, i.name as item_name, p.surcharge_per_page_tiyin, p.is_default, p.is_active, p.format_id, f.code as format_code
       from paper_types p left join wh_items i on i.id = p.item_id join book_formats f on f.id = p.format_id
      order by f.sort, p.is_active desc, p.is_default desc, p.surcharge_per_page_tiyin, p.name`);
  return r.rows.map((x) => ({ id: x.id, name: x.name, itemId: x.item_id ?? null, itemName: x.item_name ?? null,
    surchargePerPageTiyin: Number(x.surcharge_per_page_tiyin), isDefault: x.is_default, isActive: x.is_active, formatId: x.format_id, formatCode: x.format_code }));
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
  z.object({ action: z.literal("save"), id: z.string().uuid().optional(), name: z.string().trim().min(2, "Kamida 2 belgi").max(80), formatId: z.string().uuid("Formatni tanlang"),
    itemId: z.union([z.literal(""), z.string().uuid()]).optional().transform((v) => (v ? v : null)), surchargePerPage: som, isActive: z.boolean() }),
  z.object({ action: z.literal("setDefault"), id: z.string().uuid() }),
  // 027: the A5 percentage and whether customers may choose it (A4 is fixed at 100%)
  z.object({ action: z.literal("setFormat"), id: z.string().uuid(), pricePct: z.coerce.number().int("Butun son kiriting").min(10, "Kamida 10%").max(300, "Ko‘pi bilan 300%"), isActive: z.boolean(),
    coverItemId: z.union([z.literal(""), z.string().uuid()]).optional().transform((v) => (v === undefined ? undefined : v || null)) }),
]);
export type PaperAction = z.infer<typeof paperAction>;

export async function applyPaperAction(ctx: Ctx, a: PaperAction): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new PaperError("forbidden", "Faqat PRINTORA xodimi");
  try {
    await withContext(ctx, async (db) => {
      if (a.action === "setFormat") {
        const f = await db.query("select is_default from book_formats where id = $1", [a.id]);
        if (!f.rowCount) throw new PaperError("not_found", "Topilmadi");
        if (a.coverItemId && !(await db.query("select 1 from price_items where id = $1 and kind = 'COVER'", [a.coverItemId])).rowCount) throw new PaperError("not_found", "Muqova topilmadi");
        if (a.coverItemId !== undefined) await db.query("update book_formats set cover_item_id = $2, updated_at = now() where id = $1", [a.id, a.coverItemId]);
        // A4 is the base: its percentage is always 100% and it is always on — only its cover changes
        if (!f.rows[0].is_default) await db.query("update book_formats set price_pct = $2, is_active = $3, updated_at = now() where id = $1", [a.id, a.pricePct, a.isActive]);
        else if (a.pricePct !== 100 || !a.isActive) throw new PaperError("invalid", "A4 — asosiy format, uning narxi kitob narxining o‘zi (100%)");
        await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "format.save", entity: "book_formats", entityId: a.id, details: { price_pct: a.pricePct, is_active: a.isActive, cover_item_id: a.coverItemId ?? null } });
        return;
      }
      if (a.action === "save") {
        if (!(await db.query("select 1 from book_formats where id = $1", [a.formatId])).rowCount) throw new PaperError("not_found", "Format topilmadi");
        if (a.itemId && !(await db.query("select 1 from wh_items where id = $1 and kind = 'MATERIAL'", [a.itemId])).rowCount) throw new PaperError("not_found", "Ombordagi mahsulot topilmadi");
        let id = a.id;
        if (id) {
          const cur = await db.query("select is_default from paper_types where id = $1", [id]);
          if (!cur.rowCount) throw new PaperError("not_found", "Topilmadi");
          if (cur.rows[0].is_default && !a.isActive) throw new PaperError("invalid", "Asosiy qog‘ozni yashirib bo‘lmaydi — avval boshqasini asosiy qiling");
          const fmt = await db.query("select format_id from paper_types where id = $1", [id]);
          if (fmt.rows[0].format_id !== a.formatId && cur.rows[0].is_default) throw new PaperError("invalid", "Asosiy qog‘ozning formatini o‘zgartirib bo‘lmaydi — avval boshqasini asosiy qiling");
          await db.query("update paper_types set name = $2, item_id = $3, surcharge_per_page_tiyin = $4, is_active = $5, format_id = $6, updated_at = now() where id = $1",
            [id, a.name, a.itemId, a.surchargePerPage, a.isActive, a.formatId]);
        } else {
          const first = !(await db.query("select 1 from paper_types where format_id = $1", [a.formatId])).rowCount; // the first paper of a format becomes its default
          id = (await db.query("insert into paper_types(name, item_id, surcharge_per_page_tiyin, is_active, is_default, format_id) values ($1, $2, $3, $4, $5, $6) returning id",
            [a.name, a.itemId, a.surchargePerPage, a.isActive || first, first, a.formatId])).rows[0].id as string;
        }
        await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "paper.save", entity: "paper_types", entityId: id, details: { name: a.name, surcharge_per_page_tiyin: a.surchargePerPage, is_active: a.isActive } });
      } else {
        const r = await db.query("select is_active, format_id from paper_types where id = $1", [a.id]);
        if (!r.rowCount) throw new PaperError("not_found", "Topilmadi");
        if (!r.rows[0].is_active) throw new PaperError("invalid", "Yashirilgan qog‘ozni asosiy qilib bo‘lmaydi");
        await db.query("update paper_types set is_default = false, updated_at = now() where is_default and id <> $1 and format_id = $2", [a.id, r.rows[0].format_id]);
        await db.query("update paper_types set is_default = true, updated_at = now() where id = $1", [a.id]);
        await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "paper.default", entity: "paper_types", entityId: a.id, details: {} });
      }
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new PaperError("name_taken", "Bunday nomli qog‘oz bor");
    throw e;
  }
}
