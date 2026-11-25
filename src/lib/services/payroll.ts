import { z } from "zod";
import type { PoolClient } from "pg";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { parseSomToTiyin } from "@/lib/money";
import { todayYmd } from "@/lib/services/finance";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";

/**
 * Pay for production work (PO 25.11.2026, migration 030). Four stages of a book line — printing the pages, printing the
 * cover, binding (termokley), cutting — each may be done by a different worker and is paid by its own rate (per page for
 * printing, per copy for the rest; A4 and A5 have their own rates). With printing, the production head and the typography
 * head earn their per-page shares. Amounts are fixed when a stage is marked; salary payments go to «Moliya».
 */
export type Stage = "PRINT" | "COVER" | "BIND" | "CUT";
export type Share = "HEAD" | "TYPO";
export const STAGES: Stage[] = ["PRINT", "COVER", "BIND", "CUT"];
export const ALL_RATES: (Stage | Share)[] = ["PRINT", "COVER", "BIND", "CUT", "HEAD", "TYPO"];
export type Fmt = "A4" | "A5";

export interface Rate { stage: Stage | Share; format: Fmt; rateTiyin: number; recipientId: string | null }
export interface StaffMember { id: string; name: string; position: string | null }
export interface LineWork {
  orderItemId: string; orderId: string; orderCode: string; title: string; copies: number; pages: number | null; format: Fmt;
  done: Partial<Record<Stage, { id: string; worker: string; amountTiyin: number; date: string }>>;
}
export interface PersonPay { userId: string; name: string; position: string | null; earnedTiyin: number; byStage: Partial<Record<Stage | Share, number>>; owedTiyin: number; paidTiyin: number }
export interface WorkRow { id: string; date: string; workerId: string; worker: string; stage: Stage | Share; orderCode: string; title: string; copies: number; pages: number; amountTiyin: number; voided: boolean; voidReason: string | null }
export interface SalaryPayment { id: string; date: string; person: string; amountTiyin: number; note: string | null; by: string | null; voided: boolean; voidReason: string | null }

export class PayrollError extends Error {
  constructor(public code: "forbidden" | "not_found" | "invalid" | "exists" | "too_much", message: string) { super(message); }
}
const staffOnly = (ctx: Ctx) => { if (ctx.zone !== "internal" || !ctx.userId) throw new PayrollError("forbidden", "Faqat PRINTORA xodimi"); };
const n = (v: unknown) => Number(v ?? 0);
const clean = (s: string) => s.replace(/\s*\(TEST\)$/, "");

export async function loadStaff(db: PoolClient): Promise<StaffMember[]> {
  return (await db.query(
    `select u.id, u.full_name, p.name as position from internal_roles r join users u on u.id = r.user_id left join staff_positions p on p.id = r.position_id
      where u.status = 'ACTIVE' order by u.full_name`)).rows.map((r) => ({ id: r.id, name: r.full_name, position: r.position ?? null }));
}
async function loadRates(db: PoolClient): Promise<Rate[]> {
  return (await db.query("select stage, format_code, rate_tiyin, recipient_user_id from pay_rates order by format_code, array_position(array['PRINT','COVER','BIND','CUT','HEAD','TYPO'], stage)"))
    .rows.map((r) => ({ stage: r.stage, format: r.format_code, rateTiyin: n(r.rate_tiyin), recipientId: r.recipient_user_id ?? null }));
}

