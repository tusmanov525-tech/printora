import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { parseSomToTiyin } from "@/lib/money";
import { todayYmd } from "@/lib/services/finance";
import { applyWarehouseAction, warehouseAction } from "@/lib/services/warehouse";
import crypto from "node:crypto";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { COMPANY } from "@/config/company";

/**
 * 058 (PO 30.11.2026): orders to suppliers made from «Xarid rejasi»; «Kutilayotgan kirimlar»; «Keldi» writes a normal warehouse
 * arrival (on credit to the supplier, or paid from a cash box) that names the line; a part that has not come keeps waiting.
 */
export class PurchaseError extends Error { constructor(public code: "not_found" | "invalid", message: string) { super(message); } }
export interface PoLine { id: string; itemId: string; name: string; unit: string; qty: number; received: number; priceTiyin: number }
export interface PurchaseOrder {
  id: string; supplierId: string | null; supplierName: string; supplierPhone: string | null; expectedOn: string | null; note: string | null;
  status: "OPEN" | "CLOSED" | "CANCELLED"; cancelReason: string | null; createdAt: string; late: boolean; lines: PoLine[]; totalTiyin: number;
  /** 059: the supplier opened the bot link; when this order was sent to it */
  supplierLinked: boolean; sentAt: string | null;
}

const qty = z.union([z.string(), z.number()]).transform((v, c) => {
  const x = Number(String(v).replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(x) || x <= 0 || x > 1e9) { c.addIssue({ code: "custom", message: "Miqdorni to‘g‘ri yozing" }); return z.NEVER; }
  return Math.round(x * 1000) / 1000;
});
const price = z.union([z.string(), z.number()]).transform((v, c) => {
  const x = parseSomToTiyin(String(v)); if (x == null || x <= 0) { c.addIssue({ code: "custom", message: "Narxni so‘mda yozing" }); return z.NEVER; } return x;
});
export const purchaseAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), supplierId: z.string().uuid().optional(), newSupplier: z.string().trim().min(2).max(120).optional(),
    expectedOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().transform((x) => x || null),
    note: z.string().trim().max(500).optional().transform((x) => x || null),
    lines: z.array(z.object({ itemId: z.string().uuid(), qty, price })).min(1, "Kamida bitta material").max(50) }),
  z.object({ action: z.literal("receive"), lineId: z.string().regex(/^\d{1,18}$/), qty, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    pay: z.discriminatedUnion("how", [z.object({ how: z.literal("credit") }),
      z.object({ how: z.literal("paid"), account: z.enum(["CASH", "BANK", "CARD"]), categoryId: z.string().uuid("Chiqim turini tanlang") })]) }),
  z.object({ action: z.literal("cancel"), id: z.string().regex(/^\d{1,18}$/), reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
  // 059 (PO 30.11.2026): the supplier's one-time bot link; sending the order to it
  z.object({ action: z.literal("tgLink"), supplierId: z.string().uuid() }),
  z.object({ action: z.literal("send"), id: z.string().regex(/^\d{1,18}$/) }),
]);

export async function listPurchaseOrders(ctx: Ctx, openOnly = true): Promise<PurchaseOrder[]> {
  if (ctx.zone !== "internal") return [];
  const today = todayYmd();
  return withContext(ctx, async (db) => {
    const pos = (await db.query(
      `select p.*, to_char(p.expected_on, 'YYYY-MM-DD') as exp, s.phone, s.tg_chat_id from purchase_orders p left join wh_suppliers s on s.id = p.supplier_id
        where p.is_test = $1 and ($2::boolean is false or p.status = 'OPEN') order by p.status = 'OPEN' desc, p.expected_on nulls last, p.id desc limit 200`, [localTestMode(), openOnly])).rows;
    if (!pos.length) return [];
    const lines = (await db.query(
      `select l.id, l.po_id, l.item_id, i.name, i.unit, l.qty, l.price_tiyin,
              coalesce((select sum(m.qty) from wh_moves m where m.po_line_id = l.id and m.voided_at is null), 0) as received
         from purchase_order_lines l join wh_items i on i.id = l.item_id where l.po_id = any($1::bigint[]) order by l.id`, [pos.map((p) => p.id)])).rows;
    return pos.map((p): PurchaseOrder => {
      const ls = lines.filter((l) => String(l.po_id) === String(p.id)).map((l) => ({ id: String(l.id), itemId: l.item_id, name: l.name, unit: l.unit,
        qty: Number(l.qty), received: Number(l.received), priceTiyin: Number(l.price_tiyin) }));
      return { id: String(p.id), supplierId: p.supplier_id ?? null, supplierName: p.supplier_name, supplierPhone: p.phone ?? null, expectedOn: p.exp ?? null, note: p.note ?? null,
        status: p.status, cancelReason: p.cancel_reason ?? null, createdAt: new Date(p.created_at).toISOString(), late: p.status === "OPEN" && !!p.exp && p.exp < today,
        lines: ls, totalTiyin: Math.round(ls.reduce((s, l) => s + l.qty * l.priceTiyin, 0) / 100) * 100,
        supplierLinked: p.tg_chat_id != null, sentAt: p.sent_at ? new Date(p.sent_at).toISOString() : null };
    });
  });
}

