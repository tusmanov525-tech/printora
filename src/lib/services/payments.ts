import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { parseSomToTiyin } from "@/lib/money";
import { orderCode } from "@/lib/orderNumber";

/**
 * Step 4 — customer payments and PRINTORA receivables (D-41). PO decisions 09.11.2026:
 * debt counts orders from CONFIRMED on; a payment belongs to ONE order; no payment above the
 * remaining amount; a wrong payment is voided with a reason (never deleted or edited).
 * The database enforces all of these again (db/migrations/009_payments.sql).
 * Local test records only — no payment gateway, no real money (D-65).
 */
export const DEBT_STATUSES = ["CONFIRMED", "PRINTING", "READY", "DELIVERED"] as const;
export const PAYMENT_METHODS = ["CASH", "BANK_TRANSFER", "CARD"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const MAX_PAYMENT_NOTE = 500;

const tashkentToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date()); // yyyy-mm-dd

/**
 * ChatGPT review (step 4, #1): only real calendar dates. Date.parse("2026-02-31") rolls over to 3 March,
 * so the date is rebuilt from its parts and must give back exactly the same year, month and day.
 */
export function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 2000 || mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
export const MIN_VOID_REASON = 3; // same rule in the database (010_payment_rules.sql)

export const paymentInput = z.object({
  amount: z.string().transform((s, c) => {
    const t = parseSomToTiyin(s);
    if (t === null || t <= 0) { c.addIssue({ code: "custom", message: "Summani so‘mda kiriting, masalan 150 000" }); return z.NEVER; }
    return t;
  }),
  method: z.enum(PAYMENT_METHODS, { errorMap: () => ({ message: "To‘lov usulini tanlang" }) }),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sanani tanlang")
    .refine(isRealDate, "Bunday sana yo‘q")
    .refine((d) => d <= tashkentToday(), "Kelajakdagi sana bo‘lishi mumkin emas"),
  note: z.string().trim().max(MAX_PAYMENT_NOTE).optional().transform((s) => (s ? s : null)),
});
export type PaymentInput = z.infer<typeof paymentInput>;

export const voidInput = z.object({
  reason: z.string().trim().min(MIN_VOID_REASON, "Bekor qilish sababini yozing (kamida 3 belgi)").max(MAX_PAYMENT_NOTE),
});

export class PaymentError extends Error {
  constructor(
    public code: "not_found" | "not_allowed" | "status_not_payable" | "above_remaining" | "already_voided" | "test_data_mix",
    message: string,
    public remainingTiyin?: number,
  ) { super(message); }
}

interface Pg { code?: string; constraint?: string; message?: string }

/** Records a payment for one order (PRINTORA staff). */
export async function recordPayment(ctx: Ctx, orderId: string, input: PaymentInput): Promise<{ id: string; remainingTiyin: number }> {
  if (ctx.zone !== "internal") throw new PaymentError("not_allowed", "To‘lovni faqat PRINTORA xodimi kiritadi");
  return withContext(ctx, async (db) => {
    const o = await db.query(
      `select o.id, o.org_id, o.status, o.total_tiyin, o.org_number, g.order_prefix,
              (select coalesce(sum(amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null) as paid
         from orders o join organizations g on g.id = o.org_id where o.id = $1`,
      [orderId],
    );
    if (!o.rowCount) throw new PaymentError("not_found", "Buyurtma topilmadi");
    const x = o.rows[0];
    if (!(DEBT_STATUSES as readonly string[]).includes(x.status)) {
      throw new PaymentError("status_not_payable", "To‘lov faqat tasdiqlangan buyurtmaga kiritiladi");
    }
    const remaining = Number(x.total_tiyin) - Number(x.paid);
    if (input.amount > remaining) {
      throw new PaymentError("above_remaining", "Summa buyurtma qoldig‘idan ko‘p", remaining);
    }
    let id: string;
    try {
      id = (await db.query(
        "insert into payments(org_id, order_id, amount_tiyin, method, paid_on, note, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id",
        [x.org_id, orderId, input.amount, input.method, input.paidOn, input.note, ctx.userId],
      )).rows[0].id;
    } catch (e) {
      // the database re-checks under a lock (parallel payments); translate its refusals
      const c = (e as Pg).constraint;
      if (c === "payments_not_above_remaining") throw new PaymentError("above_remaining", "Summa buyurtma qoldig‘idan ko‘p (boshqa to‘lov hozirgina kiritildi)");
      if (c === "payments_test_data_separation") throw new PaymentError("test_data_mix", "Sinov va haqiqiy ma’lumotlarni aralashtirib bo‘lmaydi");
      throw e;
    }
    await audit(db, {
      zone: ctx.zone, actorUserId: ctx.userId, orgId: x.org_id, action: "payment.create", entity: "payment", entityId: id,
      details: { order: orderCode(x.order_prefix, x.org_number), amount_tiyin: input.amount, method: input.method, paid_on: input.paidOn },
    });
    return { id, remainingTiyin: remaining - input.amount };
  });
}