/** for the production queue: which stages of each book line are done, by whom */
export async function getLineWork(ctx: Ctx, orderIds: string[]): Promise<{ lines: LineWork[]; staff: StaffMember[] }> {
  staffOnly(ctx);
  if (!orderIds.length) return { lines: [], staff: [] };
  return withContext(ctx, async (db) => {
    const items = (await db.query(
      `select i.id, i.order_id, g.order_prefix, o.org_number, i.title_snapshot, i.quantity, b.pages, coalesce(i.format_code, 'A4') as fmt
         from order_items i join orders o on o.id = i.order_id join organizations g on g.id = o.org_id left join books b on b.id = i.book_id
        where i.order_id = any($1::uuid[]) order by i.title_snapshot`, [orderIds])).rows;
    const work = (await db.query(
      `select w.id, w.order_item_id, w.stage, u.full_name, w.amount_tiyin, to_char(w.work_date, 'YYYY-MM-DD') as d
         from production_work w join users u on u.id = w.worker_id
        where w.order_id = any($1::uuid[]) and w.voided_at is null and w.stage in ('PRINT', 'COVER', 'BIND', 'CUT')`, [orderIds])).rows;
    return {
      staff: await loadStaff(db),
      lines: items.map((i) => ({
        orderItemId: i.id, orderId: i.order_id, orderCode: orderCode(i.order_prefix, i.org_number), title: clean(i.title_snapshot), copies: i.quantity,
        pages: i.pages ?? null, format: i.fmt,
        done: Object.fromEntries(work.filter((w) => w.order_item_id === i.id).map((w) => [w.stage, { id: String(w.id), worker: w.full_name, amountTiyin: n(w.amount_tiyin), date: w.d }])),
      })),
    };
  });
}

/** «Ish haqi» page: rates, people with earned / paid / owed, work and payments in the period */
export async function getPayroll(ctx: Ctx, range: { from: string; to: string }) {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const staff = await loadStaff(db);
    const rates = await loadRates(db);
    const work = (await db.query(
      `select w.id, to_char(w.work_date, 'YYYY-MM-DD') as d, w.worker_id, u.full_name, w.stage, g.order_prefix, o.org_number, i.title_snapshot,
              w.copies, w.pages, w.amount_tiyin, w.voided_at, w.void_reason
         from production_work w join users u on u.id = w.worker_id join orders o on o.id = w.order_id join organizations g on g.id = o.org_id
         join order_items i on i.id = w.order_item_id
        where w.is_test = $1 and w.work_date between $2::date and $3::date order by w.work_date desc, w.id desc limit 1000`, [isTest, range.from, range.to])).rows;
    const pays = (await db.query(
      `select p.id, to_char(p.pay_date, 'YYYY-MM-DD') as d, p.user_id, u.full_name, p.amount_tiyin, p.note, c.full_name as by, p.voided_at, p.void_reason
         from salary_payments p join users u on u.id = p.user_id left join users c on c.id = p.created_by
        where p.is_test = $1 and p.pay_date between $2::date and $3::date order by p.pay_date desc, p.id desc`, [isTest, range.from, range.to])).rows;
    const totals = (await db.query(
      `select u.id, u.full_name, sp.name as position,
              coalesce((select sum(amount_tiyin) from salary_payments s where s.user_id = u.id and s.is_test = $1 and s.voided_at is null), 0) as paid,
              salary_owed(u.id, $1) as owed
         from users u left join internal_roles r on r.user_id = u.id left join staff_positions sp on sp.id = r.position_id
        where u.id in (select worker_id from production_work where is_test = $1 union select user_id from salary_payments where is_test = $1)`, [isTest])).rows;
    const people: PersonPay[] = totals.map((t) => {
      const mine = work.filter((w) => w.worker_id === t.id && !w.voided_at);
      const byStage: Partial<Record<Stage | Share, number>> = {};
      for (const w of mine) byStage[w.stage as Stage | Share] = (byStage[w.stage as Stage | Share] ?? 0) + n(w.amount_tiyin);
      return { userId: t.id, name: t.full_name, position: t.position ?? null, earnedTiyin: mine.reduce((s, w) => s + n(w.amount_tiyin), 0), byStage, owedTiyin: n(t.owed), paidTiyin: n(t.paid) };
    }).sort((a, b) => b.owedTiyin - a.owedTiyin || a.name.localeCompare(b.name));
    return {
      range, staff, rates, people,
      work: work.map((w): WorkRow => ({ id: String(w.id), date: w.d, workerId: w.worker_id, worker: w.full_name, stage: w.stage, orderCode: orderCode(w.order_prefix, w.org_number), title: clean(w.title_snapshot),
        copies: w.copies, pages: w.pages, amountTiyin: n(w.amount_tiyin), voided: !!w.voided_at, voidReason: w.void_reason ?? null })),
      payments: pays.map((p): SalaryPayment => ({ id: String(p.id), date: p.d, person: p.full_name, amountTiyin: n(p.amount_tiyin), note: p.note ?? null, by: p.by ?? null, voided: !!p.voided_at, voidReason: p.void_reason ?? null })),
    };
  });
}

