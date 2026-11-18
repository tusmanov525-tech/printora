import type { PoolClient } from "pg";
import { withContext, type Ctx } from "@/lib/db";

/**
 * PO 19.11.2026 (migration 029): when printing starts, the paper of the order leaves the warehouse.
 * Sheets for one copy: A4 = pages ÷ 2, A5 = pages ÷ 4, a remainder takes one more sheet (101 pages → A4 51, A5 26).
 * If the stock is short, what is there goes out and the rest is a shortage — printing is never stopped («Ogohlantirsin,
 * to'xtatmasin»). Runs inside the status change; a problem here only produces a warning.
 */

/** sheets for one copy: pages per sheet = 2 for A4 (sheet share 1), 4 for A5 (sheet share 0.5) */
export function sheetsPerCopy(pages: number, sheetShare: number): number {
  const perSheet = Math.round(2 / sheetShare);
  return Math.ceil(pages / perSheet);
}
/** how many sheets one unit of the material holds: set on the material, else from its rule «1 unit ≈ N pages» (two pages a sheet), else 1 */
export const sheetsInUnit = (sheetsPerUnit: number | null, basis: string | null, usageYield: number | null) =>
  sheetsPerUnit ?? (basis === "PAGE" && usageYield ? usageYield / 2 : 1);
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const floor3 = (x: number) => Math.floor(x * 1000 + 1e-9) / 1000;
const fmt = (x: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(x).replace(/ /g, " ");

export async function takePaperForOrder(db: PoolClient, ctx: Ctx, orderId: string, code: string): Promise<string[]> {
  const warnings: string[] = [];
  const lines = (await db.query(
    `select i.title_snapshot, i.quantity, b.pages, p.name as paper_name, p.item_id, f.sheet_share, g.is_test
       from order_items i join orders o on o.id = i.order_id join organizations g on g.id = o.org_id
       left join books b on b.id = i.book_id left join paper_types p on p.id = i.paper_type_id left join book_formats f on f.id = p.format_id
      where i.order_id = $1 and i.paper_type_id is not null`, [orderId])).rows;
  if (!lines.length) return warnings; // no paper chosen (no paper types yet) — nothing to take
  const isTest = lines[0].is_test as boolean;
  const sheetsByItem = new Map<string, number>();
  for (const l of lines) {
    const title = String(l.title_snapshot).replace(/\s*\(TEST\)$/, "");
    if (!l.item_id) { warnings.push(`«${l.paper_name}» qog‘ozi Omborga bog‘lanmagan — ${title} uchun qog‘oz chiqim qilinmadi.`); continue; }
    if (!l.pages) { warnings.push(`«${title}» kitobining bet soni yo‘q — qog‘oz chiqim qilinmadi.`); continue; }
    sheetsByItem.set(l.item_id, (sheetsByItem.get(l.item_id) ?? 0) + sheetsPerCopy(l.pages, Number(l.sheet_share ?? 1)) * l.quantity);
  }
  for (const [itemId, sheets] of sheetsByItem) {
    if ((await db.query("select 1 from wh_order_paper where order_id = $1 and item_id = $2", [orderId, itemId])).rowCount) continue; // already taken
    const it = (await db.query("select name, unit, sheets_per_unit, usage_basis, usage_yield from wh_items where id = $1 for update", [itemId])).rows[0];
    const per = sheetsInUnit(it.sheets_per_unit != null ? Number(it.sheets_per_unit) : null, it.usage_basis, it.usage_yield != null ? Number(it.usage_yield) : null);
    const needed = r3(sheets / per);
    if (needed <= 0) continue;
    const stock = Number((await db.query("select wh_stock($1, $2) s", [itemId, isTest])).rows[0].s);
    const taken = Math.max(0, Math.min(needed, floor3(stock)));
    let moveId: string | null = null;
    if (taken > 0) {
      moveId = String((await db.query(
        `insert into wh_moves(item_id, kind, qty, order_id, move_date, note, is_test, created_by, auto)
         values ($1, 'OUT', $2, $3, (now() at time zone 'Asia/Tashkent')::date, $4, $5, $6, true) returning id`,
        [itemId, taken, orderId, `Bosmaga berildi: ${code} — ${sheets} varaq (avtomatik)`, isTest, ctx.userId])).rows[0].id);
    }
    await db.query("insert into wh_order_paper(order_id, item_id, sheets, needed, taken, move_id, is_test, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8)",
      [orderId, itemId, sheets, needed, taken, moveId, isTest, ctx.userId]);
    if (taken < needed) {
      warnings.push(`Omborda «${it.name}» yetmadi: kerak ${fmt(needed)} ${it.unit} (${sheets} varaq), chiqim qilindi ${fmt(taken)} ${it.unit}. Kirimni yozing — bosma to‘xtatilmadi.`);
    }
  }
  return warnings;
}

/** what went out of the warehouse for an order (shown on the staff order page) */
export interface OrderPaper { itemName: string; unit: string; sheets: number; needed: number; taken: number; voided: boolean }
export async function orderPaper(ctx: Ctx, orderId: string): Promise<OrderPaper[]> {
  if (ctx.zone !== "internal") return [];
  return withContext(ctx, async (db) => (await db.query(
    `select i.name, i.unit, w.sheets, w.needed, w.taken, (m.voided_at is not null) as voided
       from wh_order_paper w join wh_items i on i.id = w.item_id left join wh_moves m on m.id = w.move_id
      where w.order_id = $1 order by i.name`, [orderId])).rows.map((r) => ({
    itemName: r.name, unit: r.unit, sheets: r.sheets, needed: Number(r.needed), taken: Number(r.taken), voided: r.voided === true })));
}
