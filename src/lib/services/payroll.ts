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
/** 035 (PO 27.11.2026): a line of pay — a production stage, a head's share, or the fixed monthly salary */
export type PayKind = Stage | Share | "MONTHLY";
export const PAY_KINDS: PayKind[] = ["PRINT", "COVER", "BIND", "CUT", "HEAD", "TYPO", "MONTHLY"];

export interface Rate { stage: Stage | Share; format: Fmt; rateTiyin: number; recipientId: string | null }
export interface StaffMember { id: string; name: string; position: string | null }
export interface LineWork {
  orderItemId: string; orderId: string; orderCode: string; title: string; copies: number; pages: number | null; format: Fmt;
  done: Partial<Record<Stage, { id: string; worker: string; amountTiyin: number; date: string }>>;
  /** 031: work given out and not approved yet (ASSIGNED / DONE = the worker said «Bajardim») */
  tasks: Partial<Record<Stage, { id: string; workerId: string; worker: string; status: "ASSIGNED" | "DONE" }>>;
  status: string;
}
export interface PersonPay { userId: string; name: string; position: string | null; earnedTiyin: number; byStage: Partial<Record<PayKind, number>>; owedTiyin: number; paidTiyin: number }
export interface WorkRow { id: string; date: string; workerId: string; worker: string; stage: PayKind; orderCode: string; title: string; copies: number; pages: number; amountTiyin: number; voided: boolean; voidReason: string | null }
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
      `select i.id, i.order_id, g.order_prefix, o.org_number, i.title_snapshot, i.quantity, b.pages, coalesce(i.format_code, 'A4') as fmt, o.status
         from order_items i join orders o on o.id = i.order_id join organizations g on g.id = o.org_id left join books b on b.id = i.book_id
        where i.order_id = any($1::uuid[]) order by i.title_snapshot`, [orderIds])).rows;
    const work = (await db.query(
      `select w.id, w.order_item_id, w.stage, u.full_name, w.amount_tiyin, to_char(w.work_date, 'YYYY-MM-DD') as d
         from production_work w join users u on u.id = w.worker_id
        where w.order_id = any($1::uuid[]) and w.voided_at is null and w.stage in ('PRINT', 'COVER', 'BIND', 'CUT')`, [orderIds])).rows;
    const tasks = (await db.query(
      `select k.id, k.order_item_id, k.stage, k.worker_id, u.full_name, k.status from production_tasks k join users u on u.id = k.worker_id
        where k.order_id = any($1::uuid[]) and k.status in ('ASSIGNED', 'DONE')`, [orderIds])).rows;
    return {
      staff: await loadStaff(db),
      lines: items.map((i) => ({
        orderItemId: i.id, orderId: i.order_id, orderCode: orderCode(i.order_prefix, i.org_number), title: clean(i.title_snapshot), copies: i.quantity,
        pages: i.pages ?? null, format: i.fmt, status: i.status,
        tasks: Object.fromEntries(tasks.filter((k) => k.order_item_id === i.id).map((k) => [k.stage, { id: String(k.id), workerId: k.worker_id, worker: k.full_name, status: k.status }])),
        done: Object.fromEntries(work.filter((w) => w.order_item_id === i.id).map((w) => [w.stage, { id: String(w.id), worker: w.full_name, amountTiyin: n(w.amount_tiyin), date: w.d }])),
      })),
    };
  });
}

/** 035: piece work and monthly salary lines in one list (a salary line counts in the month it is for) */
const WORK_LINES = (oneWorker: boolean) => `
  select w.id::text as id, to_char(w.work_date, 'YYYY-MM-DD') as d, w.worker_id, u.full_name, w.stage, g.order_prefix, o.org_number, i.title_snapshot,
         w.copies, w.pages, w.amount_tiyin, w.voided_at, w.void_reason, w.work_date as sort_date, w.id as sort_id
    from production_work w join users u on u.id = w.worker_id join orders o on o.id = w.order_id join organizations g on g.id = o.org_id
    join order_items i on i.id = w.order_item_id
   where w.is_test = $1 and w.work_date between $2::date and $3::date${oneWorker ? " and w.worker_id = $4" : ""}
  union all
  select 'm' || a.id, to_char(a.month, 'YYYY-MM-DD'), a.user_id, u.full_name, 'MONTHLY', null, null, a.note, 0, 0, a.amount_tiyin, a.voided_at, a.void_reason, a.month, a.id
    from salary_accruals a join users u on u.id = a.user_id
   where a.is_test = $1 and a.month between $2::date and $3::date${oneWorker ? " and a.user_id = $4" : ""}
  order by sort_date desc, sort_id desc limit 1000`;
const MONTHS = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
export const monthLabel = (ymd: string) => `${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`;
type WorkDbRow = { id: string; d: string; worker_id: string; full_name: string; stage: PayKind; order_prefix: string | null; org_number: number | null; title_snapshot: string | null; copies: number; pages: number; amount_tiyin: string; voided_at: Date | null; void_reason: string | null };
const toWorkRow = (w: WorkDbRow): WorkRow => ({
  id: w.id, date: w.d, workerId: w.worker_id, worker: w.full_name, stage: w.stage,
  orderCode: w.order_prefix ? orderCode(w.order_prefix, w.org_number!) : "",
  title: w.stage === "MONTHLY" ? `${t("pay.stage.MONTHLY")} — ${monthLabel(w.d)}${w.title_snapshot ? ` (${w.title_snapshot})` : ""}` : clean(w.title_snapshot ?? ""),
  copies: w.copies, pages: w.pages, amountTiyin: n(w.amount_tiyin), voided: !!w.voided_at, voidReason: w.void_reason ?? null });

