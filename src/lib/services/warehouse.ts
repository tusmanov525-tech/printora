import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { parseSomToTiyin } from "@/lib/money";
import { todayYmd } from "@/lib/services/finance";

/**
 * «Ombor» (PO 18.11.2026, migration 023): materials and finished books. Stock = IN − OUT ± ADJUST, never below zero
 * (the database checks). An arrival may also be written to «Moliya» as an expense, linked to it. Nothing is edited
 * or deleted — a wrong movement is voided with a reason. Test and real data are never mixed.
 */
export type WhKind = "MATERIAL" | "BOOK";
export interface WhItem { id: string; kind: WhKind; name: string; unit: string; minQty: number; stock: number; low: boolean; isActive: boolean; subject: string | null }
export interface WhMove {
  id: string; itemId: string; itemName: string; unit: string; kind: "IN" | "OUT" | "ADJUST"; qty: number; counted: number | null;
  costTiyin: number | null; supplier: string | null; orderId: string | null; orderCode: string | null; financeEntryId: string | null;
  date: string; note: string | null; by: string | null; voidedAt: Date | null; voidReason: string | null;
}
export interface WarehouseData {
  kind: WhKind; items: WhItem[]; moves: WhMove[];
  books: { id: string; title: string; subject: string }[];          // catalogue books not yet in the warehouse (BOOK tab)
  expenseCategories: { id: string; name: string }[];
  lowCount: { MATERIAL: number; BOOK: number };
}

export class WarehouseError extends Error {
  constructor(public code: "forbidden" | "not_found" | "invalid" | "not_enough" | "name_taken" | "stale", message: string) { super(message); }
}
const staffOnly = (ctx: Ctx) => { if (ctx.zone !== "internal" || !ctx.userId) throw new WarehouseError("forbidden", "Faqat PRINTORA xodimi"); };
const n = (v: unknown) => Number(v ?? 0);

export async function getWarehouse(ctx: Ctx, kind: WhKind): Promise<WarehouseData> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const it = await db.query(
      `select i.id, i.kind, coalesce(i.name, regexp_replace(b.title, '\\s*\\(TEST\\)$', '')) as name, coalesce(i.unit, 'dona') as unit, i.min_qty, i.is_active,
              b.subject, wh_stock(i.id, $1) as stock
         from wh_items i left join books b on b.id = i.book_id
        where i.book_id is null or b.is_test = $1
        order by i.is_active desc, 2`, [isTest]);
    const all: WhItem[] = it.rows.map((r) => {
      const stock = n(r.stock), minQty = n(r.min_qty);
      return { id: r.id, kind: r.kind, name: r.name, unit: r.unit, minQty, stock, low: r.is_active && minQty > 0 && stock <= minQty, isActive: r.is_active, subject: r.subject ?? null };
    });
    const items = all.filter((i) => i.kind === kind).sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name));
    const mv = await db.query(
      `select m.id, m.item_id, coalesce(i.name, regexp_replace(b.title, '\\s*\\(TEST\\)$', '')) as item_name, coalesce(i.unit, 'dona') as unit, m.kind, m.qty, m.counted,
              m.cost_tiyin, m.supplier, m.order_id, g.order_prefix, o.org_number, m.finance_entry_id, to_char(m.move_date, 'YYYY-MM-DD') as d, m.note,
              u.full_name as by, m.voided_at, m.void_reason
         from wh_moves m join wh_items i on i.id = m.item_id left join books b on b.id = i.book_id
         left join orders o on o.id = m.order_id left join organizations g on g.id = o.org_id
         left join users u on u.id = m.created_by
        where m.is_test = $1 and i.kind = $2 order by m.move_date desc, m.id desc limit 200`, [isTest, kind]);
    const books = kind === "BOOK" ? (await db.query(
      `select b.id, regexp_replace(b.title, '\\s*\\(TEST\\)$', '') as title, b.subject from books b
        where b.is_test = $1 and b.org_id is null and b.is_active and not exists (select 1 from wh_items i where i.book_id = b.id)
        order by b.subject, b.title`, [isTest])).rows : [];
    const cats = (await db.query("select id, name from finance_categories where kind = 'EXPENSE' and is_active order by name")).rows;
    return {
      kind, items, books: books.map((b) => ({ id: b.id, title: b.title, subject: b.subject })),
      expenseCategories: cats.map((c) => ({ id: c.id, name: c.name })),
      lowCount: { MATERIAL: all.filter((i) => i.kind === "MATERIAL" && i.low).length, BOOK: all.filter((i) => i.kind === "BOOK" && i.low).length },
      moves: mv.rows.map((r) => ({
        id: String(r.id), itemId: r.item_id, itemName: r.item_name, unit: r.unit, kind: r.kind, qty: n(r.qty), counted: r.counted != null ? n(r.counted) : null,
        costTiyin: r.cost_tiyin != null ? n(r.cost_tiyin) : null, supplier: r.supplier ?? null, orderId: r.order_id ?? null,
        orderCode: r.order_prefix ? orderCode(r.order_prefix, r.org_number) : null, financeEntryId: r.finance_entry_id != null ? String(r.finance_entry_id) : null,
        date: r.d, note: r.note ?? null, by: r.by ?? null, voidedAt: r.voided_at ?? null, voidReason: r.void_reason ?? null,
      })),
    };
  });
}

