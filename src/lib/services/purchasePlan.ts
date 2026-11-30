import { withContext, type Ctx } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";
import { sheetsInUnit, sheetsPerCopy } from "@/lib/services/paperOut";
import { orderedWaiting } from "@/lib/services/purchaseOrders";

/**
 * PO 30.11.2026: «Xarid rejasi» — for each material: what is in the warehouse, what the orders waiting for printing will
 * take (their paper leaves the warehouse when printing starts), the usual use a day (the last 30 days of going out), how
 * many days it lasts, and how much to buy to cover the queue plus two weeks. Read-only.
 */
export const USE_DAYS = 30;
export const RESERVE_DAYS = 14;
export const URGENT_DAYS = 3;

export interface PlanRow {
  itemId: string; name: string; unit: string; stock: number; queued: number; perDay: number;
  daysLeft: number | null; level: "URGENT" | "SOON" | "OK" | "IDLE"; buy: number;
  lastPriceTiyin: number | null; supplier: string | null; buyCostTiyin: number | null;
  /** 058: already ordered from a supplier and not come yet */
  ordered: number; supplierId: string | null;
}
const r3 = (x: number) => Math.round(x * 1000) / 1000;

export async function purchasePlan(ctx: Ctx, today: string): Promise<PlanRow[]> {
  if (ctx.zone !== "internal") return [];
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const items = (await db.query(
      `select i.id, i.name, i.unit, i.sheets_per_unit, i.usage_basis, i.usage_yield, wh_stock(i.id, $1) as stock,
              (select coalesce(sum(m.qty), 0) from wh_moves m where m.item_id = i.id and m.kind = 'OUT' and m.voided_at is null and m.is_test = $1
                 and m.move_date > $2::date - $3::int and m.move_date <= $2::date) as used,
              (select json_build_object('price', m.cost_tiyin::numeric / m.qty, 'supplier', coalesce(s.name, m.supplier), 'supplierId', m.supplier_id) from wh_moves m left join wh_suppliers s on s.id = m.supplier_id
                where m.item_id = i.id and m.kind = 'IN' and m.cost_tiyin is not null and m.voided_at is null and m.is_test = $1
                order by m.move_date desc, m.id desc limit 1) as last_in
         from wh_items i where i.kind = 'MATERIAL' and i.is_active order by i.name`, [isTest, today, USE_DAYS])).rows;
    // the paper the waiting orders will take when printing starts (029 rule)
    const lines = (await db.query(
      `select p.item_id, b.pages, f.sheet_share, i.quantity
         from order_items i join orders o on o.id = i.order_id join organizations g on g.id = o.org_id
         join paper_types p on p.id = i.paper_type_id left join book_formats f on f.code = i.format_code left join books b on b.id = i.book_id
        where o.status = 'CONFIRMED' and g.is_test = $1 and p.item_id is not null and b.pages is not null`, [isTest])).rows;
    const ordered = await orderedWaiting(ctx);
    const sheets = new Map<string, number>();
    for (const l of lines) sheets.set(l.item_id, (sheets.get(l.item_id) ?? 0) + sheetsPerCopy(Number(l.pages), Number(l.sheet_share ?? 1)) * Number(l.quantity));
    return items.map((i): PlanRow => {
      const per = sheetsInUnit(i.sheets_per_unit != null ? Number(i.sheets_per_unit) : null, i.usage_basis, i.usage_yield != null ? Number(i.usage_yield) : null);
      const queued = r3((sheets.get(i.id) ?? 0) / per);
      const stock = r3(Number(i.stock));
      const perDay = r3(Number(i.used) / USE_DAYS);
      const left = stock - queued; // (what is ordered is not in the box yet — the days count only what is here)
      const daysLeft = perDay > 0 ? Math.max(0, Math.floor((left / perDay) * 10) / 10) : left < 0 ? 0 : null;
      const level = daysLeft == null ? (queued > 0 ? "OK" : "IDLE") : daysLeft < URGENT_DAYS ? "URGENT" : daysLeft < RESERVE_DAYS ? "SOON" : "OK";
      const ord = r3(ordered.get(i.id) ?? 0);
      const buy = Math.max(0, Math.ceil(queued + perDay * RESERVE_DAYS - stock - ord));
      const price = i.last_in?.price != null ? Math.round(Number(i.last_in.price)) : null;
      return { itemId: i.id, name: i.name, unit: i.unit, stock, queued, perDay, daysLeft, level, buy, lastPriceTiyin: price,
        supplier: i.last_in?.supplier ?? null, buyCostTiyin: price != null && buy > 0 ? Math.round((price * buy) / 100) * 100 : null,
        ordered: ord, supplierId: i.last_in?.supplierId ?? null };
    }).sort((a, b) => ["URGENT", "SOON", "OK", "IDLE"].indexOf(a.level) - ["URGENT", "SOON", "OK", "IDLE"].indexOf(b.level) || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));
  });
}
