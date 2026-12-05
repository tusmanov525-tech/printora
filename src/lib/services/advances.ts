import { z } from "zod";
import type { PoolClient } from "pg";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { formatUZS, parseSomToTiyin } from "@/lib/money";
import { todayYmd } from "@/lib/services/finance";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { t } from "@/i18n";

/**
 * 054 (PO 30.11.2026): a customer's advance — money paid before ordering. Each confirmed order is paid from what is
 * left by itself (a payment with method ADVANCE). A refund gives back what is left; a wrong row is voided with a reason.
 */
export class AdvanceError extends Error { constructor(public code: "not_found" | "invalid", message: string) { super(message); } }
export interface AdvanceRow { id: string; kind: "IN" | "REFUND" | "USED" | "CREDIT"; amountTiyin: number; method: string | null; date: string; note: string | null; orderId: string | null; orderCode: string | null; by: string | null; voidedAt: string | null; voidReason: string | null }

const som = z.union([z.string(), z.number()]).transform((v, c) => {
  const x = parseSomToTiyin(String(v));
  if (x == null || x <= 0) { c.addIssue({ code: "custom", message: "Summani so‘mda yozing, masalan 5 000 000" }); return z.NEVER; }
  return x;
});
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sanani tanlang");
export const advanceAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("in"), amount: som, method: z.enum(["CASH", "BANK_TRANSFER", "CARD"], { errorMap: () => ({ message: "To‘lov usulini tanlang" }) }), paidOn: ymd,
    note: z.string().trim().max(500).optional().transform((s) => (s ? s : null)) }),
  z.object({ action: z.literal("refund"), amount: som, method: z.enum(["CASH", "BANK_TRANSFER", "CARD"]), paidOn: ymd,
    note: z.string().trim().min(3, "Qaytarish sababini yozing").max(500) }),
  z.object({ action: z.literal("void"), id: z.string().regex(/^\d{1,18}$/), reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
]);

/** what the advance still holds (the database rule, 054) */
export async function advanceLeftDb(db: PoolClient, orgId: string): Promise<number> {
  return Number((await db.query("select advance_left($1) as l", [orgId])).rows[0].l);
}
export async function advanceLeft(ctx: Ctx, orgId: string): Promise<number> {
  if (ctx.zone === "workspace" && ctx.orgId !== orgId) return 0;
  return withContext(ctx, (db) => advanceLeftDb(db, orgId));
}

/** 054: called inside the status change when an order is confirmed — pays it from the advance (as much as there is) */
export async function payFromAdvance(db: PoolClient, ctx: Ctx, orderId: string): Promise<number> {
  const o = (await db.query(
    `select o.org_id, o.total_tiyin, (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null) as paid
       from orders o where o.id = $1`, [orderId])).rows[0];
  if (!o) return 0;
  await db.query("select 1 from organizations where id = $1 for update", [o.org_id]); // one change of the advance at a time
  const left = await advanceLeftDb(db, o.org_id);
  const amount = Math.min(left, Number(o.total_tiyin) - Number(o.paid));
  if (amount <= 0) return 0;
  const id = (await db.query(
    `insert into payments(org_id, order_id, amount_tiyin, method, paid_on, note, created_by) values ($1, $2, $3, 'ADVANCE', $4::date, $5, $6) returning id`,
    [o.org_id, orderId, amount, todayYmd(), "Avansdan (avtomatik)", ctx.userId])).rows[0].id;
  await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId: o.org_id, action: "payment.create", entity: "payment", entityId: id, details: { method: "ADVANCE", amount_tiyin: amount } });
  return amount;
}

/**
 * Review 5 (05.12.2026): money that comes into the advance while the customer already owes for confirmed orders pays
 * those orders at once, the oldest first — the same rule as on confirmation (054). Before, it stayed in the advance:
 * the customer looked like a debtor (debts page, payment reminders) although its money was already with PRINTORA.
 */