/** «Ish haqi» page: rates, people with earned / paid / owed, work and payments in the period */
export async function getPayroll(ctx: Ctx, range: { from: string; to: string }) {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const staff = await loadStaff(db);
    const rates = await loadRates(db);
    const work = (await db.query(WORK_LINES(false), [isTest, range.from, range.to])).rows as WorkDbRow[];
    const salaries = (await db.query("select user_id, amount_tiyin from monthly_salaries where is_test = $1", [isTest])).rows
      .map((r) => ({ userId: r.user_id as string, amountTiyin: n(r.amount_tiyin) }));
    const pays = (await db.query(
      `select p.id, to_char(p.pay_date, 'YYYY-MM-DD') as d, p.user_id, u.full_name, p.amount_tiyin, p.note, c.full_name as by, p.voided_at, p.void_reason
         from salary_payments p join users u on u.id = p.user_id left join users c on c.id = p.created_by
        where p.is_test = $1 and p.pay_date between $2::date and $3::date order by p.pay_date desc, p.id desc`, [isTest, range.from, range.to])).rows;
    const totals = (await db.query(
      `select u.id, u.full_name, sp.name as position,
              coalesce((select sum(amount_tiyin) from salary_payments s where s.user_id = u.id and s.is_test = $1 and s.voided_at is null), 0) as paid,
              salary_owed(u.id, $1) as owed
         from users u left join internal_roles r on r.user_id = u.id left join staff_positions sp on sp.id = r.position_id
        where u.id in (select worker_id from production_work where is_test = $1 union select user_id from salary_payments where is_test = $1
                       union select user_id from salary_accruals where is_test = $1)`, [isTest])).rows;
    const people: PersonPay[] = totals.map((t) => {
      const mine = work.filter((w) => w.worker_id === t.id && !w.voided_at);
      const byStage: Partial<Record<PayKind, number>> = {};
      for (const w of mine) byStage[w.stage as PayKind] = (byStage[w.stage as PayKind] ?? 0) + n(w.amount_tiyin);
      return { userId: t.id, name: t.full_name, position: t.position ?? null, earnedTiyin: mine.reduce((s, w) => s + n(w.amount_tiyin), 0), byStage, owedTiyin: n(t.owed), paidTiyin: n(t.paid) };
    }).sort((a, b) => b.owedTiyin - a.owedTiyin || a.name.localeCompare(b.name));
    return {
      range, staff, rates, people, salaries,
      work: work.map(toWorkRow),
      payments: pays.map((p): SalaryPayment => ({ id: String(p.id), date: p.d, person: p.full_name, amountTiyin: n(p.amount_tiyin), note: p.note ?? null, by: p.by ?? null, voided: !!p.voided_at, voidReason: p.void_reason ?? null })),
    };
  });
}