/** Voids a payment with a reason (PRINTORA staff). The payment stays in history. */
export async function voidPayment(ctx: Ctx, paymentId: string, reason: string): Promise<void> {
  if (ctx.zone !== "internal") throw new PaymentError("not_allowed", "To‘lovni faqat PRINTORA xodimi bekor qiladi");
  await withContext(ctx, async (db) => {
    const r = await db.query(
      "update payments set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null returning org_id, order_id, amount_tiyin",
      [paymentId, ctx.userId, reason],
    );
    if (!r.rowCount) {
      const cur = await db.query("select voided_at from payments where id = $1", [paymentId]);
      if (!cur.rowCount) throw new PaymentError("not_found", "To‘lov topilmadi");
      throw new PaymentError("already_voided", "To‘lov allaqachon bekor qilingan");
    }
    await audit(db, {
      zone: ctx.zone, actorUserId: ctx.userId, orgId: r.rows[0].org_id, action: "payment.void", entity: "payment", entityId: paymentId,
      details: { order_id: r.rows[0].order_id, amount_tiyin: Number(r.rows[0].amount_tiyin), reason },
    });
  });
}

export interface PaymentRow {
  id: string; amountTiyin: number; method: PaymentMethod; paidOn: string; note: string | null; createdAt: Date;
  by: string | null; voidedAt: Date | null; voidReason: string | null; voidedBy: string | null;
}

/**
 * Payments of one order.
 * PO decision 09.11.2026: the payment note and the void reason are INTERNAL — customers get amount, date,
 * method and a «voided» mark only. Staff names are internal too. These columns are not even selected for
 * the customer zone, so they never leave the database for a customer request.
 */
export async function listPayments(ctx: Ctx, orderId: string): Promise<PaymentRow[]> {
  return withContext(ctx, async (db) => {
    const staff = ctx.zone === "internal";
    const r = await db.query(
      `select p.id, p.amount_tiyin, p.method, to_char(p.paid_on, 'YYYY-MM-DD') as paid_on,
              ${staff ? "p.note" : "null"} as note, p.created_at, p.voided_at, ${staff ? "p.void_reason" : "null"} as void_reason,
              ${staff ? "c.full_name" : "null"} as by_name, ${staff ? "v.full_name" : "null"} as voided_by_name
         from payments p left join users c on c.id = p.created_by left join users v on v.id = p.voided_by
        where p.order_id = $1 order by p.created_at, p.id`,
      [orderId],
    );
    return r.rows.map((x) => ({
      id: x.id, amountTiyin: Number(x.amount_tiyin), method: x.method, paidOn: x.paid_on, note: x.note ?? null, createdAt: x.created_at,
      by: x.by_name ?? null, voidedAt: x.voided_at ?? null, voidReason: x.void_reason ?? null, voidedBy: x.voided_by_name ?? null,
    }));
  });
}

/** Paid and remaining amount of an order; `inDebt` = the order counts toward the customer's debt. */
export function orderBalance(status: string, totalTiyin: number, payments: Pick<PaymentRow, "amountTiyin" | "voidedAt">[]) {
  const paidTiyin = payments.filter((p) => !p.voidedAt).reduce((s, p) => s + p.amountTiyin, 0);
  const inDebt = (DEBT_STATUSES as readonly string[]).includes(status);
  return { inDebt, paidTiyin, remainingTiyin: inDebt ? totalTiyin - paidTiyin : 0 };
}

export interface DebtRow {
  orgId: string; orgName: string; orderPrefix: string;
  billedTiyin: number; paidTiyin: number; remainingTiyin: number; openOrders: number;
}

/**
 * Receivables per customer organisation: billed = sum of orders from CONFIRMED on; paid = active payments
 * on those orders; remaining = billed − paid. RLS: staff see all customers, a customer sees only itself.
 */
export async function listDebts(ctx: Ctx, filter: { onlyOpen?: boolean } = {}): Promise<DebtRow[]> {
  return withContext(ctx, async (db) => {
    const r = await db.query(
      `with o as (
         select o.org_id, o.total_tiyin,
                (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null) as paid
           from orders o where o.status = any($1::text[])
       )
       select g.id as org_id, g.name, g.order_prefix,
              coalesce(sum(o.total_tiyin), 0) as billed, coalesce(sum(o.paid), 0) as paid,
              count(*) filter (where o.total_tiyin > o.paid)::int as open_orders
         from organizations g left join o on o.org_id = g.id
        group by g.id, g.name, g.order_prefix
        order by coalesce(sum(o.total_tiyin), 0) - coalesce(sum(o.paid), 0) desc, g.name`,
      [DEBT_STATUSES],
    );
    const rows = r.rows.map((x) => ({
      orgId: x.org_id, orgName: x.name, orderPrefix: x.order_prefix,
      billedTiyin: Number(x.billed), paidTiyin: Number(x.paid), remainingTiyin: Number(x.billed) - Number(x.paid), openOrders: x.open_orders,
    }));
    return filter.onlyOpen ? rows.filter((d) => d.remainingTiyin > 0) : rows;
  });
}