// ---- actions ----
const qty = z.union([z.string(), z.number()]).transform((v, c) => {
  const s = String(v).replace(/[\s ]/g, "").replace(",", ".");
  if (!/^\d{1,10}(\.\d{1,3})?$/.test(s) || Number(s) <= 0) { c.addIssue({ code: z.ZodIssueCode.custom, message: "Miqdorni to‘g‘ri kiriting" }); return z.NEVER; }
  return Number(s);
});
const qty0 = z.union([z.string(), z.number()]).transform((v, c) => {
  const s = String(v).replace(/[\s ]/g, "").replace(",", ".");
  if (!/^\d{1,10}(\.\d{1,3})?$/.test(s)) { c.addIssue({ code: z.ZodIssueCode.custom, message: "Sonni to‘g‘ri kiriting" }); return z.NEVER; }
  return Number(s);
});
const som = z.union([z.string(), z.number()]).optional().transform((v, c) => {
  if (v === undefined || String(v).trim() === "") return null;
  const t = parseSomToTiyin(String(v));
  if (t == null || t <= 0) { c.addIssue({ code: z.ZodIssueCode.custom, message: "Summani to‘g‘ri kiriting" }); return z.NEVER; }
  return t;
});
const text = (max: number) => z.string().trim().max(max).optional().transform((s) => (s ? s : null));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sana noto‘g‘ri").refine((s) => s <= todayYmd(), "Kelajakdagi sana bo‘lmaydi");

export const warehouseAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("addMaterial"), name: z.string().trim().min(2, "Kamida 2 belgi").max(120), unit: z.string().trim().min(1, "Birligini yozing").max(20), minQty: qty0 }),
  z.object({ action: z.literal("addBook"), bookId: z.string().uuid("Kitobni tanlang"), minQty: qty0 }),
  z.object({ action: z.literal("editItem"), id: z.string().uuid(), minQty: qty0, isActive: z.boolean() }),
  z.object({ action: z.literal("in"), itemId: z.string().uuid(), qty, date, supplier: text(200), note: text(500), cost: som,
    toFinance: z.object({ account: z.enum(["CASH", "BANK", "CARD"]), categoryId: z.string().uuid("Chiqim turini tanlang") }).optional() }),
  z.object({ action: z.literal("out"), itemId: z.string().uuid(), qty, date, orderCode: text(20), note: text(500) }),
  z.object({ action: z.literal("count"), itemId: z.string().uuid(), counted: qty0, expected: qty0, date, note: z.string().trim().min(3, "Farq sababini yozing").max(500) }),
  z.object({ action: z.literal("void"), id: z.string().regex(/^\d{1,18}$/), reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
]).superRefine((v, c) => {
  if (v.action === "in" && v.toFinance && v.cost == null) c.addIssue({ code: z.ZodIssueCode.custom, message: "Moliyaga yozish uchun narxini kiriting", path: ["cost"] });
});
export type WarehouseAction = z.infer<typeof warehouseAction>;

