import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { formatUZS, parseSomToTiyin } from "@/lib/money";
import { todayYmd } from "@/lib/services/finance";
import { defectInput, recordDefect } from "@/lib/services/defects";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { t } from "@/i18n";

/**
 * 056 (PO 30.11.2026): a customer reports a problem with delivered books; PRINTORA reprints (brak, 051), pays back into
 * the advance (054, a CREDIT — no cash), or refuses with a reason. The customer is told in Telegram.
 */
export class ComplaintError extends Error { constructor(public code: "not_found" | "invalid", message: string) { super(message); } }
export type ComplaintStatus = "OPEN" | "REPRINT" | "COMPENSATED" | "REJECTED";
export interface Complaint {
  id: string; orgId: string; orgName: string; orderId: string; orderCode: string; bookId: string; title: string; qty: number; body: string; via: "SITE" | "STAFF";
  status: ComplaintStatus; decisionNote: string | null; compensationTiyin: number | null; reprintDone: boolean; createdAt: string; decidedAt: string | null; ageDays: number;
}

export const complaintInput = z.object({
  orderId: z.string().uuid(), bookId: z.string().uuid("Kitobni tanlang"), qty: z.coerce.number().int().min(1, "Kamida 1 dona").max(10000),
  body: z.string().trim().min(3, "Muammoni yozing").max(1000),
});
export const decisionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reprint"), id: z.string().regex(/^\d{1,18}$/), note: z.string().trim().max(500).optional().transform((s) => (s ? s : null)) }),
  z.object({ action: z.literal("compensate"), id: z.string().regex(/^\d{1,18}$/), amount: z.union([z.string(), z.number()]).transform((v, c) => {
    const x = parseSomToTiyin(String(v)); if (x == null || x <= 0) { c.addIssue({ code: "custom", message: "Summani so‘mda yozing" }); return z.NEVER; } return x; }),
    note: z.string().trim().max(500).optional().transform((s) => (s ? s : null)) }),
  z.object({ action: z.literal("reject"), id: z.string().regex(/^\d{1,18}$/), note: z.string().trim().min(3, "Sababini yozing").max(500) }),
  z.object({ action: z.literal("reprinted"), id: z.string().regex(/^\d{1,18}$/) }),
]);

const SELECT = `select c.*, g.name as org_name, g.order_prefix, o.org_number from complaints c join organizations g on g.id = c.org_id join orders o on o.id = c.order_id`;
const rowOf = (r: Record<string, unknown>): Complaint => ({
  id: String(r.id), orgId: r.org_id as string, orgName: String(r.org_name).replace(/\s*\(TEST\)$/, ""), orderId: r.order_id as string, orderCode: orderCode(r.order_prefix as string, r.org_number as number),
  bookId: r.book_id as string, title: r.title as string, qty: r.qty as number, body: r.body as string, via: r.via as "SITE" | "STAFF", status: r.status as ComplaintStatus,
  decisionNote: (r.decision_note as string) ?? null, compensationTiyin: r.compensation_tiyin != null ? Number(r.compensation_tiyin) : null, reprintDone: !!r.reprint_done_at,
  createdAt: new Date(r.created_at as string).toISOString(), decidedAt: r.decided_at ? new Date(r.decided_at as string).toISOString() : null,
  ageDays: Math.floor((Date.now() - +new Date(r.created_at as string)) / 86_400_000),
});