// ---- actions ----
const som = z.union([z.string(), z.number()]).transform((v, c) => {
  if (String(v).trim() === "") return 0;
  const t = parseSomToTiyin(String(v));
  // up to 100 000 000 so‘m (was 1 000 000 — too low for a salary; review 27.11.2026)
  if (t == null || t > 10_000_000_000) { c.addIssue({ code: z.ZodIssueCode.custom, message: "Summani to‘g‘ri kiriting" }); return z.NEVER; }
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
  // 031 (PO 25.11.2026): the head hands out the work; the worker says «Bajardim»; the head approves → the pay is written
  z.object({ action: z.literal("assignTask"), orderItemId: z.string().uuid(), stage: z.enum(["PRINT", "COVER", "BIND", "CUT"]), workerId: z.string().uuid("Xodimni tanlang") }),
  z.object({ action: z.literal("cancelTask"), taskId: z.string().regex(/^\d{1,18}$/) }),
  z.object({ action: z.literal("returnTask"), taskId: z.string().regex(/^\d{1,18}$/) }),
  z.object({ action: z.literal("approveTask"), taskId: z.string().regex(/^\d{1,18}$/) }),
  z.object({ action: z.literal("taskDone"), taskId: z.string().regex(/^\d{1,18}$/) }),
  z.object({ action: z.literal("taskUndo"), taskId: z.string().regex(/^\d{1,18}$/) }),
  // 035 (PO 27.11.2026): fixed monthly salaries — the amounts, a wrong month voided, a month written by hand
  z.object({ action: z.literal("setSalaries"), salaries: z.array(z.object({ userId: z.string().uuid(), amount: som })).min(1).max(200) }),
  z.object({ action: z.literal("voidAccrual"), id: z.string().regex(/^m?\d{1,18}$/).transform((x) => x.replace(/^m/, "")), reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
  z.object({ action: z.literal("addAccrual"), userId: z.string().uuid("Xodimni tanlang"), month: z.string().regex(/^\d{4}-\d{2}$/, "Oyni tanlang"), amount: som,
    note: z.string().trim().max(500).optional().transform((x) => x || null) }),
]);
export type PayrollAction = z.infer<typeof payrollAction>;

const PG: Record<string, [PayrollError["code"], string]> = {
  production_work_staff_only: ["invalid", "Bu odam PRINTORA xodimi emas"],
  salary_payments_not_above_owed: ["too_much", "To‘lov hisoblangan ish haqidan ko‘p bo‘lmasin"],
  production_work_void_paid: ["invalid", "Bekor qilib bo‘lmaydi: bu ish haqi allaqachon to‘langan. Avval to‘lovni bekor qiling."],
  production_tasks_staff_only: ["invalid", "Bu odam PRINTORA xodimi emas"],
  salary_accruals_staff_only: ["invalid", "Bu odam PRINTORA xodimi emas"],
  salary_accruals_void_paid: ["invalid", "Bekor qilib bo‘lmaydi: bu maosh allaqachon to‘langan. Avval to‘lovni bekor qiling."],
  production_tasks_closed: ["invalid", "Bu ish allaqachon tasdiqlangan yoki olib tashlangan"],
  production_tasks_own_only: ["forbidden", "Faqat shu ish berilgan xodim «Bajardim» deya oladi"],
};
const TASK_MANAGE: string[] = ["assignTask", "returnTask", "approveTask"];

/** who may do what (can.production = «Ish taqsimlash», production.assign, 032): giving, marking and approving work; rates and salary — payroll.manage (+ finance.manage for paying) */
export async function applyPayrollAction(ctx: Ctx, a: PayrollAction, can: { production: boolean; payroll: boolean; finance: boolean; unassign?: boolean; payrollDelete?: boolean }): Promise<void> {
  staffOnly(ctx);
  // 036 (PO 27.11.2026): undoing is its own right — taking work back / undoing a stage, voiding salary records
  const undoWork = can.unassign ?? can.production, undoPay = can.payrollDelete ?? can.payroll;
  if ((a.action === "unmarkStage" || a.action === "cancelTask") && !undoWork) throw new PayrollError("forbidden", "Ishni bekor qilishga ruxsat yo‘q");
  if ((a.action === "voidPayment" || a.action === "voidAccrual") && !(undoPay && (a.action === "voidAccrual" || can.finance))) throw new PayrollError("forbidden", "Bekor qilishga ruxsat yo‘q");
  if (a.action === "markStage" && !can.production && !can.payroll) throw new PayrollError("forbidden", "Ruxsat yo‘q");
  if (["setSalaries", "addAccrual"].includes(a.action) && !can.payroll) throw new PayrollError("forbidden", "Oylik maoshni faqat ish haqi huquqi bor xodim belgilaydi");
  if (TASK_MANAGE.includes(a.action) && !can.production) throw new PayrollError("forbidden", "Ish berish va tasdiqlash uchun «Ish taqsimlash» huquqi kerak");
  if (a.action === "setRates" && !can.payroll) throw new PayrollError("forbidden", "Tariflarni faqat ish haqi huquqi bor xodim o‘zgartiradi");
  if (a.action === "pay" && !(can.payroll && can.finance)) throw new PayrollError("forbidden", "Ish haqini to‘lash Moliyaga yoziladi — ish haqi va Moliya huquqlari kerak");
  const isTest = localTestMode();
  // PO 25.11.2026: the worker hears in Telegram when work is written to them or they are paid (sent after saving)
  const notes: { userId: string; text: string; owed?: boolean; url?: string }[] = [];
  const say = (userId: string, key: string, p: Record<string, string>) => notes.push({ userId, text: t(`myPay.tg.${key}`, p), owed: true });
  const tell = (userId: string, key: string, p: Record<string, string>, url: string) => notes.push({ userId, text: t(`tasks.tg.${key}`, p), url });
  try {
    await withContext(ctx, async (db) => {
      const log = (action: string, entity: string, id: string, details: Record<string, unknown>) =>
        audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: `payroll.${action}`, entity, entityId: id, details });
      const line = async (itemId: string) => {
        const it = (await db.query(
          `select i.id, i.order_id, i.quantity, b.pages, coalesce(i.format_code, 'A4') as fmt, o.status, g.is_test, g.order_prefix, o.org_number, i.title_snapshot
             from order_items i join orders o on o.id = i.order_id join organizations g on g.id = o.org_id left join books b on b.id = i.book_id
            where i.id = $1`, [itemId])).rows[0];
        if (!it || it.is_test !== isTest) throw new PayrollError("not_found", "Buyurtma qatori topilmadi");
        return it;
      };
      // writes the pay of one stage (and, with printing, the two shares); returns the stage's own record
      const writeWork = async (itemId: string, stage: Stage, workerId: string, day: string): Promise<string> => {
        const it = await line(itemId);
        if (!["PRINTING", "READY", "DELIVERED"].includes(it.status)) throw new PayrollError("invalid", "Jarayonni faqat bosmaga berilgan buyurtmada belgilash mumkin");
        if (stage === "PRINT" && !it.pages) throw new PayrollError("invalid", "Kitobning bet soni yo‘q — avval «Kitoblar»da bet sonini kiriting");
        const pages = it.pages ?? 0;
        const rates = new Map((await db.query("select stage, rate_tiyin, recipient_user_id from pay_rates where format_code = $1", [it.fmt])).rows.map((r) => [r.stage as string, r]));
        const add = async (st: string, worker: string, rate: number, perPage: boolean) => {
          const amount = perPage ? rate * pages * it.quantity : rate * it.quantity;
          const id = String((await db.query(
            `insert into production_work(order_item_id, order_id, stage, worker_id, format_code, pages, copies, rate_tiyin, amount_tiyin, work_date, is_test, created_by)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11,$12) returning id`,
            [it.id, it.order_id, st, worker, it.fmt, pages, it.quantity, rate, amount, day, isTest, ctx.userId])).rows[0].id);
          await log("work", "production_work", id, { stage: st, worker, amount_tiyin: amount });
          if (amount > 0) say(worker, "work", { stage: t(`pay.stage.${st}`), order: `${orderCode(it.order_prefix, it.org_number)} · ${clean(it.title_snapshot)}`, amount: formatUZS(amount) });
          return id;
        };
        const main = await add(stage, workerId, n(rates.get(stage)?.rate_tiyin), stage === "PRINT");
        // with printing, the production head and the typography head earn their per-page shares
        if (stage === "PRINT") for (const sh of ["HEAD", "TYPO"]) {
          const r = rates.get(sh);
          if (r?.recipient_user_id && n(r.rate_tiyin) > 0) await add(sh, r.recipient_user_id, n(r.rate_tiyin), true);
        }
        return main;
      };
      const task = async (id: string) => {
        const x = (await db.query(
          `select k.id, k.order_item_id, k.stage, k.worker_id, k.status, u.full_name, g.order_prefix, o.org_number, i.title_snapshot, i.quantity, b.pages
             from production_tasks k join users u on u.id = k.worker_id join orders o on o.id = k.order_id join organizations g on g.id = o.org_id
             join order_items i on i.id = k.order_item_id left join books b on b.id = i.book_id
            where k.id = $1 and k.is_test = $2 for update of k`, [id, isTest])).rows[0];
        if (!x) throw new PayrollError("not_found", "Ish topilmadi");
        const what = `${t(`pay.stage.${x.stage}`)} — ${orderCode(x.order_prefix, x.org_number)} · ${clean(x.title_snapshot)} · ${x.quantity} × ${x.pages ?? "?"} ${t("wh.pages")}`;
        return { ...x, what } as { id: string; order_item_id: string; stage: Stage; worker_id: string; status: string; full_name: string; what: string };
      };
      const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
      const myTasks = `${base}/internal/my-tasks`;
      switch (a.action) {
        case "assignTask": {
          const it = await line(a.orderItemId);
          if (!["NEW", "CONFIRMED", "PRINTING", "READY", "DELIVERED"].includes(it.status)) throw new PayrollError("invalid", "Bu buyurtmaga ish berib bo‘lmaydi (bekor qilingan)");
          if ((await db.query("select 1 from production_work where order_item_id = $1 and stage = $2 and voided_at is null", [a.orderItemId, a.stage])).rowCount)
            throw new PayrollError("exists", "Bu jarayon allaqachon bajarilgan");
          const old = (await db.query("select id, worker_id from production_tasks where order_item_id = $1 and stage = $2 and status <> 'CANCELLED' for update", [a.orderItemId, a.stage])).rows[0];
          if (old) {
            if (old.worker_id === a.workerId) throw new PayrollError("exists", "Bu ish allaqachon shu xodimga berilgan");
            // given to someone else: the old task is closed, a new one starts (history kept)
            await db.query("update production_tasks set status = 'CANCELLED', cancelled_by = $2, cancelled_at = now() where id = $1", [old.id, ctx.userId]);
          }
          const id = String((await db.query(
            "insert into production_tasks(order_item_id, order_id, stage, worker_id, assigned_by, is_test) values ($1, $2, $3, $4, $5, $6) returning id",
            [a.orderItemId, it.order_id, a.stage, a.workerId, ctx.userId, isTest])).rows[0].id);
          await log("task", "production_tasks", id, { stage: a.stage, worker: a.workerId, replaced: old ? String(old.id) : null });
          const x = await task(id);
          tell(a.workerId, "assigned", { what: x.what }, myTasks);
          if (old) tell(old.worker_id, "taken", { what: x.what }, myTasks);
          break;
        }
        case "cancelTask": {
          const x = await task(a.taskId);
          if (!["ASSIGNED", "DONE"].includes(x.status)) throw new PayrollError("invalid", "Bu ish allaqachon tasdiqlangan yoki olib tashlangan");
          await db.query("update production_tasks set status = 'CANCELLED', cancelled_by = $2, cancelled_at = now() where id = $1", [a.taskId, ctx.userId]);
          await log("task_cancel", "production_tasks", a.taskId, {});
          tell(x.worker_id, "taken", { what: x.what }, myTasks);
          break;
        }
        case "returnTask": {
          const x = await task(a.taskId);
          if (x.status !== "DONE") throw new PayrollError("invalid", "Faqat «Bajardim» deyilgan ishni qaytarish mumkin");
          await db.query("update production_tasks set status = 'ASSIGNED', done_at = null where id = $1", [a.taskId]);
          await log("task_return", "production_tasks", a.taskId, {});
          tell(x.worker_id, "returned", { what: x.what }, myTasks);
          break;
        }
        case "approveTask": {
          const x = await task(a.taskId);
          if (!["ASSIGNED", "DONE"].includes(x.status)) throw new PayrollError("invalid", "Bu ish allaqachon tasdiqlangan yoki olib tashlangan");
          if (x.worker_id === ctx.userId && !can.payroll) throw new PayrollError("forbidden", "O‘z ishingizni o‘zingiz tasdiqlay olmaysiz — rahbar tasdiqlaydi");
          const workId = await writeWork(x.order_item_id, x.stage, x.worker_id, todayYmd());
          await db.query("update production_tasks set status = 'APPROVED', approved_by = $2, approved_at = now(), work_id = $3, done_at = coalesce(done_at, now()) where id = $1",
            [a.taskId, ctx.userId, workId]);
          await log("task_approve", "production_tasks", a.taskId, { work_id: workId });
          break;
        }
        case "taskDone":
        case "taskUndo": {
          const x = await task(a.taskId);
          if (x.worker_id !== ctx.userId) throw new PayrollError("forbidden", "Bu ish sizga berilmagan");
          if (a.action === "taskDone") {
            if (x.status !== "ASSIGNED") throw new PayrollError("invalid", x.status === "DONE" ? "Allaqachon «Bajardim» degansiz" : "Bu ish yopilgan");
            await db.query("update production_tasks set status = 'DONE', done_at = now() where id = $1", [a.taskId]);
            // the heads hear it: the Owner and those who manage production (not the worker themself)
            const heads = (await db.query(
              `select r.user_id from internal_roles r join users u on u.id = r.user_id left join staff_positions p on p.id = r.position_id
                where u.status = 'ACTIVE' and r.user_id <> $1 and (p.is_owner or 'production.assign' = any(p.permissions))`,
              [ctx.userId])).rows;
            for (const h of heads) tell(h.user_id, "done", { who: x.full_name, what: x.what }, `${base}/internal/production`);
          } else {
            if (x.status !== "DONE") throw new PayrollError("invalid", "Bu ishni qaytarib bo‘lmaydi");
            await db.query("update production_tasks set status = 'ASSIGNED', done_at = null where id = $1", [a.taskId]);
          }
          await log(a.action === "taskDone" ? "task_done" : "task_undo", "production_tasks", a.taskId, {});
          break;
        }
        case "setSalaries": {
          const month = todayYmd().slice(0, 8) + "01";
          for (const x of a.salaries) {
            if (!(await db.query("select 1 from internal_roles where user_id = $1", [x.userId])).rowCount) throw new PayrollError("invalid", "Bu odam PRINTORA xodimi emas");
            const old = n((await db.query("select amount_tiyin from monthly_salaries where user_id = $1", [x.userId])).rows[0]?.amount_tiyin);
            if (old === x.amount) continue;
            await db.query(
              `insert into monthly_salaries(user_id, amount_tiyin, is_test, updated_by) values ($1, $2, $3, $4)
               on conflict (user_id) do update set amount_tiyin = excluded.amount_tiyin, is_test = excluded.is_test, updated_by = excluded.updated_by, updated_at = now()`,
              [x.userId, x.amount, isTest, ctx.userId]);
            await log("salary", "monthly_salaries", x.userId, { from_tiyin: old, to_tiyin: x.amount });
            // set for the first time this month: this month counts too (the head can void it or write part of it)
            if (x.amount > 0 && !(await db.query("select 1 from salary_accruals where user_id = $1 and month = $2::date and is_test = $3 and voided_at is null", [x.userId, month, isTest])).rowCount) {
              const id = String((await db.query("insert into salary_accruals(user_id, month, amount_tiyin, is_test, created_by) values ($1, $2::date, $3, $4, $5) returning id",
                [x.userId, month, x.amount, isTest, ctx.userId])).rows[0].id);
              await log("accrual", "salary_accruals", id, { user_id: x.userId, month, amount_tiyin: x.amount });
              say(x.userId, "monthly", { month: monthLabel(month), amount: formatUZS(x.amount) });
            }
          }
          break;
        }
        case "voidAccrual": {
          const r = await db.query("update salary_accruals set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null and is_test = $4 returning user_id, month, amount_tiyin",
            [a.id, ctx.userId, a.reason, isTest]);
          if (!r.rowCount) throw new PayrollError("not_found", "Yozuv topilmadi yoki allaqachon bekor qilingan");
          await log("accrual_void", "salary_accruals", a.id, { reason: a.reason });
          say(r.rows[0].user_id, "unwork", { stage: `${t("pay.stage.MONTHLY")} (${monthLabel(new Date(r.rows[0].month).toISOString().slice(0, 10))})`, amount: formatUZS(n(r.rows[0].amount_tiyin)), reason: a.reason });
          break;
        }
        case "addAccrual": {
          if (a.amount <= 0) throw new PayrollError("invalid", "Summani kiriting");
          const month = a.month + "-01";
          if (month > todayYmd().slice(0, 8) + "01") throw new PayrollError("invalid", "Kelgusi oy uchun yozib bo‘lmaydi");
          if ((await db.query("select 1 from salary_accruals where user_id = $1 and month = $2::date and is_test = $3 and voided_at is null", [a.userId, month, isTest])).rowCount)
            throw new PayrollError("exists", "Bu oy uchun maosh allaqachon yozilgan — avval uni bekor qiling");
          const id = String((await db.query("insert into salary_accruals(user_id, month, amount_tiyin, note, is_test, created_by) values ($1, $2::date, $3, $4, $5, $6) returning id",
            [a.userId, month, a.amount, a.note, isTest, ctx.userId])).rows[0].id);
          await log("accrual", "salary_accruals", id, { user_id: a.userId, month, amount_tiyin: a.amount, note: a.note });
          say(a.userId, "monthly", { month: monthLabel(month), amount: formatUZS(a.amount) });
          break;
        }
        case "markStage": {
          const workId = await writeWork(a.orderItemId, a.stage, a.workerId, a.date ?? todayYmd());
          // a task given for this stage is closed by it (approved, with who really did it)
          await db.query(
            `update production_tasks set worker_id = $3, status = 'APPROVED', approved_by = $4, approved_at = now(), work_id = $5, done_at = coalesce(done_at, now())
              where order_item_id = $1 and stage = $2 and status in ('ASSIGNED', 'DONE')`, [a.orderItemId, a.stage, a.workerId, ctx.userId, workId]);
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
          // the task of that stage goes back to work
          await db.query("update production_tasks set status = 'ASSIGNED', approved_by = null, approved_at = null, work_id = null, done_at = null where work_id = any($1::bigint[])",
            [r.rows.map((x) => x.id)]);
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
      for (const u of new Set(notes.filter((x) => x.owed).map((x) => x.userId))) {
        const owed = formatUZS(n((await db.query("select salary_owed($1, $2) as o", [u, isTest])).rows[0].o));
        for (const x of notes) if (x.userId === u && x.owed) x.text += t("myPay.tg.owed", { owed });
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
async function notifyStaff(ctx: Ctx, notes: { userId: string; text: string; url?: string }[]): Promise<void> {
  if (!notes.length || !telegramConfigured()) return;
  try {
    const chats = await withContext(ctx, async (db) => (await db.query(
      "select user_id, chat_id from telegram_links where org_id is null and user_id = any($1::uuid[])", [[...new Set(notes.map((x) => x.userId))]])).rows);
    const url = `${(process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "")}/internal/my-pay`;
    await Promise.all(notes.flatMap((x) => chats.filter((c) => c.user_id === x.userId).map((c) => sendMessage(String(c.chat_id), `${x.text}\n${x.url ?? url}`))));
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
  byStage: Partial<Record<PayKind, number>>; work: WorkRow[]; payments: SalaryPayment[];
}
export async function getMyPay(ctx: Ctx, range: { from: string; to: string }): Promise<MyPay> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const me = ctx.userId!;
    const work = (await db.query(WORK_LINES(true), [isTest, range.from, range.to, me])).rows as WorkDbRow[];
    const pays = (await db.query(
      `select p.id, to_char(p.pay_date, 'YYYY-MM-DD') as d, u.full_name, p.amount_tiyin, p.note, c.full_name as by, p.voided_at, p.void_reason
         from salary_payments p join users u on u.id = p.user_id left join users c on c.id = p.created_by
        where p.user_id = $4 and p.is_test = $1 and p.pay_date between $2::date and $3::date order by p.pay_date desc, p.id desc`,
      [isTest, range.from, range.to, me])).rows;
    const owed = n((await db.query("select salary_owed($1, $2) as o", [me, isTest])).rows[0].o);
    const active = work.filter((w) => !w.voided_at);
    const byStage: Partial<Record<PayKind, number>> = {};
    for (const w of active) byStage[w.stage as PayKind] = (byStage[w.stage as PayKind] ?? 0) + n(w.amount_tiyin);
    return {
      range, owedTiyin: owed, byStage,
      earnedTiyin: active.reduce((s, w) => s + n(w.amount_tiyin), 0),
      paidTiyin: pays.filter((p) => !p.voided_at).reduce((s, p) => s + n(p.amount_tiyin), 0),
      work: work.map(toWorkRow),
      payments: pays.map((p): SalaryPayment => ({ id: String(p.id), date: p.d, person: p.full_name, amountTiyin: n(p.amount_tiyin), note: p.note ?? null, by: p.by ?? null, voided: !!p.voided_at, voidReason: p.void_reason ?? null })),
    };
  });
}

/** 031 (PO 25.11.2026): «Mening ishlarim» — only the work given to the signed-in person */
export interface MyTask {
  id: string; stage: Stage; status: "ASSIGNED" | "DONE" | "APPROVED"; orderCode: string; title: string; copies: number; pages: number | null; format: Fmt;
  orderStatus: string; assignedBy: string | null; assignedAt: string; doneAt: string | null; approvedAt: string | null; amountTiyin: number | null;
}
export async function getMyTasks(ctx: Ctx): Promise<{ open: MyTask[]; approved: MyTask[] }> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const rows = (await db.query(
      `select k.id, k.stage, k.status, g.order_prefix, o.org_number, i.title_snapshot, i.quantity, b.pages, coalesce(i.format_code, 'A4') as fmt, o.status as order_status,
              a.full_name as assigned_by, k.assigned_at, k.done_at, k.approved_at, w.amount_tiyin
         from production_tasks k join orders o on o.id = k.order_id join organizations g on g.id = o.org_id join order_items i on i.id = k.order_item_id
         left join books b on b.id = i.book_id left join users a on a.id = k.assigned_by left join production_work w on w.id = k.work_id
        where k.worker_id = $1 and k.is_test = $2
          and (k.status in ('ASSIGNED', 'DONE') or (k.status = 'APPROVED' and k.approved_at > now() - interval '30 days'))
        order by k.status = 'APPROVED', coalesce(k.approved_at, k.assigned_at) desc limit 300`, [ctx.userId, isTest])).rows;
    const list = rows.map((r): MyTask => ({
      id: String(r.id), stage: r.stage, status: r.status, orderCode: orderCode(r.order_prefix, r.org_number), title: clean(r.title_snapshot), copies: r.quantity,
      pages: r.pages ?? null, format: r.fmt, orderStatus: r.order_status, assignedBy: r.assigned_by ?? null, assignedAt: new Date(r.assigned_at).toISOString(),
      doneAt: r.done_at ? new Date(r.done_at).toISOString() : null, approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null,
      amountTiyin: r.amount_tiyin != null ? n(r.amount_tiyin) : null }));
    return { open: list.filter((x) => x.status !== "APPROVED"), approved: list.filter((x) => x.status === "APPROVED") };
  });
}

/**
 * PO 25.11.2026: «Ish taqsimoti» — the head's board: every open task (given / said done), who has what, what waits for
 * approval, what is late (given 2+ days ago and not done), and how much was approved today.
 */
export const LATE_DAYS = 2;
export interface BoardTask {
  id: string; stage: Stage; status: "ASSIGNED" | "DONE"; workerId: string; worker: string; orderId: string; orderCode: string; orderStatus: string;
  title: string; copies: number; pages: number | null; format: Fmt; assignedAt: string; doneAt: string | null; ageDays: number; late: boolean;
}
export interface TaskBoard {
  tasks: BoardTask[]; people: { id: string; name: string; open: number; waiting: number; late: number }[];
  approvedToday: number; staff: StaffMember[];
}
export async function getTaskBoard(ctx: Ctx): Promise<TaskBoard> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const rows = (await db.query(
      `select k.id, k.stage, k.status, k.worker_id, u.full_name, k.order_id, g.order_prefix, o.org_number, o.status as order_status, i.title_snapshot, i.quantity, b.pages,
              coalesce(i.format_code, 'A4') as fmt, k.assigned_at, k.done_at,
              ((now() at time zone 'Asia/Tashkent')::date - (k.assigned_at at time zone 'Asia/Tashkent')::date) as age
         from production_tasks k join users u on u.id = k.worker_id join orders o on o.id = k.order_id join organizations g on g.id = o.org_id
         join order_items i on i.id = k.order_item_id left join books b on b.id = i.book_id
        where k.is_test = $1 and k.status in ('ASSIGNED', 'DONE')
        order by k.status = 'DONE' desc, k.assigned_at limit 500`, [isTest])).rows;
    const tasks = rows.map((r): BoardTask => ({
      id: String(r.id), stage: r.stage, status: r.status, workerId: r.worker_id, worker: r.full_name, orderId: r.order_id, orderCode: orderCode(r.order_prefix, r.org_number),
      orderStatus: r.order_status, title: clean(r.title_snapshot), copies: r.quantity, pages: r.pages ?? null, format: r.fmt,
      assignedAt: new Date(r.assigned_at).toISOString(), doneAt: r.done_at ? new Date(r.done_at).toISOString() : null,
      ageDays: n(r.age), late: r.status === "ASSIGNED" && n(r.age) >= LATE_DAYS }));
    const byPerson = new Map<string, { id: string; name: string; open: number; waiting: number; late: number }>();
    for (const x of tasks) {
      const p = byPerson.get(x.workerId) ?? { id: x.workerId, name: x.worker, open: 0, waiting: 0, late: 0 };
      if (x.status === "ASSIGNED") p.open++; else p.waiting++;
      if (x.late) p.late++;
      byPerson.set(x.workerId, p);
    }
    const approvedToday = n((await db.query(
      `select count(*) as c from production_tasks where is_test = $1 and status = 'APPROVED'
          and (approved_at at time zone 'Asia/Tashkent')::date = (now() at time zone 'Asia/Tashkent')::date`, [isTest])).rows[0].c);
    return {
      tasks, approvedToday, staff: await loadStaff(db),
      people: [...byPerson.values()].sort((a, b) => b.late - a.late || b.waiting - a.waiting || a.name.localeCompare(b.name)),
    };
  });
}

