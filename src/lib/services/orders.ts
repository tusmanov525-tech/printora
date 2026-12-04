import { z } from "zod";
import { formatUZS } from "@/lib/money";
import { payFromAdvance } from "@/lib/services/advances";
import { addWorkdays, etaDays, etaInputsDb } from "@/lib/services/eta";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { takePaperForOrder } from "@/lib/services/paperOut";
import { orderCode } from "@/lib/orderNumber";
import { DEBT_STATUSES } from "@/lib/services/payments";
import { normalizePhone } from "@/lib/phone";

export const ORDER_STATUSES = ["NEW", "CONFIRMED", "PRINTING", "READY", "DELIVERED", "CANCELLED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const MAX_LINES = 50;
export const MAX_QTY = 10000;

const line = z.object({
  bookId: z.string().uuid(),
  /** 026 (PO 19.11.2026): the chosen paper; empty = the book's recommended / the default paper */
  paperTypeId: z.string().uuid().optional(),
  quantity: z.coerce.number().int("Butun son bo‘lishi kerak").min(1, "Kamida 1 dona").max(MAX_QTY, `Ko‘pi bilan ${MAX_QTY} dona`),
});

/**
 * Delivery details (PO 10.11.2026; own fields since migration 011, PO 13.11.2026): recipient, phone and
 * address, stored in orders.delivery_*. Optional — staff may place an order without them.
 * After placing, only PRINTORA staff change them, with a reason; every change is kept (option b).
 */
export const deliveryInput = z.object({
  name: z.string().trim().min(2, "Ism-familiyani yozing").max(120),
  phone: z.string().transform((s, c) => {
    const p = normalizePhone(s);
    if (!p) { c.addIssue({ code: z.ZodIssueCode.custom, message: "Telefon raqami noto‘g‘ri (masalan: 90 123 45 67)" }); return z.NEVER; }
    return p;
  }),
  address: z.string().trim().min(5, "Yetkazish manzilini yozing").max(300),
});
export type DeliveryInput = z.infer<typeof deliveryInput>;
const MAX_NOTE = 1000;

/** 042 (PO 29.11.2026): «Qachongacha kerak?» — optional; from today up to a year ahead (Tashkent days) */
const todayTash = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
export const dueDateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sanani tanlang")
  .refine((d) => d >= todayTash(), "O‘tgan sanani tanlab bo‘lmaydi")
  .refine((d) => d <= new Date(Date.now() + 366 * 86400000).toISOString().slice(0, 10), "Ko‘pi bilan bir yil oldinga");
/** 048: the nasiya price of a line from its fast-payment price — whole so‘m (same rule as the database's reprice) */
export const creditUnit = (fastTiyin: number, pct: number) => Math.round((fastTiyin * (100 + pct)) / 10000) * 100;

export const orderInput = z.object({
  items: z.array(line).min(1, "Kamida bitta kitob tanlang").max(MAX_LINES, `Ko‘pi bilan ${MAX_LINES} xil kitob`)
    .refine((a) => new Set(a.map((x) => x.bookId)).size === a.length, "Bir kitob ikki marta kiritilgan"),
  note: z.string().trim().max(MAX_NOTE).optional().transform((s) => (s ? s : null)),
  delivery: deliveryInput.optional(),
  dueDate: z.union([z.literal(""), dueDateInput]).optional().transform((x) => x || null),
  /** 048 (PO 30.11.2026): «Tez to‘lov» (the usual price) or «Nasiya» (+ the surcharge); used only when the surcharge is on */
  payTerm: z.enum(["FAST", "CREDIT"]).optional(),
});
export type OrderInput = z.infer<typeof orderInput>;

export const MIN_DELIVERY_REASON = 3; // same rule in the database (011_order_delivery.sql)
export const deliveryChangeInput = deliveryInput.extend({
  reason: z.string().trim().min(MIN_DELIVERY_REASON, "O‘zgartirish sababini yozing (kamida 3 belgi)").max(500),
});
export type DeliveryChangeInput = z.infer<typeof deliveryChangeInput>;
/** Delivery details cannot change once the order is finished. */
export const DELIVERY_FINAL: readonly OrderStatus[] = ["DELIVERED", "CANCELLED"];

export const internalOrderInput = orderInput.extend({ orgId: z.string().uuid("Mijozni tanlang") });

export class OrderError extends Error {
  constructor(
    public code: "book_unavailable" | "org_unavailable" | "not_found" | "status_not_allowed" | "status_conflict" | "delivery_evidence_required" | "test_data_mix" | "has_payments" | "delivery_final" | "delivery_unchanged" | "credit_limit" | "contract_pending",
    message: string,
    public current?: OrderStatus,
  ) { super(message); }
}

/**
 * Step 3 — allowed status changes (v0.1 technical default, PROPOSED DEFAULT; mirrors
 * order_status_allowed() in db/migrations/006_order_status.sql, which the database enforces).
 * Cancelling after printing has started needs D-57 (PROPOSED DEFAULT) and is not offered in v0.1.
 */
export const STATUS_FLOW: Record<OrderStatus, readonly OrderStatus[]> = {
  NEW: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PRINTING", "CANCELLED"],
  PRINTING: ["READY"],
  READY: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};
export const MAX_STATUS_NOTE = 500;

/**
 * PO 13.11.2026 (replaces the local-only K-23 switch): DELIVERED is reached in two ways, both recorded
 * by the database (012_order_receipt.sql) — the customer confirms in their cabinet (confirmReceipt), or
 * PRINTORA staff confirm after learning the books arrived, writing how they know (the status note).
 */
export const MIN_RECEIPT_NOTE = 3;

export const statusInput = z.object({
  from: z.enum(ORDER_STATUSES),
  to: z.enum(ORDER_STATUSES),
  note: z.string().trim().max(MAX_STATUS_NOTE, `Ko‘pi bilan ${MAX_STATUS_NOTE} belgi`).optional().transform((s) => (s ? s : null)),
}).superRefine((v, c) => {
  if (v.to === "CANCELLED" && !v.note) c.addIssue({ code: "custom", path: ["note"], message: "Bekor qilish sababini yozing" });
});
export type StatusInput = z.infer<typeof statusInput>;

/**
 * Changes an order status (PRINTORA staff only). `from` is the status the user saw: if the order
 * was changed meanwhile, nothing is written and status_conflict is returned (no lost updates).
 * The database checks the transition again and writes the history row itself (trigger).
 */
export async function changeOrderStatus(ctx: Ctx, id: string, input: StatusInput): Promise<{ status: OrderStatus; warnings: string[] }> {
  if (ctx.zone !== "internal") throw new OrderError("status_not_allowed", "Holatni faqat PRINTORA xodimi o‘zgartiradi");
  if (!STATUS_FLOW[input.from].includes(input.to)) throw new OrderError("status_not_allowed", "Bu holatga o‘tkazib bo‘lmaydi");
  if (input.to === "DELIVERED" && (input.note ?? "").length < MIN_RECEIPT_NOTE) {
    throw new OrderError("delivery_evidence_required", "Kitoblar mijozga yetib borganini qanday bilganingizni yozing (masalan: mijoz telefonda tasdiqladi)");
  }
  return withContext(ctx, async (db) => {
    await db.query("select set_config('app.status_note', $1, true)", [input.note ?? ""]);
    // step 4: an order with active payments cannot be cancelled (009) — explain instead of a raw error
    if (input.to === "CANCELLED") {
      const p = await db.query("select count(*)::int n from payments where order_id = $1 and voided_at is null", [id]);
      if (p.rows[0].n > 0) throw new OrderError("has_payments", "Buyurtmada to‘lov bor. Avval to‘lovlarni sabab bilan bekor qiling, keyin buyurtmani bekor qiling.");
    }
    const upd = () => db.query(
      `update orders o set status = $2, updated_at = now(),
              received_via = case when $2 = 'DELIVERED' then 'STAFF' else o.received_via end,
              received_note = case when $2 = 'DELIVERED' then $4 else o.received_note end
         from organizations g where o.id = $1 and o.status = $3 and g.id = o.org_id returning o.org_id, o.org_number, g.order_prefix`,
      [id, input.to, input.from, input.note],
    );
    let r: Awaited<ReturnType<typeof upd>>;
    await db.query("savepoint credit_check");
    try { r = await upd(); await db.query("release savepoint credit_check"); } catch (e) {
      await db.query("rollback to savepoint credit_check");
      // 047 (PO 30.11.2026): the customer's debt would go above their limit
      if ((e as { constraint?: string }).constraint === "orders_credit_limit") {
        const x = (await db.query(
          `select g.credit_limit_tiyin as lim, o.total_tiyin as tot,
                  (select coalesce(sum(q.total_tiyin - (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = q.id and p.voided_at is null)), 0)
                     from orders q where q.org_id = o.org_id and q.id <> o.id and q.status in ('CONFIRMED', 'PRINTING', 'READY', 'DELIVERED')) as debt
             from orders o join organizations g on g.id = o.org_id where o.id = $1`, [id])).rows[0];
        throw new OrderError("credit_limit", `Qarz limitidan oshadi: limit ${formatUZS(Number(x.lim))}, hozirgi qarz ${formatUZS(Number(x.debt))}, bu buyurtma ${formatUZS(Number(x.tot))}. Avval qarz to‘lansin yoki limitni oshiring.`);
      }
      throw e;
    }
    if (!r.rowCount) {
      const cur = await db.query("select status from orders where id = $1", [id]);
      if (!cur.rowCount) throw new OrderError("not_found", "Buyurtma topilmadi");
      throw new OrderError("status_conflict", "Buyurtma holati boshqa xodim tomonidan o‘zgartirilgan. Sahifani yangilang.", cur.rows[0].status);
    }
    await audit(db, {
      zone: ctx.zone, actorUserId: ctx.userId, orgId: r.rows[0].org_id, action: "order.status", entity: "order", entityId: id,
      details: { code: orderCode(r.rows[0].order_prefix, r.rows[0].org_number), from: input.from, to: input.to, note: input.note },
    });
    // 029 (PO 19.11.2026): printing starts → the paper leaves the warehouse; a problem there never stops the order
    let warnings: string[] = [];
    // 060 (PO 1.12.2026): confirmed → the estimated ready day (the queue already holds this order now)
    if (input.to === "CONFIRMED") {
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
      const inp = await etaInputsDb(db, ctx);
      await db.query("update orders set eta_date = $2::date where id = $1", [id, addWorkdays(today, etaDays(inp, 0, true))]);
    }
    // 054 (PO 30.11.2026): confirmed → paid from the customer's advance, as much as it holds
    if (input.to === "CONFIRMED") {
      const used = await payFromAdvance(db, ctx, id);
      if (used > 0) warnings = [`Avansdan ${formatUZS(used)} yechildi.`];
    }
    if (input.to === "PRINTING") {
      await db.query("savepoint paper_out");
      try {
        warnings = await takePaperForOrder(db, ctx, id, orderCode(r.rows[0].order_prefix, r.rows[0].org_number));
        await db.query("release savepoint paper_out");
      } catch (e) {
        await db.query("rollback to savepoint paper_out");
        console.warn("paper out failed:", (e as Error).message);
        warnings = ["Qog‘ozni ombordan avtomatik chiqim qilib bo‘lmadi — Omborda qo‘lda «Chiqim» qiling."];
      }
    }
    return { status: input.to, warnings };
  });
}

/**
 * Places an order. Prices come ONLY from the database at the moment of ordering and are
 * frozen into order_items (D-37); the client never sends prices.
 * - zone "workspace": order for the caller's active organisation (RLS enforces org_id).
 * - zone "internal": PRINTORA staff place an order on behalf of a customer (placed_via = PRINTORA).
 */
export async function placeOrder(ctx: Ctx, orgId: string, input: OrderInput): Promise<{ id: string; code: string; orgNumber: number; totalTiyin: number }> {
  if (ctx.zone === "workspace" && ctx.orgId !== orgId) throw new Error("workspace order must target the active organisation");
  return withContext(ctx, async (db) => {
    const org = await db.query("select id, order_prefix, is_test, discount_pct from organizations where id = $1 and status = 'ACTIVE'", [orgId]);
    if (!org.rowCount) throw new OrderError("org_unavailable", "Mijoz topilmadi yoki faol emas");
    // 071 (PO 04.12.2026): a customer first accepts the contract PRINTORA made with it (staff may still order for it)
    if (ctx.zone === "workspace" && (await db.query(
      "select 1 from contracts where org_id = $1 and cancelled_at is null and accepted_at is null and valid_until >= (now() at time zone 'Asia/Tashkent')::date limit 1", [orgId])).rowCount) {
      throw new OrderError("contract_pending", "Avval PRINTORA bilan shartnomani tasdiqlang — «Shartnoma» sahifasida «Tasdiqlayman» tugmasi");
    }
    // PO 2026-11-09: a test account cannot place an order for a real organisation and vice versa
    // (the database refuses it too — orders_test_data_separation)
    if (ctx.userId) {
      const u = await db.query("select is_test from users where id = $1", [ctx.userId]);
      if (u.rowCount && u.rows[0].is_test !== org.rows[0].is_test) {
        throw new OrderError("test_data_mix", "Sinov va haqiqiy ma’lumotlarni aralashtirib bo‘lmaydi: hisob va tashkilot turi har xil");
      }
    }

    const ids = input.items.map((i) => i.bookId);
    // K-13: shared lock per book (in id order). A price change takes the exclusive lock, so the
    // price read here is the price in force when this order commits. Advisory locks need no UPDATE
    // right, unlike FOR SHARE under RLS.
    await db.query("select pg_advisory_xact_lock_shared(hashtextextended('book:' || x::text, 0)) from unnest($1::uuid[]) x order by x", [ids]);
    // PO 2026-11-09: test organisations order only test books, real organisations only real books
    // (also enforced by the database, 008_test_data_separation.sql)
    // PO 13.11.2026: a private book can be ordered only by its owner organisation (also enforced by the database, 014)
    const books = await db.query("select id, title, price_tiyin, pages, paper_type_id from books where id = any($1::uuid[]) and is_active and is_test = $2 and book_visible_to(org_id, $3)", [ids, org.rows[0].is_test, orgId]); // 063: brand branches share
    if (books.rowCount !== ids.length) throw new OrderError("book_unavailable", "Tanlangan kitoblardan biri katalogda yo‘q yoki yashirilgan");
    const byId = new Map(books.rows.map((b) => [b.id as string, b]));

    // 026: paper — chosen, else the book's recommended, else the default; a dearer paper adds pages × per-page surcharge
    // 027: a paper belongs to a format (A4 / A5); its format must be switched on; A5 = a percentage of the A4 price
    const formats = new Map((await db.query(
      `select f.id, f.code, f.price_pct, f.is_default, f.is_active, i.name as cover_name, (select p.price_tiyin from price_item_prices p where p.item_id = f.cover_item_id and p.valid_from <= (now() at time zone 'Asia/Tashkent')::date order by p.valid_from desc limit 1) as cover_price
         from book_formats f left join price_items i on i.id = f.cover_item_id`)).rows.map((f) => [f.id as string, f]));
    const papers = (await db.query("select id, name, surcharge_per_page_tiyin, is_default, is_active, format_id from paper_types")).rows
      .filter((p) => p.is_active && formats.get(p.format_id)?.is_active);
    const def = papers.find((p) => p.is_default && formats.get(p.format_id)?.is_default) ?? null;
    const disc = Number(org.rows[0].discount_pct ?? 0);
    const lines = input.items.map((i) => {
      const b = byId.get(i.bookId)!;
      let paper = i.paperTypeId ? papers.find((p) => p.id === i.paperTypeId) : papers.find((p) => p.id === b.paper_type_id) ?? def;
      if (i.paperTypeId && !paper) throw new OrderError("book_unavailable", "Tanlangan qog‘oz turi mavjud emas");
      paper = paper ?? null;
      const surcharge = paper && b.pages ? BigInt(paper.surcharge_per_page_tiyin) * BigInt(b.pages) : 0n;
      const fmt = paper ? formats.get(paper.format_id) : undefined;
      const pct = fmt ? Number(fmt.price_pct) : 100;
      // 028: the format's cover (A4 → A3 muqova, A5 → A4 muqova) at today's calculator price
      const cover = fmt?.cover_price != null ? BigInt(fmt.cover_price) : 0n;
      const list = BigInt(Math.round((Number(b.price_tiyin) * pct) / 100 / 100) * 100) + surcharge + cover;
      // 044 (PO 30.11.2026): the customer's own discount, on the whole line price, rounded to whole so‘m
      const unit = disc > 0 ? BigInt(Math.round((Number(list) * (100 - disc)) / 100 / 100) * 100) : list;
      return { bookId: i.bookId, title: b.title as string, unit, list: disc > 0 ? list : null, qty: i.quantity, total: unit * BigInt(i.quantity),
        paperId: paper?.id ?? null, paperName: (paper?.name as string) ?? null, surcharge, formatCode: (fmt?.code as string) ?? null, formatPct: fmt ? pct : null,
        coverName: cover > 0n ? ((fmt?.cover_name as string) ?? null) : null, cover };
    });
    // 045 (PO 30.11.2026): from N copies PRINTORA delivers itself, below that by taxi (the customer pays the driver)
    const freeFrom = Number((await db.query("select delivery_free_from from public_site()")).rows[0]?.delivery_free_from ?? 100);
    // 048 (PO 30.11.2026): nasiya costs more; a fast payment keeps the usual price (only while the surcharge is switched on)
    // 050: and only for a customer PRINTORA trusts — everyone else orders as before
    const site = (await db.query("select credit_markup_pct, fast_pay_days from pay_terms_for($1)", [orgId])).rows[0];
    const markup = Number(site?.credit_markup_pct ?? 0);
    if (input.payTerm === "CREDIT" && !(markup > 0)) throw new OrderError("credit_limit", "Bu mijozga nasiya ochilmagan");
    const term: "FAST" | "CREDIT" | null = markup > 0 ? (input.payTerm ?? "FAST") : null;
    if (term) {
      for (const l of lines) {
        (l as { fast?: bigint }).fast = l.unit;
        if (term === "CREDIT") { l.unit = BigInt(creditUnit(Number(l.unit), markup)); l.total = l.unit * BigInt(l.qty); }
      }
    }
    const grand = lines.reduce((s, l) => s + l.total, 0n);
    const copiesAll = lines.reduce((s, l) => s + l.qty, 0);
    const method = copiesAll >= freeFrom ? "PRINTORA" : "TAXI";

    const o = await db.query(
      `insert into orders(org_id, total_tiyin, note, created_by, placed_via, delivery_name, delivery_phone, delivery_address, due_date, discount_pct, delivery_method,
                          pay_term, credit_pct, pay_days)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10,$11,$12,$13,$14) returning id, org_number`,
      [orgId, grand.toString(), input.note, ctx.userId, ctx.zone === "internal" ? "PRINTORA" : "WORKSPACE",
        input.delivery?.name ?? null, input.delivery?.phone ?? null, input.delivery?.address ?? null, input.dueDate ?? null, disc, method, term, term ? markup : 0, term ? Number(site?.fast_pay_days ?? 7) : null],
    );
    const { id, org_number: orgNumber } = o.rows[0]; // D-66: assigned by the database (per organisation)
    const code = orderCode(org.rows[0].order_prefix, orgNumber);
    for (const l of lines) {
      await db.query(
        `insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin, paper_type_id, paper_name, paper_surcharge_tiyin, format_code, format_pct, cover_name, cover_tiyin, list_unit_tiyin, fast_unit_tiyin)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [id, orgId, l.bookId, l.title, l.unit.toString(), l.qty, l.total.toString(), l.paperId, l.paperName, l.surcharge.toString(), l.formatCode, l.formatPct, l.coverName, l.cover.toString(), l.list?.toString() ?? null, (l as { fast?: bigint }).fast?.toString() ?? null],
      );
    }
    await audit(db, {
      zone: ctx.zone, actorUserId: ctx.userId, orgId, action: "order.create", entity: "order", entityId: id,
      details: { code, total_tiyin: grand.toString(), pay_term: term, lines: lines.length, placed_via: ctx.zone === "internal" ? "PRINTORA" : "WORKSPACE" },
    });
    return { id, code, orgNumber, totalTiyin: Number(grand) };
  });
}

export interface OrderRow {
  /** D-66: displayed number, e.g. TMA-000001 (prefix + per-organisation sequence). */
  code: string; orgNumber: number;
  id: string; status: OrderStatus; totalTiyin: number; createdAt: Date;
  placedVia: "WORKSPACE" | "PRINTORA"; orgId: string; orgName: string; lines: number; copies: number;
  /** Step 4 (D-41): active payments and what is still owed (0 unless the order counts toward debt). */
  paidTiyin: number; remainingTiyin: number;
  orgPhone: string | null;
}

/** Payment state shown in lists: NONE (nothing to pay yet / cancelled), UNPAID, PARTIAL, PAID. */
export function paymentState(o: Pick<OrderRow, "status" | "paidTiyin" | "remainingTiyin">): "NONE" | "UNPAID" | "PARTIAL" | "PAID" {
  if (!(DEBT_STATUSES as readonly string[]).includes(o.status)) return "NONE";
  if (o.remainingTiyin <= 0) return "PAID";
  return o.paidTiyin > 0 ? "PARTIAL" : "UNPAID";
}

export interface OrderFilter {
  orgId?: string; status?: OrderStatus;
  /** review 27.11.2026: searched in the database (order number, customer name, phone digits), not only in the loaded rows */
  q?: string;
  /** only orders that still owe money */
  onlyOpen?: boolean;
  /** rows to return (pages: 200; Excel export: more) */ limit?: number; offset?: number;
}
const ORDER_WHERE = `where ($1::uuid is null or o.org_id = $1)
          and ($2::text is null or o.status = $2)
          and ($3::text is null or (g.order_prefix || '-' || lpad(o.org_number::text, 6, '0')) ilike '%' || $3 || '%' or g.name ilike '%' || $3 || '%'
               or (length($4::text) >= 3 and regexp_replace(coalesce(g.contact_phone, ''), '\\D', '', 'g') like '%' || $4 || '%'))
          and (not $5::boolean or (o.status = any($6::text[]) and o.total_tiyin > (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null)))`;
const orderArgs = (f: OrderFilter) => {
  const q = (f.q ?? "").trim().slice(0, 100);
  const like = q.replace(/[\\%_]/g, (c) => "\\" + c);
  return [f.orgId ?? null, f.status ?? null, q ? like : null, q.replace(/\D/g, ""), !!f.onlyOpen, [...DEBT_STATUSES]];
};

/** review 27.11.2026: one page of orders and how many there are in all (lists never stop at the newest 200) */
export const ORDERS_PER_PAGE = 50;
export async function pageOrders(ctx: Ctx, filter: Omit<OrderFilter, "limit" | "offset"> & { page?: number }, perPage = ORDERS_PER_PAGE): Promise<{ rows: OrderRow[]; total: number; page: number; pages: number }> {
  const total = await withContext(ctx, async (db) => Number((await db.query(
    `select count(*) as n from orders o join organizations g on g.id = o.org_id ${ORDER_WHERE}`, orderArgs(filter))).rows[0].n));
  const pages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(Math.floor(filter.page ?? 1), 1), pages);
  const rows = await listOrders(ctx, { ...filter, limit: perPage, offset: (page - 1) * perPage });
  return { rows, total, page, pages };
}

export async function listOrders(ctx: Ctx, filter: OrderFilter = {}): Promise<OrderRow[]> {
  return withContext(ctx, async (db) => {
    const r = await db.query(
      `select o.id, o.org_number, g.order_prefix, o.status, o.total_tiyin, o.created_at, o.placed_via, o.org_id, g.name as org_name, g.contact_phone,
              count(i.id)::int as lines, coalesce(sum(i.quantity), 0)::int as copies,
              (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null) as paid
         from orders o join organizations g on g.id = o.org_id
         left join order_items i on i.order_id = o.id
        ${ORDER_WHERE}
        group by o.id, g.name, g.order_prefix, g.contact_phone
        order by o.created_at desc, o.id
        limit $7 offset $8`,
      [...orderArgs(filter), Math.min(Math.max(filter.limit ?? 200, 1), 5000), Math.max(filter.offset ?? 0, 0)],
    );
    return r.rows.map((x) => ({
      id: x.id, code: orderCode(x.order_prefix, x.org_number), orgNumber: x.org_number, status: x.status, totalTiyin: Number(x.total_tiyin), createdAt: x.created_at,
      placedVia: x.placed_via, orgId: x.org_id, orgName: x.org_name, lines: x.lines, copies: x.copies,
      paidTiyin: Number(x.paid),
      remainingTiyin: (DEBT_STATUSES as readonly string[]).includes(x.status) ? Number(x.total_tiyin) - Number(x.paid) : 0,
      orgPhone: (x.contact_phone as string) ?? null,
    }));
  });
}

export async function getOrder(ctx: Ctx, id: string) {
  return withContext(ctx, async (db) => {
    const o = await db.query(
      `select o.*, to_char(o.due_date, 'YYYY-MM-DD') as due_ymd, to_char(o.eta_date, 'YYYY-MM-DD') as eta_ymd,
              to_char((o.received_at at time zone 'Asia/Tashkent')::date + o.pay_days, 'YYYY-MM-DD') as pay_due_ymd, g.name as org_name, g.order_prefix, g.contact_phone as org_phone, g.address as org_address, u.full_name as creator
         from orders o join organizations g on g.id = o.org_id
         left join users u on u.id = o.created_by
        where o.id = $1`,
      [id],
    );
    if (!o.rowCount) return null;
    const items = await db.query(
      "select book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin, paper_name, paper_surcharge_tiyin, format_code, format_pct, cover_name, cover_tiyin, list_unit_tiyin, fast_unit_tiyin from order_items where order_id = $1 order by title_snapshot",
      [id],
    );
    // Status history. Staff names are shown only inside PRINTORA (like `creator`, which RLS already hides from customers).
    const ev = await db.query(
      `select e.from_status, e.to_status, e.note, e.changed_at, ${ctx.zone === "internal" ? "u.full_name" : "null"} as changed_by_name
         from order_status_events e left join users u on u.id = e.changed_by
        where e.order_id = $1
        order by e.id`,
      [id],
    );
    // Delivery change history (011): internal only — RLS returns no rows to customers; not even queried for them.
    const dev = ctx.zone !== "internal" ? { rows: [] as Record<string, unknown>[] } : await db.query(
      `select e.old_name, e.old_phone, e.old_address, e.new_name, e.new_phone, e.new_address, e.reason, e.changed_at, u.full_name as changed_by_name
         from order_delivery_events e left join users u on u.id = e.changed_by
        where e.order_id = $1 order by e.id`,
      [id],
    );
    const x = o.rows[0];
    const dl = (n: unknown, p: unknown, a: unknown) => (n ? { name: n as string, phone: p as string, address: a as string } : null);
    // receipt confirmation (012). Staff names and the staff note ("how we know") are shown only inside PRINTORA.
    let receivedByName: string | null = null;
    if (ctx.zone === "internal" && x.received_by) {
      receivedByName = (await db.query("select full_name from users where id = $1", [x.received_by])).rows[0]?.full_name ?? null;
    }
    const receipt = x.received_via ? {
      via: x.received_via as "CUSTOMER" | "STAFF", name: (x.received_name as string) ?? null, at: x.received_at as Date,
      note: ctx.zone === "internal" || x.received_via === "CUSTOMER" ? ((x.received_note as string) ?? null) : null,
      by: receivedByName,
    } : null;
    return {
      receipt,
      dueDate: (x.due_ymd as string) ?? null, // 042
      etaDate: (x.eta_ymd as string) ?? null, // 060
      discountPct: Number(x.discount_pct ?? 0), // 044
      // 048: «Tez to‘lov» / «Nasiya»; payDue = received + days (null until received)
      payTerm: (x.pay_term as "FAST" | "CREDIT" | null) ?? null, creditPct: Number(x.credit_pct ?? 0), payDays: (x.pay_days as number) ?? null,
      payDue: (x.pay_due_ymd as string) ?? null, repricedAt: (x.repriced_at as Date) ?? null,
      fastTotalTiyin: items.rows.reduce((s, i) => s + Number(i.fast_unit_tiyin ?? i.unit_price_tiyin) * i.quantity, 0),
      // 045: how it reaches the customer
      deliveryMethod: (x.delivery_method as "PRINTORA" | "TAXI" | null) ?? null,
      dispatch: x.dispatched_at ? { at: x.dispatched_at as Date, courier: (x.courier_name as string) ?? null, taxiPhone: (x.taxi_phone as string) ?? null, taxiCar: (x.taxi_car as string) ?? null } : null,
      // review 30.11.2026: with the nasiya surcharge (048) the line is above the discounted price — the discount is list − fast price
      savedTiyin: items.rows.reduce((s, i) => s + (i.list_unit_tiyin != null ? (Number(i.list_unit_tiyin) - Number(i.fast_unit_tiyin ?? i.unit_price_tiyin)) * i.quantity : 0), 0),
      delivery: dl(x.delivery_name, x.delivery_phone, x.delivery_address),
      deliveryHistory: dev.rows.map((e) => ({
        before: dl(e.old_name, e.old_phone, e.old_address), after: dl(e.new_name, e.new_phone, e.new_address),
        reason: e.reason as string, at: e.changed_at as Date, by: (e.changed_by_name as string) ?? null,
      })),
      id: x.id as string, code: orderCode(x.order_prefix, x.org_number), orgNumber: x.org_number as number, status: x.status as OrderStatus, totalTiyin: Number(x.total_tiyin),
      note: (x.note as string) ?? null, createdAt: x.created_at as Date, updatedAt: x.updated_at as Date,
      placedVia: x.placed_via as "WORKSPACE" | "PRINTORA",
      orgId: x.org_id as string, orgName: x.org_name as string, creator: (x.creator as string) ?? null,
      orgPhone: (x.org_phone as string) ?? null, orgAddress: (x.org_address as string) ?? null,
      items: items.rows.map((i) => ({ bookId: i.book_id as string, title: i.title_snapshot as string, unitTiyin: Number(i.unit_price_tiyin), quantity: i.quantity as number, totalTiyin: Number(i.line_total_tiyin),
        paperName: (i.paper_name as string) ?? null, paperSurchargeTiyin: Number(i.paper_surcharge_tiyin ?? 0),
        formatCode: (i.format_code as string) ?? null, formatPct: i.format_pct != null ? Number(i.format_pct) : null,
        coverName: (i.cover_name as string) ?? null, coverTiyin: Number(i.cover_tiyin ?? 0) , listUnitTiyin: i.list_unit_tiyin != null ? Number(i.list_unit_tiyin) : null })),
      history: ev.rows.map((e) => ({
        from: e.from_status as OrderStatus, to: e.to_status as OrderStatus, note: (e.note as string) ?? null,
        at: e.changed_at as Date, by: (e.changed_by_name as string) ?? null,
      })),
    };
  });
}

/**
 * PO 13.11.2026 (option b): PRINTORA staff change the delivery details of an open order, with a reason.
 * The database checks the reason and the status again and writes the history row itself (011).
 */
export async function changeDelivery(ctx: Ctx, id: string, input: DeliveryChangeInput): Promise<void> {
  if (ctx.zone !== "internal") throw new OrderError("status_not_allowed", "Yetkazish ma’lumotlarini faqat PRINTORA xodimi o‘zgartiradi");
  return withContext(ctx, async (db) => {
    const cur = await db.query(
      `select o.status, o.org_id, o.org_number, g.order_prefix, o.delivery_name, o.delivery_phone, o.delivery_address
         from orders o join organizations g on g.id = o.org_id where o.id = $1 for update of o`, [id]);
    if (!cur.rowCount) throw new OrderError("not_found", "Buyurtma topilmadi");
    const c = cur.rows[0];
    if ((DELIVERY_FINAL as readonly string[]).includes(c.status)) {
      throw new OrderError("delivery_final", "Buyurtma yakunlangan — yetkazish ma’lumotlarini o‘zgartirib bo‘lmaydi", c.status);
    }
    if (c.delivery_name === input.name && c.delivery_phone === input.phone && c.delivery_address === input.address) {
      throw new OrderError("delivery_unchanged", "Hech narsa o‘zgarmadi");
    }
    await db.query("select set_config('app.delivery_reason', $1, true)", [input.reason]);
    await db.query(
      "update orders set delivery_name = $2, delivery_phone = $3, delivery_address = $4, updated_at = now() where id = $1",
      [id, input.name, input.phone, input.address],
    );
    await audit(db, {
      zone: ctx.zone, actorUserId: ctx.userId, orgId: c.org_id, action: "order.delivery", entity: "order", entityId: id,
      details: { code: orderCode(c.order_prefix, c.org_number), reason: input.reason },
    });
  });
}

/** PO 13.11.2026: the customer confirms in their cabinet that the books arrived. */
export const receiptInput = z.object({
  name: z.string().trim().min(2, "Kim qabul qilganini yozing").max(120),
  note: z.string().trim().max(500).optional().transform((s) => (s ? s : null)),
});
export type ReceiptInput = z.infer<typeof receiptInput>;

export async function confirmReceipt(ctx: Ctx, id: string, input: ReceiptInput): Promise<{ status: OrderStatus }> {
  if (ctx.zone !== "workspace") throw new OrderError("status_not_allowed", "Qabul qilishni mijoz o‘z kabinetida tasdiqlaydi");
  return withContext(ctx, async (db) => {
    const cur = await db.query(
      "select o.status, o.org_number, g.order_prefix from orders o join organizations g on g.id = o.org_id where o.id = $1", [id]);
    if (!cur.rowCount) throw new OrderError("not_found", "Buyurtma topilmadi"); // RLS: other organisations' orders are invisible
    if (cur.rows[0].status !== "READY") {
      throw new OrderError("status_conflict", "Buyurtma «Tayyor» holatida emas — tasdiqlab bo‘lmaydi. Sahifani yangilang.", cur.rows[0].status);
    }
    await db.query("select confirm_order_received($1, $2, $3)", [id, input.name, input.note]);
    await audit(db, {
      zone: ctx.zone, actorUserId: ctx.userId, orgId: ctx.orgId, action: "order.received", entity: "order", entityId: id,
      details: { code: orderCode(cur.rows[0].order_prefix, cur.rows[0].org_number), name: input.name },
    });
    return { status: "DELIVERED" as const };
  });
}

/** Active customers and active books for the PRINTORA "new order" form. */
export async function orderFormData(ctx: Ctx) {
  return withContext(ctx, async (db) => ({
    orgs: (await db.query("select id, name, allow_credit from organizations where status = 'ACTIVE' order by name")).rows
      .map((o) => ({ id: o.id as string, name: o.name as string, allowCredit: !!o.allow_credit })),
    books: (await db.query(`select b.id, b.title, b.subject, b.level, b.price_tiyin, b.org_id,
             case when b.org_id is null then null else array(select s.id from organizations s where s.id = b.org_id or (g.brand_id is not null and s.brand_id = g.brand_id)) end as org_ids
        from books b left join organizations g on g.id = b.org_id where b.is_active order by b.subject, b.title`)).rows
      .map((b) => ({ id: b.id as string, title: b.title as string, subject: b.subject as string, level: (b.level as string) ?? null, priceTiyin: Number(b.price_tiyin), orgId: (b.org_id as string) ?? null, orgIds: (b.org_ids as string[]) ?? null })),
  }));
}

/** 042 (PO 29.11.2026): PRINTORA changes or clears the due date of an open order (logged) */
export const dueChangeInput = z.object({ dueDate: z.union([z.literal(""), dueDateInput]).transform((x) => x || null) });
export async function setDueDate(ctx: Ctx, orderId: string, dueDate: string | null): Promise<void> {
  if (ctx.zone !== "internal") throw new OrderError("not_found", "Buyurtma topilmadi");
  await withContext(ctx, async (db) => {
    const o = await db.query("select status, due_date, org_id from orders where id = $1 for update", [orderId]);
    if (!o.rowCount) throw new OrderError("not_found", "Buyurtma topilmadi");
    if (["DELIVERED", "CANCELLED"].includes(o.rows[0].status)) throw new OrderError("delivery_final", "Yopilgan buyurtmaning muddatini o‘zgartirib bo‘lmaydi");
    await db.query("update orders set due_date = $2::date, updated_at = now() where id = $1", [orderId, dueDate]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId: o.rows[0].org_id, action: "order.due_date", entity: "order", entityId: orderId,
      details: { from: o.rows[0].due_date ?? null, to: dueDate } });
  });
}

/** 044 (PO 30.11.2026): a customer's own discount — read (both sides) and set (those who manage prices) */
export const discountInput = z.object({ discountPct: z.coerce.number().min(0, "0 dan 50 gacha").max(50, "0 dan 50 gacha").transform((n) => Math.round(n * 100) / 100) });
export async function getOrgDiscount(ctx: Ctx, orgId: string): Promise<number> {
  return withContext(ctx, async (db) => Number((await db.query("select discount_pct from organizations where id = $1", [orgId])).rows[0]?.discount_pct ?? 0));
}
export async function setOrgDiscount(ctx: Ctx, orgId: string, pct: number): Promise<void> {
  if (ctx.zone !== "internal") throw new OrderError("not_found", "Mijoz topilmadi");
  await withContext(ctx, async (db) => {
    const r = await db.query("update organizations set discount_pct = $2 where id = $1 returning (select discount_pct from organizations where id = $1) as old", [orgId, pct]);
    if (!r.rowCount) throw new OrderError("not_found", "Mijoz topilmadi");
    await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId, action: "customer.discount", entity: "organization", entityId: orgId, details: { discount_pct: pct } });
  });
}
