import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { normalizePhone } from "@/lib/phone";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { formatPhone } from "@/lib/phone";
import { t } from "@/i18n";
import { loadStaff, type StaffMember } from "@/lib/services/payroll";

export async function deliveryStaff(ctx: Ctx): Promise<StaffMember[]> {
  if (ctx.zone !== "internal") return [];
  return withContext(ctx, (db) => loadStaff(db));
}

/**
 * PO 30.11.2026 (045): «100 ta va undan ortiq — o'zimiz yetkazib beramiz, undan kamini taksi chaqirib bervoramiz»
 * (Namangan viloyati; taksi pulini mijoz to'laydi). Ready orders, who took them or which taxi, the customer is told.
 */
export type Method = "PRINTORA" | "TAXI";
export class DeliveryError extends Error { constructor(public code: "not_found" | "invalid", message: string) { super(message); } }

export interface DeliveryRow {
  id: string; code: string; orgName: string; copies: number; totalTiyin: number; method: Method | null; dueDate: string | null;
  recipient: string | null; phone: string | null; address: string | null; readySince: string;
  dispatch: { at: string; courier: string | null; taxiPhone: string | null; taxiCar: string | null } | null;
}
export async function listDeliveries(ctx: Ctx): Promise<DeliveryRow[]> {
  if (ctx.zone !== "internal") throw new DeliveryError("not_found", "Faqat PRINTORA xodimi");
  return withContext(ctx, async (db) => (await db.query(
    `select o.id, g.order_prefix, o.org_number, g.name, o.total_tiyin, o.delivery_method, to_char(o.due_date, 'YYYY-MM-DD') as due,
            o.delivery_name, coalesce(o.delivery_phone, g.contact_phone) as phone, coalesce(o.delivery_address, g.address) as address,
            o.dispatched_at, coalesce(o.courier_name, u.full_name) as courier, o.taxi_phone, o.taxi_car,
            (select coalesce(sum(quantity), 0) from order_items i where i.order_id = o.id)::int as copies,
            coalesce((select max(e.changed_at) from order_status_events e where e.order_id = o.id and e.to_status = 'READY'), o.updated_at) as ready_at
       from orders o join organizations g on g.id = o.org_id left join users u on u.id = o.courier_id
      where g.is_test = $1 and o.status = 'READY'
      order by o.dispatched_at is not null, o.due_date nulls last, ready_at`, [localTestMode()])).rows.map((r): DeliveryRow => ({
    id: r.id, code: orderCode(r.order_prefix, r.org_number), orgName: r.name, copies: r.copies, totalTiyin: Number(r.total_tiyin), method: r.delivery_method ?? null,
    dueDate: r.due ?? null, recipient: r.delivery_name ?? null, phone: r.phone ?? null, address: r.address ?? null, readySince: new Date(r.ready_at).toISOString(),
    dispatch: r.dispatched_at ? { at: new Date(r.dispatched_at).toISOString(), courier: r.courier ?? null, taxiPhone: r.taxi_phone ?? null, taxiCar: r.taxi_car ?? null } : null })));
}

const phone = z.string().max(30).transform((s, c) => { const p = normalizePhone(s); if (!p) { c.addIssue({ code: "custom", message: "Haydovchi telefonini to‘g‘ri yozing" }); return z.NEVER; } return p; });
export const deliveryAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("setMethod"), orderId: z.string().uuid(), method: z.enum(["PRINTORA", "TAXI"]) }),
  z.object({ action: z.literal("dispatch"), orderId: z.string().uuid(), courierId: z.string().uuid().optional(), taxiPhone: phone.optional(),
    taxiCar: z.string().trim().max(20).optional().transform((x) => x || null) }),
]);

export async function applyDeliveryAction(ctx: Ctx, a: z.infer<typeof deliveryAction>): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new DeliveryError("not_found", "Faqat PRINTORA xodimi");
  const notice = await withContext(ctx, async (db) => {
    const o = (await db.query(
      "select o.status, o.delivery_method, o.org_id, g.order_prefix, o.org_number, g.is_test from orders o join organizations g on g.id = o.org_id where o.id = $1 for update of o",
      [a.orderId])).rows[0];
    if (!o || o.is_test !== localTestMode()) throw new DeliveryError("not_found", "Buyurtma topilmadi");
    if (["DELIVERED", "CANCELLED"].includes(o.status)) throw new DeliveryError("invalid", "Bu buyurtma yopilgan");
    const log = (action: string, details: Record<string, unknown>) =>
      audit(db, { zone: "internal", actorUserId: ctx.userId, orgId: o.org_id, action, entity: "order", entityId: a.orderId, details });
    if (a.action === "setMethod") {
      await db.query("update orders set delivery_method = $2, dispatched_at = null, dispatched_by = null, courier_id = null, courier_name = null, taxi_phone = null, taxi_car = null, updated_at = now() where id = $1",
        [a.orderId, a.method]);
      await log("order.delivery_method", { method: a.method });
      return null;
    }
    if (o.status !== "READY") throw new DeliveryError("invalid", "Faqat «Tayyor» buyurtmani jo‘natish mumkin");
    const method: Method = o.delivery_method ?? (a.courierId ? "PRINTORA" : "TAXI");
    if (method === "PRINTORA") {
      if (!a.courierId) throw new DeliveryError("invalid", "Kim olib borishini tanlang");
      if (!(await db.query("select 1 from internal_roles where user_id = $1", [a.courierId])).rowCount) throw new DeliveryError("invalid", "Bu odam PRINTORA xodimi emas");
    } else if (!a.taxiPhone) throw new DeliveryError("invalid", "Haydovchi telefonini yozing");
    const courier = method === "PRINTORA" ? (await db.query("select full_name from users where id = $1", [a.courierId])).rows[0]?.full_name ?? "" : "";
    await db.query(
      `update orders set delivery_method = $2, dispatched_at = now(), dispatched_by = $3, courier_id = $4, courier_name = $7, taxi_phone = $5, taxi_car = $6, updated_at = now() where id = $1`,
      [a.orderId, method, ctx.userId, method === "PRINTORA" ? a.courierId : null, method === "TAXI" ? a.taxiPhone : null, method === "TAXI" ? a.taxiCar : null, courier || null]);
    await log("order.dispatch", { method, courier_id: a.courierId ?? null, taxi_phone: a.taxiPhone ?? null, taxi_car: a.taxiCar ?? null });
    const code = orderCode(o.order_prefix, o.org_number);
    return method === "TAXI"
      ? t("delivery2.tgTaxi", { code, phone: formatPhone(a.taxiPhone!), car: a.taxiCar ? ` · ${a.taxiCar}` : "" })
      : t("delivery2.tgPrintora", { code, courier });
  });
  if (notice && telegramConfigured()) {
    try {
      const chats = await withContext(ctx, async (db) => (await db.query("select chat_id from telegram_order_notice($1, false)", [a.orderId])).rows.map((r) => String(r.chat_id)));
      const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
      await Promise.all([...new Set(chats)].map((c) => sendMessage(c, `${notice}\n${base}/workspace/orders/${a.orderId}`)));
    } catch (e) { console.warn("dispatch notify failed:", (e as Error).message); }
  }
}