// ---- actions ----
const som = z.union([z.string(), z.number()]).transform((v, c) => {
  if (String(v).trim() === "") return 0;
  const t = parseSomToTiyin(String(v));
  if (t == null || t > 100_000_000) { c.addIssue({ code: z.ZodIssueCode.custom, message: "Summani to‘g‘ri kiriting" }); return z.NEVER; }
  return t;
});
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sana noto‘g‘ri").refine((s) => s <= todayYmd(), "Kelajakdagi sana bo‘lmaydi");
export const payrollAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("markStage"), orderItemId: z.string().uuid(), stage: z.enum(["PRINT", "COVER", "BIND", "CUT"]), workerId: z.string().uuid("Ishchini tanlang"), date: date.optional() }),
  z.object({ action: z.literal("unmarkStage"), workId: z.string().regex(/^\d{1,18}$/), reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
  z.object({ action: z.literal("setRates"), rates: z.array(z.object({ stage: z.enum(["PRINT", "COVER", "BIND", "CUT", "HEAD", "TYPO"]), format: z.enum(["A4", "A5"]), rate: som,
    recipientId: z.union([z.literal(""), z.string().uuid()]).optional().transform((v) => (v ? v : null)) })).min(1).max(12) }),
  z.object({ action: z.literal("pay"), userId: z.string().uuid(), amount: som, date, account: z.enum(["CASH", "BANK", "CARD"]), note: z.string().trim().max(500).optional().transform((s) => s || null) }),
  z.object({ action: z.literal("voidPayment"), id: z.string().regex(/^\d{1,18}$/), reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
]);
export type PayrollAction = z.infer<typeof payrollAction>;

const PG: Record<string, [PayrollError["code"], string]> = {
  production_work_staff_only: ["invalid", "Bu odam PRINTORA xodimi emas"],
  salary_payments_not_above_owed: ["too_much", "To‘lov hisoblangan ish haqidan ko‘p bo‘lmasin"],
  production_work_void_paid: ["invalid", "Bekor qilib bo‘lmaydi: bu ish haqi allaqachon to‘langan. Avval to‘lovni bekor qiling."],
};

/** who may do what: marking stages — production.manage; rates and salary — payroll.manage (+ finance.manage for paying) */
export async function applyPayrollAction(ctx: Ctx, a: PayrollAction, can: { production: boolean; payroll: boolean; finance: boolean }): Promise<void> {
  staffOnly(ctx);
  if ((a.action === "markStage" || a.action === "unmarkStage") && !can.production && !can.payroll) throw new PayrollError("forbidden", "Ruxsat yo‘q");
  if (a.action === "setRates" && !can.payroll) throw new PayrollError("forbidden", "Tariflarni faqat ish haqi huquqi bor xodim o‘zgartiradi");
  if ((a.action === "pay" || a.action === "voidPayment") && !(can.payroll && can.finance)) throw new PayrollError("forbidden", "Ish haqini to‘lash Moliyaga yoziladi — ish haqi va Moliya huquqlari kerak");
  const isTest = localTestMode();
  // PO 25.11.2026: the worker hears in Telegram when work is written to them or they are paid (sent after saving)
  const notes: { userId: string; text: string }[] = [];
  const say = (userId: string, key: string, p: Record<string, string>) => notes.push({ userId, text: t(`myPay.tg.${key}`, p) });
  try {
    await withContext(ctx, async (db) => {
      const log = (action: string, entity: string, id: string, details: Record<string, unknown>) =>
        audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: `payroll.${action}`, entity, entityId: id, details });
      switch (a.action) {
        case "markStage": {
          const it = (await db.query(
            `select i.id, i.order_id, i.quantity, b.pages, coalesce(i.format_code, 'A4') as fmt, o.status, g.is_test, g.order_prefix, o.org_number, i.title_snapshot
               from order_items i join orders o on o.id = i.order_id join organizations g on g.id = o.org_id left join books b on b.id = i.book_id
              where i.id = $1`, [a.orderItemId])).rows[0];
          if (!it || it.is_test !== isTest) throw new PayrollError("not_found", "Buyurtma qatori topilmadi");
          if (!["PRINTING", "READY", "DELIVERED"].includes(it.status)) throw new PayrollError("invalid", "Jarayonni faqat bosmaga berilgan buyurtmada belgilash mumkin");
          if (a.stage === "PRINT" && !it.pages) throw new PayrollError("invalid", "Kitobning bet soni yo‘q — avval «Kitoblar»da bet sonini kiriting");
          const pages = it.pages ?? 0;
          const rates = new Map((await db.query("select stage, rate_tiyin, recipient_user_id from pay_rates where format_code = $1", [it.fmt])).rows.map((r) => [r.stage as string, r]));
          const day = a.date ?? todayYmd();
          const add = async (stage: string, worker: string, rate: number, perPage: boolean) => {
            const amount = perPage ? rate * pages * it.quantity : rate * it.quantity;
            const id = (await db.query(
              `insert into production_work(order_item_id, order_id, stage, worker_id, format_code, pages, copies, rate_tiyin, amount_tiyin, work_date, is_test, created_by)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11,$12) returning id`,
              [it.id, it.order_id, stage, worker, it.fmt, pages, it.quantity, rate, amount, day, isTest, ctx.userId])).rows[0].id;
            await log("work", "production_work", String(id), { stage, worker, amount_tiyin: amount });
            if (amount > 0) say(worker, "work", { stage: t(`pay.stage.${stage}`), order: `${orderCode(it.order_prefix, it.org_number)} · ${clean(it.title_snapshot)}`, amount: formatUZS(amount) });
          };
          await add(a.stage, a.workerId, n(rates.get(a.stage)?.rate_tiyin), a.stage === "PRINT");
          // with printing, the production head and the typography head earn their per-page shares
          if (a.stage === "PRINT") for (const s of ["HEAD", "TYPO"]) {
            const r = rates.get(s);
            if (r?.recipient_user_id && n(r.rate_tiyin) > 0) await add(s, r.recipient_user_id, n(r.rate_tiyin), true);
          }
          break;
        }
        case "unmarkStage": {
          const w = (await db.query("select order_item_id, stage from production_work where id = $1 and voided_at is null and is_test = $2", [a.workId, isTest])).rows[0];
          if (!w) throw new PayrollError("not_found", "Yozuv topilmadi yoki allaqachon bekor qilingan");
          const stages = w.stage === "PRINT" ? ["PRINT", "HEAD", "TYPO"] : [w.stage];
          const r = await db.query(
            "update production_work set voided_at = now(), voided_by = $3, void_reason = $4 where order_item_id = $1 and stage = any($2::text[]) and voided_at is null returning id, worker_id, stage, amount_tiyin",
            [w.order_item_id, stages, ctx.userId, a.reason]);
          await log("unmark", "production_work", a.workId, { stages, voided: r.rowCount, reason: a.reason });
          for (const x of r.rows) if (n(x.amount_tiyin) > 0) say(x.worker_id, "unwork", { stage: t(`pay.stage.${x.stage}`), amount: formatUZS(n(x.amount_tiyin)), reason: a.reason });
          break;
        }
        case "setRates": {
          for (const r of a.rates) {
            if (r.recipientId && !(await db.query("select 1 from internal_roles where user_id = $1", [r.recipientId])).rowCount) throw new PayrollError("invalid", "Tanlangan odam PRINTORA xodimi emas");
            await db.query("update pay_rates set rate_tiyin = $3, recipient_user_id = case when stage in ('HEAD', 'TYPO') then $4::uuid else null end, updated_by = $5, updated_at = now() where stage = $1 and format_code = $2",
              [r.stage, r.format, r.rate, r.recipientId, ctx.userId]);
          }
          await log("rates", "pay_rates", "all", { rates: a.rates.map((r) => `${r.stage}/${r.format}=${r.rate}`) });
          break;
        }
        case "pay": {
          if (a.amount <= 0) throw new PayrollError("invalid", "Summani kiriting");
          const u = await db.query("select full_name from users where id = $1", [a.userId]);
          if (!u.rowCount) throw new PayrollError("not_found", "Xodim topilmadi");
          const cat = (await db.query("select id from finance_categories where kind = 'EXPENSE' and name = 'Ish haqi' limit 1")).rows[0]?.id
            ?? (await db.query("insert into finance_categories(kind, name) values ('EXPENSE', 'Ish haqi') returning id")).rows[0].id;
          const fin = (await db.query(
            `insert into finance_entries(kind, account, category_id, amount_tiyin, entry_date, note, is_test, created_by)
             values ('EXPENSE', $1, $2, $3, $4::date, $5, $6, $7) returning id`,
            [a.account, cat, a.amount, a.date, `Ish haqi · ${u.rows[0].full_name}${a.note ? ` · ${a.note}` : ""}`.slice(0, 500), isTest, ctx.userId])).rows[0].id;
          const id = (await db.query(
            "insert into salary_payments(user_id, amount_tiyin, pay_date, finance_entry_id, note, is_test, created_by) values ($1, $2, $3::date, $4, $5, $6, $7) returning id",
            [a.userId, a.amount, a.date, fin, a.note, isTest, ctx.userId])).rows[0].id;
          await log("pay", "salary_payments", String(id), { user_id: a.userId, amount_tiyin: a.amount, finance_entry_id: String(fin) });
          say(a.userId, "paid", { amount: formatUZS(a.amount), date: formatDate(a.date) });
          break;
        }
        case "voidPayment": {
          const r = await db.query("update salary_payments set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null and is_test = $4 returning finance_entry_id, user_id, amount_tiyin",
            [a.id, ctx.userId, a.reason, isTest]);
          if (!r.rowCount) throw new PayrollError("not_found", "To‘lov topilmadi yoki allaqachon bekor qilingan");
          await db.query("update finance_entries set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null",
            [r.rows[0].finance_entry_id, ctx.userId, `Ish haqi to‘lovi bekor qilindi: ${a.reason}`.slice(0, 500)]);
          await log("pay_void", "salary_payments", a.id, { reason: a.reason });
          say(r.rows[0].user_id, "unpaid", { amount: formatUZS(n(r.rows[0].amount_tiyin)), reason: a.reason });
          break;
        }
      }
      // what each person is owed after this change, for the end of their message
      for (const u of new Set(notes.map((x) => x.userId))) {
        const owed = formatUZS(n((await db.query("select salary_owed($1, $2) as o", [u, isTest])).rows[0].o));
        for (const x of notes) if (x.userId === u) x.text += t("myPay.tg.owed", { owed });
      }
    });
  } catch (e) {
    const err = e as { code?: string; constraint?: string };
    if (err.code === "23505") throw new PayrollError("exists", "Bu jarayon allaqachon belgilangan");
    const m = err.constraint ? PG[err.constraint] : undefined;
    if (m) throw new PayrollError(m[0], m[1]);
    throw e;
  }
  await notifyStaff(ctx, notes);
}