/**
 * PO 27.11.2026: an order made «Tayyor» leaves the queue — its stages that nobody was given or marked must not be lost.
 * Ready / delivered orders of the last 30 days with such a stage, for the «Ish taqsimoti» page.
 */
export const UNPAID_READY_DAYS = 30;
/** pay per stage exists since 030 (25.11.2026, Tashkent) — orders finished before that are not asked about */
export const PAY_START = "2026-11-25T00:00:00+05:00";
export async function getReadyUnassigned(ctx: Ctx): Promise<{ orders: { id: string; code: string; orgName: string; status: string; readyAt: string }[]; lines: LineWork[]; staff: StaffMember[] }> {
  staffOnly(ctx);
  const isTest = localTestMode();
  const orders = await withContext(ctx, async (db) => (await db.query(
    `select o.id, g.order_prefix, o.org_number, g.name as org_name, o.status, r.ready_at
       from orders o join organizations g on g.id = o.org_id
       join lateral (select max(e.changed_at) as ready_at from order_status_events e where e.order_id = o.id and e.to_status = 'READY') r on true
      where g.is_test = $1 and o.status in ('READY', 'DELIVERED') and r.ready_at > now() - make_interval(days => $2) and r.ready_at >= $3::timestamptz
      order by r.ready_at desc limit 200`, [isTest, UNPAID_READY_DAYS, PAY_START])).rows);
  if (!orders.length) return { orders: [], lines: [], staff: [] };
  const lw = await getLineWork(ctx, orders.map((o) => o.id));
  const lines = lw.lines.filter((l) => STAGES.some((s) => !l.done[s] && !l.tasks[s]));
  const keep = new Set(lines.map((l) => l.orderId));
  return {
    staff: lw.staff, lines,
    orders: orders.filter((o) => keep.has(o.id)).map((o) => ({ id: o.id, code: orderCode(o.order_prefix, o.org_number), orgName: clean(o.org_name), status: o.status, readyAt: new Date(o.ready_at).toISOString() })),
  };
}