export async function createComplaint(ctx: Ctx, a: z.infer<typeof complaintInput>): Promise<{ id: string }> {
  if ((ctx.zone !== "workspace" && ctx.zone !== "internal") || !ctx.userId) throw new ComplaintError("not_found", "Buyurtma topilmadi");
  const r = await withContext(ctx, async (db) => {
    const o = (await db.query(
      `select o.org_id, o.status, g.is_test, g.order_prefix, o.org_number, g.name, (select title_snapshot from order_items i where i.order_id = o.id and i.book_id = $2 limit 1) as title
         from orders o join organizations g on g.id = o.org_id where o.id = $1`, [a.orderId, a.bookId])).rows[0];
    if (!o || (ctx.zone === "internal" && o.is_test !== localTestMode())) throw new ComplaintError("not_found", "Buyurtma topilmadi");
    if (o.status !== "DELIVERED") throw new ComplaintError("invalid", "Shikoyat yetkazilgan buyurtma bo‘yicha yoziladi");
    if (!o.title) throw new ComplaintError("invalid", "Bu kitob buyurtmada yo‘q");
    let id: string;
    try {
      id = String((await db.query(
        `insert into complaints(org_id, order_id, book_id, title, qty, body, via, is_test, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [o.org_id, a.orderId, a.bookId, String(o.title).replace(/\s*\(TEST\)$/, ""), a.qty, a.body, ctx.zone === "internal" ? "STAFF" : "SITE", o.is_test, ctx.userId])).rows[0].id);
    } catch (e) {
      if ((e as { constraint?: string }).constraint === "complaints_line") throw new ComplaintError("invalid", "Buyurtmadagidan ko‘p dona yozib bo‘lmaydi");
      throw e;
    }
    await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, orgId: o.org_id, action: "complaint.create", entity: "complaints", entityId: id, details: { qty: a.qty } });
    const staffChats = (await db.query("select chat_id from telegram_order_notice($1, true)", [a.orderId])).rows.map((x) => String(x.chat_id));
    return { id, code: orderCode(o.order_prefix, o.org_number), org: String(o.name).replace(/\s*\(TEST\)$/, ""), staffChats };
  });
  if (telegramConfigured()) {
    const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    const text = t("cmp.tgStaff", { org: r.org, code: r.code, qty: a.qty, body: a.body }) + `\n${base}/internal/complaints`;
    await Promise.all([...new Set(r.staffChats)].map((c) => sendMessage(c, text).catch(() => false)));
  }
  return { id: r.id };
}

export async function listComplaints(ctx: Ctx, filter: { orderId?: string; openOnly?: boolean } = {}): Promise<Complaint[]> {
  return withContext(ctx, async (db) => (await db.query(
    `${SELECT} where ($1::uuid is null or c.order_id = $1) and (not $2 or c.status = 'OPEN' or (c.status = 'REPRINT' and c.reprint_done_at is null))
       and ($3::boolean is null or c.is_test = $3) order by (c.status = 'OPEN') desc, c.created_at desc limit 300`,
    [filter.orderId ?? null, !!filter.openOnly, ctx.zone === "internal" ? localTestMode() : null])).rows.map(rowOf));
}

export async function decideComplaint(ctx: Ctx, a: z.infer<typeof decisionInput>): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new ComplaintError("not_found", "Faqat PRINTORA xodimi");
  const c = await withContext(ctx, async (db) => (await db.query(`${SELECT} where c.id = $1 and c.is_test = $2`, [a.id, localTestMode()])).rows[0]);
  if (!c) throw new ComplaintError("not_found", "Shikoyat topilmadi");
  if (a.action === "reprinted") {
    if (c.status !== "REPRINT" || c.reprint_done_at) throw new ComplaintError("invalid", "Bu shikoyat qayta chop kutmayapti");
    await withContext(ctx, async (db) => {
      await db.query("update complaints set reprint_done_at = now() where id = $1", [a.id]);
      await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId: c.org_id, action: "complaint.reprinted", entity: "complaints", entityId: a.id, details: {} });
    });
    return;
  }
  if (c.status !== "OPEN") throw new ComplaintError("invalid", "Bu shikoyat bo‘yicha qaror qabul qilingan");
  // a reprint is written as brak of the order (the paper leaves the warehouse, the loss counts in the profit)
  const defect = a.action === "reprint"
    ? await recordDefect(ctx, defectInput.parse({ orderId: c.order_id, bookId: c.book_id, stage: "PRINT", qty: String(c.qty), reason: `Shikoyat bo‘yicha qayta chop: ${c.body}`.slice(0, 500) }))
    : null;
  await withContext(ctx, async (db) => {
    let advanceId: string | null = null;
    if (a.action === "compensate") {
      advanceId = String((await db.query(
        "insert into customer_advances(org_id, kind, amount_tiyin, method, paid_on, note, is_test, created_by) values ($1, 'CREDIT', $2, null, $3::date, $4, $5, $6) returning id",
        [c.org_id, a.amount, todayYmd(), `Shikoyat bo‘yicha qoplash (${orderCode(c.order_prefix, c.org_number)})`, c.is_test, ctx.userId])).rows[0].id);
    }
    const r = await db.query(
      `update complaints set status = $2, decision_note = $3, compensation_tiyin = $4, defect_id = $5, advance_id = $6, decided_by = $7, decided_at = now()
        where id = $1 and status = 'OPEN' returning id`,
      [a.id, a.action === "reprint" ? "REPRINT" : a.action === "compensate" ? "COMPENSATED" : "REJECTED", a.note, a.action === "compensate" ? a.amount : null,
        defect?.id ?? null, advanceId, ctx.userId]);
    if (!r.rowCount) throw new ComplaintError("invalid", "Bu shikoyat bo‘yicha qaror qabul qilingan");
    await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId: c.org_id, action: `complaint.${a.action}`, entity: "complaints", entityId: a.id,
      details: { note: a.note, amount_tiyin: a.action === "compensate" ? a.amount : null } });
  });
  if (telegramConfigured()) {
    const text = a.action === "reprint" ? t("cmp.tgReprint", { code: orderCode(c.order_prefix, c.org_number), title: c.title, qty: c.qty })
      : a.action === "compensate" ? t("cmp.tgCompensate", { code: orderCode(c.order_prefix, c.org_number), sum: formatUZS(a.amount) })
      : t("cmp.tgReject", { code: orderCode(c.order_prefix, c.org_number), note: a.note });
    try {
      const chats = await withContext(ctx, async (db) => (await db.query("select distinct chat_id from telegram_links where org_id = $1", [c.org_id])).rows.map((x) => String(x.chat_id)));
      await Promise.all(chats.map((x) => sendMessage(x, text)));
    } catch (e) { console.warn("complaint notify failed:", (e as Error).message); }
  }
}
