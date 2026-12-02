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
export interface WhItem {
  id: string; kind: WhKind; name: string; unit: string; minQty: number; stock: number; low: boolean; isActive: boolean; subject: string | null;
  /** 025: usage rule — one unit is enough for yieldQty pages / books; latest purchase price per unit */
  basis: "PAGE" | "BOOK" | null; yieldQty: number | null; unitPriceTiyin: number | null;
  /** 029: sheets in one unit (1 pachka = 500 varaq) — used when printing takes paper */
  sheetsPerUnit: number | null;
}
export interface WhMove {
  id: string; itemId: string; itemName: string; unit: string; kind: "IN" | "OUT" | "ADJUST"; qty: number; counted: number | null;
  costTiyin: number | null; supplier: string | null; onCredit: boolean; orderId: string | null; orderCode: string | null; financeEntryId: string | null;
  date: string; note: string | null; by: string | null; voidedAt: Date | null; voidReason: string | null;
}
export interface WarehouseData {
  kind: WhKind; items: WhItem[]; moves: WhMove[];
  books: { id: string; title: string; subject: string }[];          // catalogue books not yet in the warehouse (BOOK tab)
  expenseCategories: { id: string; name: string }[];
  lowCount: { MATERIAL: number; BOOK: number };
  suppliers: Supplier[];                                             // 024: for the arrival form
  debtTotalTiyin: number;                                            // 024: what PRINTORA owes all suppliers
}
/** 024: a supplier and what PRINTORA owes it now */
export interface Supplier { id: string; name: string; phone: string | null; note: string | null; isActive: boolean; creditTiyin: number; paidTiyin: number; debtTiyin: number }
/** 024: «Mahsulotdan qarzlar» — one line per arrival on credit or payment */
export interface DebtRecord {
  id: string; type: "CREDIT" | "PAYMENT"; supplierId: string; supplierName: string; date: string; amountTiyin: number;
  what: string; note: string | null; by: string | null; voidedAt: Date | null; voidReason: string | null; account: string | null;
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
              b.subject, wh_stock(i.id, $1) as stock, i.usage_basis, i.usage_yield, i.sheets_per_unit,
              (select m.cost_tiyin::numeric / m.qty from wh_moves m where m.item_id = i.id and m.kind = 'IN' and m.cost_tiyin is not null
                  and m.voided_at is null and m.is_test = $1 order by m.move_date desc, m.id desc limit 1) as unit_price
         from wh_items i left join books b on b.id = i.book_id
        where i.book_id is null or b.is_test = $1
        order by i.is_active desc, 2`, [isTest]);
    const all: WhItem[] = it.rows.map((r) => {
      const stock = n(r.stock), minQty = n(r.min_qty);
      return { id: r.id, kind: r.kind, name: r.name, unit: r.unit, minQty, stock, low: r.is_active && minQty > 0 && stock <= minQty, isActive: r.is_active, subject: r.subject ?? null,
        basis: r.usage_basis ?? null, yieldQty: r.usage_yield != null ? n(r.usage_yield) : null, unitPriceTiyin: r.unit_price != null ? n(r.unit_price) : null,
        sheetsPerUnit: r.sheets_per_unit != null ? n(r.sheets_per_unit) : null };
    });
    const items = all.filter((i) => i.kind === kind).sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name));
    const mv = await db.query(
      `select m.id, m.item_id, coalesce(i.name, regexp_replace(b.title, '\\s*\\(TEST\\)$', '')) as item_name, coalesce(i.unit, 'dona') as unit, m.kind, m.qty, m.counted,
              m.cost_tiyin, m.supplier, m.on_credit, m.order_id, g.order_prefix, o.org_number, m.finance_entry_id, to_char(m.move_date, 'YYYY-MM-DD') as d, m.note,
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
    const suppliers = await loadSuppliers(db, isTest);
    return {
      suppliers, debtTotalTiyin: suppliers.reduce((s, x) => s + x.debtTiyin, 0),
      kind, items, books: books.map((b) => ({ id: b.id, title: b.title, subject: b.subject })),
      expenseCategories: cats.map((c) => ({ id: c.id, name: c.name })),
      lowCount: { MATERIAL: all.filter((i) => i.kind === "MATERIAL" && i.low).length, BOOK: all.filter((i) => i.kind === "BOOK" && i.low).length },
      moves: mv.rows.map((r) => ({
        id: String(r.id), itemId: r.item_id, itemName: r.item_name, unit: r.unit, kind: r.kind, qty: n(r.qty), counted: r.counted != null ? n(r.counted) : null,
        costTiyin: r.cost_tiyin != null ? n(r.cost_tiyin) : null, supplier: r.supplier ?? null, onCredit: r.on_credit === true, orderId: r.order_id ?? null,
        orderCode: r.order_prefix ? orderCode(r.order_prefix, r.org_number) : null, financeEntryId: r.finance_entry_id != null ? String(r.finance_entry_id) : null,
        date: r.d, note: r.note ?? null, by: r.by ?? null, voidedAt: r.voided_at ?? null, voidReason: r.void_reason ?? null,
      })),
    };
  });
}

