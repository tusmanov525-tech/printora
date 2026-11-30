import { withContext, type Ctx } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { sheetsInUnit, sheetsPerCopy } from "@/lib/services/paperOut";

/**
 * PO 30.11.2026: «Birga bosish» — the same book (same format and paper) waiting in several orders can go to the press
 * once. Read-only: groups the orders waiting for printing, with the total copies, the nearest due date, and the paper
 * the batch needs against what the warehouse has.
 */
export interface PrintBatch {
  bookId: string; title: string; formatCode: string | null; paperName: string | null; copies: number;
  orders: { id: string; code: string; copies: number; dueDate: string | null }[];
  nearestDue: string | null;
  paper: { itemName: string; unit: string; sheets: number; needed: number; stock: number; enough: boolean } | null;
}

export async function printBatches(ctx: Ctx): Promise<PrintBatch[]> {
  if (ctx.zone !== "internal") return [];
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const rows = (await db.query(
      `select i.book_id, regexp_replace(i.title_snapshot, '\\s*\\(TEST\\)$', '') as title, i.format_code, i.paper_type_id, i.paper_name, i.quantity,
              o.id as order_id, g.order_prefix, o.org_number, to_char(o.due_date, 'YYYY-MM-DD') as due,
              b.pages, f.sheet_share, p.item_id, w.name as item_name, w.unit, w.sheets_per_unit, w.usage_basis, w.usage_yield
         from order_items i join orders o on o.id = i.order_id join organizations g on g.id = o.org_id
         left join books b on b.id = i.book_id left join paper_types p on p.id = i.paper_type_id
         left join book_formats f on f.code = i.format_code left join wh_items w on w.id = p.item_id
        where o.status = 'CONFIRMED' and g.is_test = $1`, [isTest])).rows;
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      const k = `${r.book_id}|${r.format_code ?? ""}|${r.paper_type_id ?? ""}`;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const out: PrintBatch[] = [];
    for (const g of groups.values()) {
      if (new Set(g.map((r) => r.order_id)).size < 2) continue; // one order — nothing to put together
      const first = g[0];
      const copies = g.reduce((s, r) => s + Number(r.quantity), 0);
      const orders = g.map((r) => ({ id: r.order_id as string, code: orderCode(r.order_prefix, r.org_number), copies: Number(r.quantity), dueDate: (r.due as string) ?? null }))
        .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.code.localeCompare(b.code));
      let paper: PrintBatch["paper"] = null;
      if (first.item_id && first.pages) {
        const sheets = sheetsPerCopy(Number(first.pages), Number(first.sheet_share ?? 1)) * copies;
        const per = sheetsInUnit(first.sheets_per_unit != null ? Number(first.sheets_per_unit) : null, first.usage_basis, first.usage_yield != null ? Number(first.usage_yield) : null);
        const needed = Math.round((sheets / per) * 1000) / 1000;
        const stock = Number((await db.query("select wh_stock($1, $2) s", [first.item_id, isTest])).rows[0].s);
        paper = { itemName: first.item_name, unit: first.unit, sheets, needed, stock, enough: stock >= needed };
      }
      out.push({ bookId: first.book_id, title: first.title, formatCode: first.format_code ?? null, paperName: first.paper_name ?? null, copies, orders,
        nearestDue: orders.find((o) => o.dueDate)?.dueDate ?? null, paper });
    }
    // the nearest due date first, then the biggest batch
    return out.sort((a, b) => (a.nearestDue ?? "9999").localeCompare(b.nearestDue ?? "9999") || b.copies - a.copies);
  });
}
