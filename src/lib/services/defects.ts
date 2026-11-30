import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { orderProfits } from "@/lib/services/bookCost";
import { sheetsInUnit, sheetsPerCopy } from "@/lib/services/paperOut";
import { STAGES } from "@/lib/services/payroll";

/**
 * 051 (PO 30.11.2026): «Brak» — copies that came out spoiled. The paper for them leaves the warehouse (what is there),
 * the material cost of those copies is the loss; it lowers the order's profit and shows in the reports.
 */
export class DefectError extends Error { constructor(public code: "not_found" | "invalid", message: string) { super(message); } }
export interface Defect { id: string; orderId: string; orderCode: string; title: string; stage: string; qty: number; reason: string; costTiyin: number; by: string | null; at: string; voidedAt: string | null; voidReason: string | null }

export const defectInput = z.object({
  orderId: z.string().uuid(), bookId: z.string().uuid("Kitobni tanlang"), stage: z.enum(STAGES as [string, ...string[]], { errorMap: () => ({ message: "Bosqichni tanlang" }) }),
  qty: z.coerce.number().int("Butun son").min(1, "Kamida 1 dona").max(10000),
  reason: z.string().trim().min(3, "Sababini yozing (kamida 3 belgi)").max(500),
});
export const defectVoidInput = z.object({ id: z.string().regex(/^\d{1,18}$/), reason: z.string().trim().min(3, "Sababini yozing").max(500) });

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const floor3 = (x: number) => Math.floor(x * 1000 + 1e-9) / 1000;