const PG: Record<string, [WarehouseError["code"], string]> = {
  wh_moves_not_below_zero: ["not_enough", "Omborda buncha yo‘q"],
  wh_moves_void_below_zero: ["not_enough", "Bekor qilib bo‘lmaydi: qoldiq minusga tushib qoladi (bu kirimdan keyin chiqim bo‘lgan)"],
  wh_moves_adjust_stale: ["stale", "Shu orada qoldiq o‘zgardi — sahifani yangilab, qayta sanang"],
  wh_moves_not_future: ["invalid", "Kelajakdagi sana bo‘lmaydi"],
};

/** canFinance: the caller may write to «Moliya» (finance.manage) — needed to link an arrival to an expense or to void a linked one. */
export async function applyWarehouseAction(ctx: Ctx, a: WarehouseAction, opts: { canFinance: boolean } = { canFinance: false }): Promise<void> {
  staffOnly(ctx);
  if (a.action === "in" && a.toFinance && !opts.canFinance) throw new WarehouseError("forbidden", "Moliyaga yozish uchun huquq yo‘q");
  const isTest = localTestMode();
  try {
    await withContext(ctx, async (db) => {
      const log = (action: string, entity: string, id: string, details: Record<string, unknown>) =>
        audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: `warehouse.${action}`, entity, entityId: id, details });
      const item = async (id: string) => {
        const r = await db.query("select i.id, i.kind, i.is_active from wh_items i left join books b on b.id = i.book_id where i.id = $1 and (i.book_id is null or b.is_test = $2)", [id, isTest]);
        if (!r.rowCount) throw new WarehouseError("not_found", "Topilmadi");
        return r.rows[0] as { id: string; kind: WhKind; is_active: boolean };
      };
      const whole = (kind: WhKind, x: number) => { if (kind === "BOOK" && !Number.isInteger(x)) throw new WarehouseError("invalid", "Kitob soni butun bo‘lsin"); };
      switch (a.action) {
        case "addMaterial": {
          const id = (await db.query("insert into wh_items(kind, name, unit, min_qty) values ('MATERIAL', $1, $2, $3) returning id", [a.name, a.unit, a.minQty])).rows[0].id;
          await log("item_add", "wh_items", id, { name: a.name, unit: a.unit });
          break;
        }
        case "addBook": {
          const b = await db.query("select 1 from books where id = $1 and is_test = $2 and org_id is null", [a.bookId, isTest]);
          if (!b.rowCount) throw new WarehouseError("not_found", "Kitob topilmadi");
          whole("BOOK", a.minQty);
          const id = (await db.query("insert into wh_items(kind, book_id, min_qty) values ('BOOK', $1, $2) returning id", [a.bookId, a.minQty])).rows[0].id;
          await log("item_add", "wh_items", id, { book_id: a.bookId });
          break;
        }
        case "editItem": {
          await item(a.id);
          await db.query("update wh_items set min_qty = $2, is_active = $3 where id = $1", [a.id, a.minQty, a.isActive]);
          await log("item_edit", "wh_items", a.id, { min_qty: a.minQty, is_active: a.isActive });
          break;
        }
        case "in": {
          const i = await item(a.itemId);
          if (!i.is_active) throw new WarehouseError("invalid", "Bu mahsulot yashirilgan");
          whole(i.kind, a.qty);
          let fin: string | null = null;
          if (a.toFinance) {
            const c = await db.query("select 1 from finance_categories where id = $1 and kind = 'EXPENSE' and is_active", [a.toFinance.categoryId]);
            if (!c.rowCount) throw new WarehouseError("invalid", "Chiqim turini tanlang");
            fin = String((await db.query(
              `insert into finance_entries(kind, account, category_id, amount_tiyin, entry_date, note, is_test, created_by)
               values ('EXPENSE', $1, $2, $3, $4::date, $5, $6, $7) returning id`,
              [a.toFinance.account, a.toFinance.categoryId, a.cost, a.date, `Omborga kirim${a.supplier ? ` · ${a.supplier}` : ""}${a.note ? ` · ${a.note}` : ""}`.slice(0, 500), isTest, ctx.userId])).rows[0].id);
          }
          const id = (await db.query(
            `insert into wh_moves(item_id, kind, qty, cost_tiyin, supplier, finance_entry_id, move_date, note, is_test, created_by)
             values ($1, 'IN', $2, $3, $4, $5, $6::date, $7, $8, $9) returning id`,
            [a.itemId, a.qty, a.cost, a.supplier, fin, a.date, a.note, isTest, ctx.userId])).rows[0].id;
          await log("in", "wh_moves", String(id), { item_id: a.itemId, qty: a.qty, finance_entry_id: fin });
          break;
        }
        case "out": {
          const i = await item(a.itemId);
          whole(i.kind, a.qty);
          let orderId: string | null = null;
          if (a.orderCode) {
            const m = /^([A-Za-z]{2,4})-(\d{1,9})$/.exec(a.orderCode.trim());
            const o = m ? await db.query("select o.id from orders o join organizations g on g.id = o.org_id where g.order_prefix = $1 and o.org_number = $2 and g.is_test = $3",
              [m[1].toUpperCase(), Number(m[2]), isTest]) : null;
            if (!o?.rowCount) throw new WarehouseError("not_found", "Bunday buyurtma topilmadi (masalan: ILM-000008)");
            orderId = o.rows[0].id;
          }
          const id = (await db.query(
            "insert into wh_moves(item_id, kind, qty, order_id, move_date, note, is_test, created_by) values ($1, 'OUT', $2, $3, $4::date, $5, $6, $7) returning id",
            [a.itemId, a.qty, orderId, a.date, a.note, isTest, ctx.userId])).rows[0].id;
          await log("out", "wh_moves", String(id), { item_id: a.itemId, qty: a.qty, order_id: orderId });
          break;
        }
        case "count": {
          const i = await item(a.itemId);
          whole(i.kind, a.counted);
          await db.query("select 1 from wh_items where id = $1 for update", [a.itemId]);
          const stock = n((await db.query("select wh_stock($1, $2) s", [a.itemId, isTest])).rows[0].s);
          if (Math.abs(stock - a.expected) > 1e-9) throw new WarehouseError("stale", PG.wh_moves_adjust_stale[1]);
          const diff = Math.round((a.counted - stock) * 1000) / 1000;
          if (diff === 0) throw new WarehouseError("invalid", "Farq yo‘q — sanalgan son omborda yozilgani bilan bir xil");
          const id = (await db.query(
            "insert into wh_moves(item_id, kind, qty, counted, move_date, note, is_test, created_by) values ($1, 'ADJUST', $2, $3, $4::date, $5, $6, $7) returning id",
            [a.itemId, diff, a.counted, a.date, a.note, isTest, ctx.userId])).rows[0].id;
          await log("count", "wh_moves", String(id), { item_id: a.itemId, counted: a.counted, diff });
          break;
        }
        case "void": {
          const r = await db.query(
            "update wh_moves set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null and is_test = $4 returning finance_entry_id",
            [a.id, ctx.userId, a.reason, isTest]);
          if (!r.rowCount) throw new WarehouseError("not_found", "Yozuv topilmadi yoki allaqachon bekor qilingan");
          const fin = r.rows[0].finance_entry_id;
          if (fin != null && !opts.canFinance) throw new WarehouseError("forbidden", "Bu kirim Moliyaga ham yozilgan — bekor qilish uchun Moliya huquqi kerak");
          if (fin != null) {
            await db.query("update finance_entries set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null",
              [fin, ctx.userId, `Ombor kirimi bekor qilindi: ${a.reason}`.slice(0, 500)]);
          }
          await log("void", "wh_moves", a.id, { reason: a.reason, finance_entry_id: fin });
          break;
        }
      }
    });
  } catch (e) {
    const err = e as { code?: string; constraint?: string };
    if (err.code === "23505") throw new WarehouseError("name_taken", "Bu allaqachon omborda bor");
    const m = err.constraint ? PG[err.constraint] : undefined;
    if (m) throw new WarehouseError(m[0], m[1]);
    throw e;
  }
}