export async function payOpenFromAdvance(db: PoolClient, ctx: Ctx, orgId: string): Promise<number> {
  const open = (await db.query(
    `select o.id from orders o
      where o.org_id = $1 and o.status = any($2::text[])
        and o.total_tiyin > (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null)
      order by o.created_at, o.id`, [orgId, ["CONFIRMED", "PRINTING", "READY", "DELIVERED"]])).rows;
  let used = 0;
  for (const o of open) {
    const n = await payFromAdvance(db, ctx, o.id);
    if (n <= 0) break;
    used += n;
  }
  return used;
}
export async function applyAdvanceAction(ctx: Ctx, orgId: string, a: z.infer<typeof advanceAction>): Promise<{ leftTiyin: number }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new AdvanceError("not_found", "Faqat PRINTORA xodimi");
  const r = await withContext(ctx, async (db) => {
    const g = (await db.query("select id, name, is_test from organizations where id = $1 for update", [orgId])).rows[0];
    if (!g || g.is_test !== localTestMode()) throw new AdvanceError("not_found", "Mijoz topilmadi");
    if (a.action !== "void" && a.paidOn > todayYmd()) throw new AdvanceError("invalid", "Kelajakdagi sana bo‘lmaydi");
    if (a.action === "void") {
      const row = (await db.query("select kind, amount_tiyin from customer_advances where id = $1 and org_id = $2 and voided_at is null", [a.id, orgId])).rows[0];
      if (!row) throw new AdvanceError("not_found", "Yozuv topilmadi yoki allaqachon bekor qilingan");
      // review 30.11.2026: a compensation given on a complaint stays (057 refuses it in the database too)
      if ((await db.query("select 1 from complaints where advance_id = $1", [a.id])).rowCount) throw new AdvanceError("invalid", "Bu shikoyat bo‘yicha berilgan kompensatsiya — bekor qilib bo‘lmaydi");
      if (row.kind !== "REFUND" && Number(row.amount_tiyin) > (await advanceLeftDb(db, orgId))) throw new AdvanceError("invalid", "Bu avansning bir qismi buyurtmalarga ishlatilgan — avval o‘sha to‘lovlarni bekor qiling");
      await db.query("update customer_advances set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1", [a.id, ctx.userId, a.reason]);
      await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId, action: "advance.void", entity: "customer_advances", entityId: a.id, details: { reason: a.reason } });
      return { name: g.name as string, left: await advanceLeftDb(db, orgId), notify: null as string | null };
    }
    if (a.action === "refund" && a.amount > (await advanceLeftDb(db, orgId))) throw new AdvanceError("invalid", "Qaytarish summasi avans qoldig‘idan ko‘p");
    const id = (await db.query(
      "insert into customer_advances(org_id, kind, amount_tiyin, method, paid_on, note, is_test, created_by) values ($1, $2, $3, $4, $5::date, $6, $7, $8) returning id",
      [orgId, a.action === "in" ? "IN" : "REFUND", a.amount, a.method, a.paidOn, a.note, localTestMode(), ctx.userId])).rows[0].id;
    await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId, action: a.action === "in" ? "advance.in" : "advance.refund", entity: "customer_advances", entityId: String(id),
      details: { amount_tiyin: a.amount, method: a.method, paid_on: a.paidOn } });
    if (a.action === "in") await payOpenFromAdvance(db, ctx, orgId);
    const left = await advanceLeftDb(db, orgId);
    return { name: g.name as string, left, notify: t(a.action === "in" ? "adv.tgIn" : "adv.tgRefund", { sum: formatUZS(a.amount), left: formatUZS(left) }) };
  });
  if (r.notify && telegramConfigured()) {
    try {
      const chats = await withContext(ctx, async (db) => (await db.query("select distinct chat_id from telegram_links where org_id = $1", [orgId])).rows.map((x) => String(x.chat_id)));
      await Promise.all(chats.map((c) => sendMessage(c, r.notify!)));
    } catch (e) { console.warn("advance notify failed:", (e as Error).message); }
  }
  return { leftTiyin: r.left };
}

/** the advance history of a customer: money in, refunds and what orders took from it */
export async function listAdvances(ctx: Ctx, orgId: string): Promise<AdvanceRow[]> {
  if (ctx.zone === "workspace" && ctx.orgId !== orgId) return [];
  const staff = ctx.zone === "internal";
  return withContext(ctx, async (db) => {
    const a = (await db.query(
      `select a.id, a.kind, a.amount_tiyin, a.method, to_char(a.paid_on, 'YYYY-MM-DD') as d, a.note, a.created_at, ${staff ? "u.full_name" : "null"} as by, a.voided_at, ${staff ? "a.void_reason" : "null"} as void_reason
         from customer_advances a left join users u on u.id = a.created_by where a.org_id = $1`, [orgId])).rows;
    const used = (await db.query(
      `select p.id, p.amount_tiyin, to_char(p.paid_on, 'YYYY-MM-DD') as d, p.created_at, p.order_id, g.order_prefix || '-' || lpad(o.org_number::text, 6, '0') as code, p.voided_at
         from payments p join orders o on o.id = p.order_id join organizations g on g.id = o.org_id where p.org_id = $1 and p.method = 'ADVANCE'`, [orgId])).rows;
    return [
      ...a.map((r): AdvanceRow & { at: number } => ({ id: String(r.id), kind: r.kind, amountTiyin: Number(r.amount_tiyin), method: r.method, date: r.d, note: r.note ?? null, orderId: null, orderCode: null,
        by: r.by ?? null, voidedAt: r.voided_at ? new Date(r.voided_at).toISOString() : null, voidReason: r.void_reason ?? null, at: +new Date(r.created_at) })),
      ...used.map((r): AdvanceRow & { at: number } => ({ id: "p" + r.id, kind: "USED", amountTiyin: Number(r.amount_tiyin), method: null, date: r.d, note: null, orderId: r.order_id, orderCode: r.code,
        by: null, voidedAt: r.voided_at ? new Date(r.voided_at).toISOString() : null, voidReason: null, at: +new Date(r.created_at) })),
    ].sort((x, y) => y.at - x.at).map(({ at: _at, ...r }) => r);
  });
}