/** best effort: to each person's own linked Telegram (staff link); a problem here never undoes the saved change */
async function notifyStaff(ctx: Ctx, notes: { userId: string; text: string }[]): Promise<void> {
  if (!notes.length || !telegramConfigured()) return;
  try {
    const chats = await withContext(ctx, async (db) => (await db.query(
      "select user_id, chat_id from telegram_links where org_id is null and user_id = any($1::uuid[])", [[...new Set(notes.map((x) => x.userId))]])).rows);
    const url = `${(process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "")}/internal/my-pay`;
    await Promise.all(notes.flatMap((x) => chats.filter((c) => c.user_id === x.userId).map((c) => sendMessage(String(c.chat_id), `${x.text}\n${url}`))));
  } catch (e) {
    console.warn("payroll telegram notify failed:", (e as Error).message);
  }
}

/**
 * PO 25.11.2026: «Mening ish haqim» — every staff member sees only their own work, payments and what is owed to them.
 * No permission needed (it is the person's own data); the rows are always filtered by the signed-in user.
 */
export interface MyPay {
  range: { from: string; to: string }; earnedTiyin: number; paidTiyin: number; owedTiyin: number;
  byStage: Partial<Record<Stage | Share, number>>; work: WorkRow[]; payments: SalaryPayment[];
}
export async function getMyPay(ctx: Ctx, range: { from: string; to: string }): Promise<MyPay> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const me = ctx.userId!;
    const work = (await db.query(
      `select w.id, to_char(w.work_date, 'YYYY-MM-DD') as d, w.worker_id, u.full_name, w.stage, g.order_prefix, o.org_number, i.title_snapshot,
              w.copies, w.pages, w.amount_tiyin, w.voided_at, w.void_reason
         from production_work w join users u on u.id = w.worker_id join orders o on o.id = w.order_id join organizations g on g.id = o.org_id
         join order_items i on i.id = w.order_item_id
        where w.worker_id = $4 and w.is_test = $1 and w.work_date between $2::date and $3::date order by w.work_date desc, w.id desc limit 1000`,
      [isTest, range.from, range.to, me])).rows;
    const pays = (await db.query(
      `select p.id, to_char(p.pay_date, 'YYYY-MM-DD') as d, u.full_name, p.amount_tiyin, p.note, c.full_name as by, p.voided_at, p.void_reason
         from salary_payments p join users u on u.id = p.user_id left join users c on c.id = p.created_by
        where p.user_id = $4 and p.is_test = $1 and p.pay_date between $2::date and $3::date order by p.pay_date desc, p.id desc`,
      [isTest, range.from, range.to, me])).rows;
    const owed = n((await db.query("select salary_owed($1, $2) as o", [me, isTest])).rows[0].o);
    const active = work.filter((w) => !w.voided_at);
    const byStage: Partial<Record<Stage | Share, number>> = {};
    for (const w of active) byStage[w.stage as Stage | Share] = (byStage[w.stage as Stage | Share] ?? 0) + n(w.amount_tiyin);
    return {
      range, owedTiyin: owed, byStage,
      earnedTiyin: active.reduce((s, w) => s + n(w.amount_tiyin), 0),
      paidTiyin: pays.filter((p) => !p.voided_at).reduce((s, p) => s + n(p.amount_tiyin), 0),
      work: work.map((w): WorkRow => ({ id: String(w.id), date: w.d, workerId: w.worker_id, worker: w.full_name, stage: w.stage, orderCode: orderCode(w.order_prefix, w.org_number), title: clean(w.title_snapshot),
        copies: w.copies, pages: w.pages, amountTiyin: n(w.amount_tiyin), voided: !!w.voided_at, voidReason: w.void_reason ?? null })),
      payments: pays.map((p): SalaryPayment => ({ id: String(p.id), date: p.d, person: p.full_name, amountTiyin: n(p.amount_tiyin), note: p.note ?? null, by: p.by ?? null, voided: !!p.voided_at, voidReason: p.void_reason ?? null })),
    };
  });
}