/** what is ordered and not come yet, per material (for «Xarid rejasi») */
export async function orderedWaiting(ctx: Ctx): Promise<Map<string, number>> {
  if (ctx.zone !== "internal") return new Map();
  return withContext(ctx, async (db) => new Map((await db.query(
    `select l.item_id, sum(greatest(l.qty - coalesce((select sum(m.qty) from wh_moves m where m.po_line_id = l.id and m.voided_at is null), 0), 0)) as w
       from purchase_order_lines l join purchase_orders p on p.id = l.po_id where p.status = 'OPEN' and p.is_test = $1 group by l.item_id`, [localTestMode()])).rows
    .map((r) => [r.item_id as string, Number(r.w)])));
}

export async function applyPurchaseAction(ctx: Ctx, a: z.infer<typeof purchaseAction>, opts: { canFinance: boolean }): Promise<{ id?: string; url?: string; sentAt?: string }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new PurchaseError("not_found", "Faqat PRINTORA xodimi");
  const isTest = localTestMode();
  if (a.action === "tgLink") {
    if (!telegramConfigured()) throw new PurchaseError("invalid", "Telegram bot ulanmagan");
    const code = "s_" + crypto.randomBytes(18).toString("base64url");
    await withContext(ctx, async (db) => {
      const r = await db.query("update wh_suppliers set tg_link_code = $2 where id = $1 returning id", [a.supplierId, code]);
      if (!r.rowCount) throw new PurchaseError("not_found", "Yetkazib beruvchi topilmadi");
      await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "supplier.telegram_code", entity: "wh_suppliers", entityId: a.supplierId, details: {} });
    });
    return { url: `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?start=${code}` };
  }
  if (a.action === "send") {
    const p = (await listPurchaseOrders(ctx, false)).find((x) => x.id === a.id);
    if (!p || p.status !== "OPEN") throw new PurchaseError("not_found", "Ochiq buyurtma topilmadi");
    const chat = await withContext(ctx, async (db) => (await db.query("select tg_chat_id from wh_suppliers where id = $1", [p.supplierId])).rows[0]?.tg_chat_id);
    if (!chat) throw new PurchaseError("invalid", "Yetkazib beruvchi Telegramga ulanmagan — avval ulash havolasini yuboring");
    if (!(await sendMessage(String(chat), purchaseText(p, COMPANY.legalName || "PRINTORA")))) throw new PurchaseError("invalid", "Telegram xabarni qabul qilmadi — birozdan keyin qayta urinib ko‘ring");
    const at = await withContext(ctx, async (db) => {
      const r = (await db.query("update purchase_orders set sent_at = now(), sent_by = $2 where id = $1 returning sent_at", [a.id, ctx.userId])).rows[0];
      await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "purchase.sent", entity: "purchase_orders", entityId: a.id, details: { via: "telegram" } });
      return new Date(r.sent_at).toISOString();
    });
    return { sentAt: at };
  }
  if (a.action === "receive") {
    const l = await withContext(ctx, async (db) => (await db.query(
      `select l.item_id, l.price_tiyin, p.supplier_id, p.supplier_name, p.id as po_id from purchase_order_lines l join purchase_orders p on p.id = l.po_id
        where l.id = $1 and p.is_test = $2`, [a.lineId, isTest])).rows[0]);
    if (!l) throw new PurchaseError("not_found", "Buyurtma qatori topilmadi");
    if (a.pay.how === "credit" && !l.supplier_id) throw new PurchaseError("invalid", "Qarzga yozish uchun yetkazib beruvchi kerak");
    // a normal warehouse arrival (023/024): its cost = price × what came; on credit to the supplier or paid from a cash box
    await applyWarehouseAction(ctx, warehouseAction.parse({
      action: "in", itemId: l.item_id, qty: String(a.qty), date: a.date, cost: String(Math.round((Number(l.price_tiyin) * a.qty) / 100)),
      ...(l.supplier_id ? { supplierId: l.supplier_id } : { supplier: l.supplier_name }), note: `Buyurtma №${l.po_id}`, poLineId: a.lineId,
      ...(a.pay.how === "paid" ? { toFinance: { account: a.pay.account, categoryId: a.pay.categoryId } } : {}),
    }), { canFinance: opts.canFinance });
    return {};
  }
  return withContext(ctx, async (db) => {
    if (a.action === "cancel") {
      const r = await db.query("update purchase_orders set status = 'CANCELLED', cancel_reason = $2, closed_at = now() where id = $1 and status = 'OPEN' and is_test = $3 returning id", [a.id, a.reason, isTest]);
      if (!r.rowCount) throw new PurchaseError("not_found", "Ochiq buyurtma topilmadi");
      await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "purchase.cancel", entity: "purchase_orders", entityId: a.id, details: { reason: a.reason } });
      return {};
    }
    let supplierId: string | null = null, supplierName: string;
    if (a.supplierId) {
      const s = (await db.query("select id, name from wh_suppliers where id = $1", [a.supplierId])).rows[0];
      if (!s) throw new PurchaseError("not_found", "Yetkazib beruvchi topilmadi");
      supplierId = s.id; supplierName = s.name;
    } else if (a.newSupplier) {
      const ex = (await db.query("select id, name from wh_suppliers where lower(btrim(name)) = lower(btrim($1))", [a.newSupplier])).rows[0];
      const s = ex ?? (await db.query("insert into wh_suppliers(name) values ($1) returning id, name", [a.newSupplier])).rows[0];
      supplierId = s.id; supplierName = s.name;
    } else throw new PurchaseError("invalid", "Yetkazib beruvchini tanlang");
    for (const l of a.lines) {
      const it = (await db.query("select kind, is_active from wh_items where id = $1", [l.itemId])).rows[0];
      if (!it || it.kind !== "MATERIAL") throw new PurchaseError("invalid", "Faqat material buyurtma qilinadi");
    }
    if (new Set(a.lines.map((l) => l.itemId)).size !== a.lines.length) throw new PurchaseError("invalid", "Bir material ikki marta yozilgan");
    const id = String((await db.query(
      "insert into purchase_orders(supplier_id, supplier_name, expected_on, note, is_test, created_by) values ($1, $2, $3::date, $4, $5, $6) returning id",
      [supplierId, supplierName, a.expectedOn, a.note, isTest, ctx.userId])).rows[0].id);
    for (const l of a.lines) await db.query("insert into purchase_order_lines(po_id, item_id, qty, price_tiyin) values ($1, $2, $3, $4)", [id, l.itemId, l.qty, l.price]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "purchase.create", entity: "purchase_orders", entityId: id, details: { supplier: supplierName, lines: a.lines.length } });
    return { id };
  });
}

/** the text to send the supplier (Telegram / SMS) */
export function purchaseText(p: PurchaseOrder, company: string): string {
  const d = p.expectedOn ? p.expectedOn.split("-").reverse().join(".") : null;
  const num = (x: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(x).replace(/\u00a0/g, " ");
  return [`Assalomu alaykum! ${company} buyurtmasi №${p.id}:`, ...p.lines.map((l, k) => `${k + 1}. ${l.name} — ${num(l.qty - l.received > 0 ? l.qty - l.received : l.qty)} ${l.unit}`),
    ...(d ? [`Kerak: ${d} gacha.`] : []), ...(p.note ? [p.note] : []), "Rahmat!"].join("\n");
}