/**
 * PO 27.11.2026: the monthly salary sheet (vedomost) — per person: earned in the period by stage, paid in the period,
 * owed now; a place to sign on paper. Also the Excel download.
 */
export interface SheetRow { userId: string; name: string; position: string | null; byStage: Partial<Record<PayKind, number>>; earnedTiyin: number; paidTiyin: number; owedTiyin: number }
export interface PayrollSheet { range: { from: string; to: string }; rows: SheetRow[]; totals: { earnedTiyin: number; paidTiyin: number; owedTiyin: number; byStage: Partial<Record<PayKind, number>> }; work: WorkRow[] }
export async function getPayrollSheet(ctx: Ctx, range: { from: string; to: string }): Promise<PayrollSheet> {
  staffOnly(ctx);
  const isTest = localTestMode();
  const p = await getPayroll(ctx, range);
  return withContext(ctx, async (db) => {
    const paid = new Map((await db.query(
      `select user_id, sum(amount_tiyin) as s from salary_payments
        where is_test = $1 and voided_at is null and pay_date between $2::date and $3::date group by user_id`, [isTest, range.from, range.to])).rows
      .map((r) => [r.user_id as string, n(r.s)]));
    const rows: SheetRow[] = p.people
      .map((x) => ({ userId: x.userId, name: x.name, position: x.position, byStage: x.byStage, earnedTiyin: x.earnedTiyin, paidTiyin: paid.get(x.userId) ?? 0, owedTiyin: x.owedTiyin }))
      .filter((x) => x.earnedTiyin || x.paidTiyin || x.owedTiyin)
      .sort((a, b) => a.name.localeCompare(b.name));
    const byStage: Partial<Record<PayKind, number>> = {};
    for (const r of rows) for (const [k, v] of Object.entries(r.byStage)) byStage[k as PayKind] = (byStage[k as PayKind] ?? 0) + (v ?? 0);
    return {
      range, rows, work: p.work.filter((w) => !w.voided),
      totals: { byStage, earnedTiyin: rows.reduce((s, r) => s + r.earnedTiyin, 0), paidTiyin: rows.reduce((s, r) => s + r.paidTiyin, 0), owedTiyin: rows.reduce((s, r) => s + r.owedTiyin, 0) },
    };
  });
}

/** PO 27.11.2026: for «Moliya → Chiqim → Ish haqi»: whom to pay — active staff with what is owed to each now */
export async function staffWithOwed(ctx: Ctx): Promise<{ id: string; name: string; position: string | null; owedTiyin: number }[]> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const staff = await loadStaff(db);
    const owed = new Map((await db.query("select u, salary_owed(u, $2) as o from unnest($1::uuid[]) u", [staff.map((s) => s.id), isTest])).rows.map((r) => [r.u as string, n(r.o)]));
    return staff.map((s) => ({ ...s, owedTiyin: owed.get(s.id) ?? 0 }));
  });
}

/** 035: the scheduler (hourly): on the 1st (or the first run after it) each fixed salary is counted for the month — once */
export async function runSalaryAccrual(date = todayYmd()): Promise<number> {
  return withContext({ zone: "cron" }, async (db) => Number((await db.query("select salary_accrue($1::date) as n", [date])).rows[0].n));
}
