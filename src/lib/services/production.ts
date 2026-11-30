import { withContext, type Ctx } from "@/lib/db";
import { orderCode } from "@/lib/orderNumber";
import { localTestMode } from "@/lib/testMode";

/**
 * Production queue (PO 14.11.2026: "Ishlab chiqarish navbati") for the print shop: orders waiting for printing
 * (CONFIRMED) and orders being printed (PRINTING), oldest first, with their books; plus the total copies per
 * book across the orders being printed. Read-only — statuses change through the existing status service.
 */
export interface QueueOrder {
  id: string; code: string; orgName: string; status: "CONFIRMED" | "PRINTING";
  /** when the order entered its current status (waiting since) */
  since: Date; createdAt: Date; note: string | null; copies: number;
  /** 042: «Qachongacha kerak?» (YYYY-MM-DD) */
  dueDate: string | null;
  /** 029: paper that was short in the warehouse when printing started */
  paperShort: string[];
  items: { title: string; quantity: number; bookId: string }[];
}
export interface BookTotal { title: string; copies: number; orders: number }

const clean = (s: string) => s.replace(/\s*\(TEST\)$/, "");

export async function getProductionQueue(ctx: Ctx): Promise<{ waiting: QueueOrder[]; printing: QueueOrder[]; printingTotals: BookTotal[]; waitingTotals: BookTotal[] }> {
  if (ctx.zone !== "internal") throw new Error("production queue is for PRINTORA staff only");
  return withContext(ctx, async (db) => {
    const o = await db.query(
      `select o.id, o.org_number, g.order_prefix, g.name as org_name, o.status, o.created_at, o.note, to_char(o.due_date, 'YYYY-MM-DD') as due,
              coalesce((select max(e.changed_at) from order_status_events e where e.order_id = o.id and e.to_status = o.status), o.updated_at) as since
         from orders o join organizations g on g.id = o.org_id
        where o.status in ('CONFIRMED', 'PRINTING') and g.is_test = $1 -- 30.11.2026: test and real orders never mix (like every other list)
        order by o.due_date nulls last, since, o.created_at`, [localTestMode()]); // 042: the nearest due date first
    const ids = o.rows.map((r) => r.id as string);
    const items = ids.length ? (await db.query(
      "select order_id, book_id, title_snapshot, quantity, paper_name, format_code from order_items where order_id = any($1::uuid[]) order by title_snapshot", [ids])).rows : [];
    const short = ids.length ? (await db.query(
      `select w.order_id, i.name, i.unit, w.needed - w.taken as missing from wh_order_paper w join wh_items i on i.id = w.item_id
        where w.order_id = any($1::uuid[]) and w.taken < w.needed`, [ids])).rows : [];
    const orders: QueueOrder[] = o.rows.map((r) => {
      const mine = items.filter((i) => i.order_id === r.id).map((i) => ({ title: clean(i.title_snapshot as string) + (i.format_code ? ` · ${i.format_code}` : "") + (i.paper_name ? ` · ${i.paper_name}` : ""), quantity: i.quantity as number, bookId: i.book_id as string })); // 026: the paper matters at the press
      return {
        id: r.id, code: orderCode(r.order_prefix, r.org_number), orgName: r.org_name, status: r.status, since: r.since, createdAt: r.created_at, dueDate: r.due ?? null,
        note: r.note ?? null, items: mine, copies: mine.reduce((s, i) => s + i.quantity, 0),
        paperShort: short.filter((x) => x.order_id === r.id).map((x) => `${x.name}: ${Number(x.missing).toLocaleString("ru-RU").replace(/\u00a0/g, " ")} ${x.unit}`),
      };
    });
    const totals = (list: QueueOrder[]): BookTotal[] => {
      const m = new Map<string, BookTotal>();
      for (const ord of list) for (const i of ord.items) {
        const t = m.get(i.title) ?? { title: i.title, copies: 0, orders: 0 };
        t.copies += i.quantity; t.orders += 1; m.set(i.title, t);
      }
      return [...m.values()].sort((a, b) => b.copies - a.copies || a.title.localeCompare(b.title));
    };
    const waiting = orders.filter((x) => x.status === "CONFIRMED");
    const printing = orders.filter((x) => x.status === "PRINTING");
    return { waiting, printing, printingTotals: totals(printing), waitingTotals: totals(waiting) };
  });
}