export async function recordDefect(ctx: Ctx, a: z.infer<typeof defectInput>): Promise<{ id: string; costTiyin: number; warning: string | null }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new DefectError("not_found", "Faqat PRINTORA xodimi");
  // the material cost of one copy, from the book's recipe (same as the profit report)
  const prof = (await orderProfits(ctx, [a.orderId])).get(a.orderId);
  return withContext(ctx, async (db) => {
    const o = (await db.query(
      `select o.status, g.order_prefix, o.org_number, g.is_test, i.title_snapshot, i.quantity, b.pages, p.item_id, f.sheet_share
         from orders o join organizations g on g.id = o.org_id join order_items i on i.order_id = o.id and i.book_id = $2
         left join books b on b.id = i.book_id left join paper_types p on p.id = i.paper_type_id left join book_formats f on f.id = p.format_id
        where o.id = $1`, [a.orderId, a.bookId])).rows[0];
    if (!o || o.is_test !== localTestMode()) throw new DefectError("not_found", "Buyurtma yoki kitob topilmadi");
    if (!["PRINTING", "READY", "DELIVERED"].includes(o.status)) throw new DefectError("invalid", "Brak faqat bosmaga berilgan buyurtmada yoziladi");
    const title = String(o.title_snapshot).replace(/\s*\(TEST\)$/, "");
    const perCopy = prof?.lines.find((l) => l.title === title)?.perCopyTiyin ?? 0;
    const cost = Math.round((perCopy * a.qty) / 100) * 100;
    const code = orderCode(o.order_prefix, o.org_number);
    // the paper for the spoiled copies
    let moveId: string | null = null;
    let warning: string | null = null;
    if (o.item_id && o.pages) {
      const it = (await db.query("select name, unit, sheets_per_unit, usage_basis, usage_yield from wh_items where id = $1 for update", [o.item_id])).rows[0];
      const sheets = sheetsPerCopy(o.pages, Number(o.sheet_share ?? 1)) * a.qty;
      const needed = r3(sheets / sheetsInUnit(it.sheets_per_unit != null ? Number(it.sheets_per_unit) : null, it.usage_basis, it.usage_yield != null ? Number(it.usage_yield) : null));
      const stock = Number((await db.query("select wh_stock($1, $2) s", [o.item_id, o.is_test])).rows[0].s);
      const taken = Math.max(0, Math.min(needed, floor3(stock)));
      if (taken > 0) moveId = String((await db.query(
        `insert into wh_moves(item_id, kind, qty, order_id, move_date, note, is_test, created_by, auto)
         values ($1, 'OUT', $2, $3, (now() at time zone 'Asia/Tashkent')::date, $4, $5, $6, true) returning id`,
        [o.item_id, taken, a.orderId, `Brak: ${code} — ${a.qty} dona, ${sheets} varaq (${a.reason})`.slice(0, 500), o.is_test, ctx.userId])).rows[0].id);
      if (taken < needed) warning = `Omborda «${it.name}» yetmadi: brak uchun kerak ${needed} ${it.unit}, chiqim qilindi ${taken}. Kirimni yozing.`;
    } else {
      warning = "Kitobning qog‘ozi yoki bet soni yo‘q — qog‘oz chiqim qilinmadi.";
    }
    const id = (await db.query(
      `insert into production_defects(order_id, book_id, title, stage, qty, reason, cost_tiyin, paper_move_id, is_test, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [a.orderId, a.bookId, title, a.stage, a.qty, a.reason, cost, moveId, o.is_test, ctx.userId])).rows[0].id;
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "production.defect", entity: "production_defects", entityId: String(id),
      details: { order: code, title, stage: a.stage, qty: a.qty, cost_tiyin: cost, reason: a.reason } });
    return { id: String(id), costTiyin: cost, warning };
  });
}

export async function voidDefect(ctx: Ctx, a: z.infer<typeof defectVoidInput>): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new DefectError("not_found", "Faqat PRINTORA xodimi");
  await withContext(ctx, async (db) => {
    const r = await db.query(
      "update production_defects set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null and is_test = $4 returning paper_move_id",
      [a.id, ctx.userId, a.reason, localTestMode()]);
    if (!r.rowCount) throw new DefectError("not_found", "Yozuv topilmadi yoki allaqachon bekor qilingan");
    if (r.rows[0].paper_move_id) await db.query("update wh_moves set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null",
      [r.rows[0].paper_move_id, ctx.userId, `Brak bekor qilindi: ${a.reason}`.slice(0, 500)]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "production.defect_void", entity: "production_defects", entityId: a.id, details: { reason: a.reason } });
  });
}

const rowOf = (r: Record<string, unknown>): Defect => ({
  id: String(r.id), orderId: r.order_id as string, orderCode: orderCode(r.order_prefix as string, r.org_number as number), title: r.title as string, stage: r.stage as string,
  qty: r.qty as number, reason: r.reason as string, costTiyin: Number(r.cost_tiyin), by: (r.full_name as string) ?? null, at: new Date(r.created_at as string).toISOString(),
  voidedAt: r.voided_at ? new Date(r.voided_at as string).toISOString() : null, voidReason: (r.void_reason as string) ?? null });
const SELECT = `select d.*, g.order_prefix, o.org_number, u.full_name from production_defects d join orders o on o.id = d.order_id
  join organizations g on g.id = o.org_id left join users u on u.id = d.created_by`;

export async function orderDefects(ctx: Ctx, orderId: string): Promise<Defect[]> {
  if (ctx.zone !== "internal") return [];
  return withContext(ctx, async (db) => (await db.query(`${SELECT} where d.order_id = $1 order by d.id`, [orderId])).rows.map(rowOf));
}

export interface DefectReport { qty: number; costTiyin: number; byStage: { stage: string; qty: number; costTiyin: number }[]; rows: Defect[] }
export async function defectReport(ctx: Ctx, range: { from: string; to: string }): Promise<DefectReport> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  const rows = await withContext(ctx, async (db) => (await db.query(
    `${SELECT} where d.is_test = $1 and d.voided_at is null and (d.created_at at time zone 'Asia/Tashkent')::date between $2::date and $3::date order by d.id desc limit 500`,
    [localTestMode(), range.from, range.to])).rows.map(rowOf));
  const by = new Map<string, { stage: string; qty: number; costTiyin: number }>();
  for (const r of rows) { const b = by.get(r.stage) ?? { stage: r.stage, qty: 0, costTiyin: 0 }; b.qty += r.qty; b.costTiyin += r.costTiyin; by.set(r.stage, b); }
  return { qty: rows.reduce((s, r) => s + r.qty, 0), costTiyin: rows.reduce((s, r) => s + r.costTiyin, 0), byStage: [...by.values()].sort((a, b) => b.costTiyin - a.costTiyin), rows };
}