type Q = import("pg").PoolClient;
async function loadSuppliers(db: Q, isTest: boolean): Promise<Supplier[]> {
  const r = await db.query(
    `select s.id, s.name, s.phone, s.note, s.is_active,
            coalesce((select sum(m.cost_tiyin) from wh_moves m where m.supplier_id = s.id and m.on_credit and m.is_test = $1 and m.voided_at is null), 0) as credit,
            coalesce((select sum(p.amount_tiyin) from wh_supplier_payments p where p.supplier_id = s.id and p.is_test = $1 and p.voided_at is null), 0) as paid
       from wh_suppliers s order by s.is_active desc, s.name`, [isTest]);
  return r.rows.map((x) => ({ id: String(x.id), name: String(x.name), phone: (x.phone as string) ?? null, note: (x.note as string) ?? null, isActive: x.is_active === true,
    creditTiyin: n(x.credit), paidTiyin: n(x.paid), debtTiyin: n(x.credit) - n(x.paid) }));
}

/** 024: «Mahsulotdan qarzlar» — debts to suppliers and their history (arrivals on credit, payments). */
export async function getSupplierDebts(ctx: Ctx): Promise<{ suppliers: Supplier[]; records: DebtRecord[]; debtTotalTiyin: number; expenseCategories: { id: string; name: string }[]; lowCount: { MATERIAL: number; BOOK: number } }> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const suppliers = await loadSuppliers(db, isTest);
    const credit = (await db.query(
      `select m.id, m.supplier_id, s.name as sname, to_char(m.move_date, 'YYYY-MM-DD') as d, m.cost_tiyin, m.qty,
              coalesce(i.name, regexp_replace(b.title, '\\s*\\(TEST\\)$', '')) as item, coalesce(i.unit, 'dona') as unit, m.note, u.full_name as by, m.voided_at, m.void_reason
         from wh_moves m join wh_suppliers s on s.id = m.supplier_id join wh_items i on i.id = m.item_id left join books b on b.id = i.book_id
         left join users u on u.id = m.created_by
        where m.on_credit and m.is_test = $1 order by m.move_date desc, m.id desc limit 300`, [isTest])).rows;
    const pays = (await db.query(
      `select p.id, p.supplier_id, s.name as sname, to_char(p.pay_date, 'YYYY-MM-DD') as d, p.amount_tiyin, f.account, p.note, u.full_name as by, p.voided_at, p.void_reason
         from wh_supplier_payments p join wh_suppliers s on s.id = p.supplier_id join finance_entries f on f.id = p.finance_entry_id
         left join users u on u.id = p.created_by
        where p.is_test = $1 order by p.pay_date desc, p.id desc limit 300`, [isTest])).rows;
    const fq = (x: unknown) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(n(x)).replace(/\u00a0/g, " ");
    const records: DebtRecord[] = [
      ...credit.map((r) => ({ id: String(r.id), type: "CREDIT" as const, supplierId: r.supplier_id, supplierName: r.sname, date: r.d, amountTiyin: n(r.cost_tiyin),
        what: `${r.item} — ${fq(r.qty)} ${r.unit}`, note: r.note ?? null, by: r.by ?? null, voidedAt: r.voided_at ?? null, voidReason: r.void_reason ?? null, account: null })),
      ...pays.map((r) => ({ id: String(r.id), type: "PAYMENT" as const, supplierId: r.supplier_id, supplierName: r.sname, date: r.d, amountTiyin: n(r.amount_tiyin),
        what: "", note: r.note ?? null, by: r.by ?? null, voidedAt: r.voided_at ?? null, voidReason: r.void_reason ?? null, account: r.account as string })),
    ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const cats = (await db.query("select id, name from finance_categories where kind = 'EXPENSE' and is_active order by name")).rows;
    const low = (await db.query(
      `select i.kind, count(*)::int c from wh_items i left join books b on b.id = i.book_id
        where i.is_active and i.min_qty > 0 and (i.book_id is null or b.is_test = $1) and wh_stock(i.id, $1) <= i.min_qty group by i.kind`, [isTest])).rows;
    return {
      suppliers, records, debtTotalTiyin: suppliers.reduce((s, x) => s + x.debtTiyin, 0),
      expenseCategories: cats.map((c) => ({ id: c.id, name: c.name })),
      lowCount: { MATERIAL: low.find((x) => x.kind === "MATERIAL")?.c ?? 0, BOOK: low.find((x) => x.kind === "BOOK")?.c ?? 0 },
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
  z.object({ action: z.literal("editItem"), id: z.string().uuid(), minQty: qty0, isActive: z.boolean(),
    // PO 25.11.2026: a material's name and unit can be corrected (a typo like unit «500» instead of «varaq»)
    name: z.string().trim().min(2, "Kamida 2 belgi").max(120).optional(), unit: z.string().trim().min(1, "Birligini yozing").max(20).optional(),
    // 025: usage rule for the cost price — "" = none
    usageBasis: z.enum(["PAGE", "BOOK", ""]).optional(), usageYield: z.union([z.string(), z.number()]).optional(),
    sheetsPerUnit: z.union([z.string(), z.number()]).optional() }),
  // 024: who it came from — a supplier from the list, or a new one; paid now (toFinance) or on credit (PRINTORA's debt)
  z.object({ action: z.literal("in"), itemId: z.string().uuid(), qty, date, supplierId: z.string().uuid().optional(),
    newSupplier: z.object({ name: z.string().trim().min(2, "Yetkazib beruvchi nomi — kamida 2 belgi").max(120), phone: text(30) }).optional(),
    supplier: text(200), note: text(500), cost: som,
    toFinance: z.object({ account: z.enum(["CASH", "BANK", "CARD"]), categoryId: z.string().uuid("Chiqim turini tanlang") }).optional(),
    /** 058: the arrival of an order line («Kutilayotgan kirimlar → Keldi») */
    poLineId: z.string().regex(/^\d{1,18}$/).optional() }),
  z.object({ action: z.literal("setRule"), id: z.string().uuid(), usageBasis: z.enum(["PAGE", "BOOK"]), usageYield: z.union([z.string(), z.number()]) }),
  z.object({ action: z.literal("addSupplier"), name: z.string().trim().min(2, "Kamida 2 belgi").max(120), phone: text(30), note: text(300) }),
  z.object({ action: z.literal("editSupplier"), id: z.string().uuid(), name: z.string().trim().min(2, "Kamida 2 belgi").max(120), phone: text(30), note: text(300), isActive: z.boolean() }),
  z.object({ action: z.literal("paySupplier"), supplierId: z.string().uuid(), amount: som, date, note: text(500),
    account: z.enum(["CASH", "BANK", "CARD"]), categoryId: z.string().uuid("Chiqim turini tanlang") }),
  z.object({ action: z.literal("voidPayment"), id: z.string().regex(/^\d{1,18}$/), reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
  z.object({ action: z.literal("out"), itemId: z.string().uuid(), qty, date, orderCode: text(20), note: text(500) }),
  z.object({ action: z.literal("count"), itemId: z.string().uuid(), counted: qty0, expected: qty0, date, note: z.string().trim().min(3, "Farq sababini yozing").max(500) }),
  z.object({ action: z.literal("void"), id: z.string().regex(/^\d{1,18}$/), reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
]).superRefine((v, c) => {
  if (v.action === "in" && v.toFinance && v.cost == null) c.addIssue({ code: z.ZodIssueCode.custom, message: "Moliyaga yozish uchun narxini kiriting", path: ["cost"] });
  if (v.action === "in" && v.supplierId && v.newSupplier) c.addIssue({ code: z.ZodIssueCode.custom, message: "Yetkazib beruvchini tanlang yoki yangisini yozing — ikkalasini emas", path: ["supplierId"] });
  if (v.action === "paySupplier" && v.amount == null) c.addIssue({ code: z.ZodIssueCode.custom, message: "Summani kiriting", path: ["amount"] });
});
export type WarehouseAction = z.infer<typeof warehouseAction>;

const PG: Record<string, [WarehouseError["code"], string]> = {
  wh_moves_not_below_zero: ["not_enough", "Omborda buncha yo‘q"],
  wh_moves_void_below_zero: ["not_enough", "Bekor qilib bo‘lmaydi: qoldiq minusga tushib qoladi (bu kirimdan keyin chiqim bo‘lgan)"],
  wh_moves_adjust_stale: ["stale", "Shu orada qoldiq o‘zgardi — sahifani yangilab, qayta sanang"],
  wh_moves_not_future: ["invalid", "Kelajakdagi sana bo‘lmaydi"],
  wh_supplier_payments_not_above_debt: ["invalid", "To‘lov qarzdan katta bo‘lmasin"],
  wh_supplier_payments_not_future: ["invalid", "Kelajakdagi sana bo‘lmaydi"],
  wh_moves_void_debt_below_zero: ["invalid", "Bekor qilib bo‘lmaydi: bu qarzga to‘lov qilingan. Avval «Mahsulotdan qarzlar»da to‘lovni bekor qiling."],
};

/** canFinance: the caller may write to «Moliya» (finance.manage) — needed to link an arrival to an expense or to void a linked one. */
export async function applyWarehouseAction(ctx: Ctx, a: WarehouseAction, opts: { canFinance: boolean } = { canFinance: false }): Promise<void> {
  staffOnly(ctx);
  if (a.action === "in" && a.toFinance && !opts.canFinance) throw new WarehouseError("forbidden", "Moliyaga yozish uchun huquq yo‘q");
  if ((a.action === "paySupplier" || a.action === "voidPayment") && !opts.canFinance) throw new WarehouseError("forbidden", "Qarzni to‘lash Moliyaga yoziladi — buning uchun Moliya huquqi kerak");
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
          const it = await item(a.id);
          await db.query("update wh_items set min_qty = $2, is_active = $3 where id = $1", [a.id, a.minQty, a.isActive]);
          if (it.kind === "MATERIAL" && (a.name !== undefined || a.unit !== undefined)) {
            await db.query("update wh_items set name = coalesce($2, name), unit = coalesce($3, unit) where id = $1", [a.id, a.name ?? null, a.unit ?? null]);
          }
          if (a.usageBasis !== undefined && it.kind === "MATERIAL") {
            let y: number | null = null;
            if (a.usageBasis) {
              const s = String(a.usageYield ?? "").replace(/\s/g, "").replace(",", ".");
              if (!/^\d{1,10}(\.\d{1,3})?$/.test(s) || Number(s) <= 0) throw new WarehouseError("invalid", "«Nechtaga yetadi» sonini kiriting (masalan: 10000)");
              y = Number(s);
            }
            await db.query("update wh_items set usage_basis = $2, usage_yield = $3 where id = $1", [a.id, a.usageBasis || null, y]);
          }
          if (a.sheetsPerUnit !== undefined && it.kind === "MATERIAL") {
            const s = String(a.sheetsPerUnit).replace(/\s/g, "").replace(",", ".");
            if (s !== "" && (!/^\d{1,7}(\.\d{1,3})?$/.test(s) || Number(s) <= 0)) throw new WarehouseError("invalid", "«Nechta varaq» sonini to‘g‘ri kiriting (masalan: 500)");
            await db.query("update wh_items set sheets_per_unit = $2 where id = $1", [a.id, s === "" ? null : Number(s)]);
          }
          await log("item_edit", "wh_items", a.id, { min_qty: a.minQty, is_active: a.isActive, usage_basis: a.usageBasis ?? null, name: a.name ?? null, unit: a.unit ?? null });
          break;
        }
        case "in": {
          const i = await item(a.itemId);
          if (!i.is_active) throw new WarehouseError("invalid", "Bu mahsulot yashirilgan");
          whole(i.kind, a.qty);
          // 024 (PO 18.11.2026): a material always comes with its price; paid now → «Moliya», otherwise → debt to the supplier
          if (i.kind === "MATERIAL" && a.cost == null) throw new WarehouseError("invalid", "Mahsulot narxini kiriting");
          let supplierId: string | null = null, supplierName: string | null = a.supplier;
          if (a.newSupplier) {
            const ex = await db.query("select id, name from wh_suppliers where lower(btrim(name)) = lower(btrim($1))", [a.newSupplier.name]);
            const row = ex.rowCount ? ex.rows[0] : (await db.query("insert into wh_suppliers(name, phone) values ($1, $2) returning id, name", [a.newSupplier.name, a.newSupplier.phone])).rows[0];
            supplierId = row.id; supplierName = row.name;
          } else if (a.supplierId) {
            const s = await db.query("select id, name from wh_suppliers where id = $1", [a.supplierId]);
            if (!s.rowCount) throw new WarehouseError("not_found", "Yetkazib beruvchi topilmadi");
            supplierId = s.rows[0].id; supplierName = s.rows[0].name;
          }
          // 058: an arrival of an ordered line — the line must be open and of this material
          if (a.poLineId) {
            const l = (await db.query(
              `select l.item_id, p.status, p.is_test from purchase_order_lines l join purchase_orders p on p.id = l.po_id where l.id = $1 for update of p`, [a.poLineId])).rows[0];
            if (!l || l.is_test !== isTest || l.status !== "OPEN" || l.item_id !== a.itemId) throw new WarehouseError("invalid", "Bu buyurtma qatori ochiq emas");
          }
          const onCredit = a.cost != null && !a.toFinance;
          if (onCredit && !supplierId) throw new WarehouseError("invalid", "Qarzga yozish uchun kimdan olinganini tanlang (yetkazib beruvchi)");
          let fin: string | null = null;
          if (a.toFinance) {
            const c = await db.query("select 1 from finance_categories where id = $1 and kind = 'EXPENSE' and is_active", [a.toFinance.categoryId]);
            if (!c.rowCount) throw new WarehouseError("invalid", "Chiqim turini tanlang");
            fin = String((await db.query(
              `insert into finance_entries(kind, account, category_id, amount_tiyin, entry_date, note, is_test, created_by)
               values ('EXPENSE', $1, $2, $3, $4::date, $5, $6, $7) returning id`,
              [a.toFinance.account, a.toFinance.categoryId, a.cost, a.date, `Omborga kirim${supplierName ? ` · ${supplierName}` : ""}${a.note ? ` · ${a.note}` : ""}`.slice(0, 500), isTest, ctx.userId])).rows[0].id);
          }
          const id = (await db.query(
            `insert into wh_moves(item_id, kind, qty, cost_tiyin, supplier, supplier_id, on_credit, finance_entry_id, move_date, note, is_test, created_by, po_line_id)
             values ($1, 'IN', $2, $3, $4, $5, $6, $7, $8::date, $9, $10, $11, $12) returning id`,
            [a.itemId, a.qty, a.cost, supplierName, supplierId, onCredit, fin, a.date, a.note, isTest, ctx.userId, a.poLineId ?? null])).rows[0].id;
          // 058: everything of the order has come → it closes
          if (a.poLineId) await db.query(
            `update purchase_orders p set status = 'CLOSED', closed_at = now()
              where p.id = (select po_id from purchase_order_lines where id = $1) and p.status = 'OPEN'
                and not exists (select 1 from purchase_order_lines l where l.po_id = p.id
                                 and l.qty > coalesce((select sum(m.qty) from wh_moves m where m.po_line_id = l.id and m.voided_at is null), 0))`, [a.poLineId]);
          await log("in", "wh_moves", String(id), { item_id: a.itemId, qty: a.qty, finance_entry_id: fin, supplier_id: supplierId, on_credit: onCredit });
          break;
        }
        case "setRule": {
          // PO 19.11.2026: «Sarf tekshiruvi» suggests a corrected rule; only the rule changes
          const it = await item(a.id);
          if (it.kind !== "MATERIAL") throw new WarehouseError("invalid", "Faqat mahsulot uchun");
          const y = Number(String(a.usageYield).replace(/\s/g, "").replace(",", "."));
          if (!Number.isFinite(y) || y <= 0 || y > 1e10) throw new WarehouseError("invalid", "Sonni to‘g‘ri kiriting");
          await db.query("update wh_items set usage_basis = $2, usage_yield = $3 where id = $1", [a.id, a.usageBasis, Math.round(y * 1000) / 1000]);
          await log("rule", "wh_items", a.id, { usage_basis: a.usageBasis, usage_yield: y });
          break;
        }
        case "addSupplier": {
          const id = (await db.query("insert into wh_suppliers(name, phone, note) values ($1, $2, $3) returning id", [a.name, a.phone, a.note])).rows[0].id;
          await log("supplier_add", "wh_suppliers", id, { name: a.name });
          break;
        }
        case "editSupplier": {
          const r = await db.query("update wh_suppliers set name = $2, phone = $3, note = $4, is_active = $5 where id = $1 returning id", [a.id, a.name, a.phone, a.note, a.isActive]);
          if (!r.rowCount) throw new WarehouseError("not_found", "Topilmadi");
          await log("supplier_edit", "wh_suppliers", a.id, { name: a.name, is_active: a.isActive });
          break;
        }
        case "paySupplier": {
          const s = await db.query("select name from wh_suppliers where id = $1", [a.supplierId]);
          if (!s.rowCount) throw new WarehouseError("not_found", "Yetkazib beruvchi topilmadi");
          const c = await db.query("select 1 from finance_categories where id = $1 and kind = 'EXPENSE' and is_active", [a.categoryId]);
          if (!c.rowCount) throw new WarehouseError("invalid", "Chiqim turini tanlang");
          const fin = (await db.query(
            `insert into finance_entries(kind, account, category_id, amount_tiyin, entry_date, note, is_test, created_by)
             values ('EXPENSE', $1, $2, $3, $4::date, $5, $6, $7) returning id`,
            [a.account, a.categoryId, a.amount, a.date, `Qarz to‘lovi · ${s.rows[0].name}${a.note ? ` · ${a.note}` : ""}`.slice(0, 500), isTest, ctx.userId])).rows[0].id;
          const id = (await db.query(
            "insert into wh_supplier_payments(supplier_id, amount_tiyin, pay_date, finance_entry_id, note, is_test, created_by) values ($1, $2, $3::date, $4, $5, $6, $7) returning id",
            [a.supplierId, a.amount, a.date, fin, a.note, isTest, ctx.userId])).rows[0].id;
          await log("supplier_pay", "wh_supplier_payments", String(id), { supplier_id: a.supplierId, amount_tiyin: a.amount, finance_entry_id: String(fin) });
          break;
        }
        case "voidPayment": {
          const r = await db.query(
            "update wh_supplier_payments set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null and is_test = $4 returning finance_entry_id",
            [a.id, ctx.userId, a.reason, isTest]);
          if (!r.rowCount) throw new WarehouseError("not_found", "To‘lov topilmadi yoki allaqachon bekor qilingan");
          await db.query("update finance_entries set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null",
            [r.rows[0].finance_entry_id, ctx.userId, `Qarz to‘lovi bekor qilindi: ${a.reason}`.slice(0, 500)]);
          await log("supplier_pay_void", "wh_supplier_payments", a.id, { reason: a.reason });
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
          // review 02.12.2026: the arrival of a purchase order that had closed — the order waits again for what is missing
          const reopened = (await db.query(
            `update purchase_orders p set status = 'OPEN', closed_at = null
              where p.id = (select l.po_id from wh_moves m join purchase_order_lines l on l.id = m.po_line_id where m.id = $1) and p.status = 'CLOSED'
                and exists (select 1 from purchase_order_lines l where l.po_id = p.id
                             and l.qty > coalesce((select sum(x.qty) from wh_moves x where x.po_line_id = l.id and x.voided_at is null), 0))
              returning p.id`, [a.id])).rows[0]?.id ?? null;
          await log("void", "wh_moves", a.id, { reason: a.reason, finance_entry_id: fin, ...(reopened ? { purchase_order_reopened: String(reopened) } : {}) });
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
