import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { parseSomToTiyin } from "@/lib/money";
import { monthEnd } from "@/lib/services/salesReport";
import { SALARY_CATEGORY, type AccountCode } from "@/lib/services/finance";

/**
 * 066 (PO 02.12.2026): «Doimiy xarajatlar» — rent, utilities, internet, tax: written once with a sum and a day of the month.
 * On that day «Bugungi ishlar» and the Owner's Telegram report remind; «To‘landi» writes the expense into «Moliya» (the sum
 * can be changed). Nothing is paid by itself. One payment per item and month; a voided payment can be made again.
 */
export type RecurringStatus = "STOPPED" | "LATER" | "UPCOMING" | "TODAY" | "LATE" | "PAID";
export interface RecurringItem {
  id: string; name: string; categoryId: string; categoryName: string; amountTiyin: number; account: AccountCode; day: number; isActive: boolean;
  /** this month's due date (the day is moved to the month's last day when the month is shorter) */
  dueDate: string; status: RecurringStatus; lateDays: number;
  paid: { amountTiyin: number; date: string; account: AccountCode } | null;
  /** review 4: last month's payment was not made (it stays reminded until paid «for last month») */
  prevUnpaid: { month: string; dueDate: string } | null;
}

const som = z.union([z.string(), z.number()]).transform((v, c) => {
  const x = parseSomToTiyin(String(v).replace(/\s/g, ""));
  if (x == null || x <= 0) { c.addIssue({ code: "custom", message: "Summani so‘mda yozing" }); return z.NEVER; }
  return x;
});
const account = z.enum(["CASH", "BANK", "CARD"]);
const day = z.coerce.number().int("1 dan 31 gacha").min(1, "1 dan 31 gacha").max(31, "1 dan 31 gacha");
const fields = { name: z.string().trim().min(2, "Kamida 2 belgi").max(60, "Ko‘pi bilan 60 belgi"), categoryId: z.string().uuid("Turini tanlang"), amount: som, account, day };
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sana noto‘g‘ri");

export const recurringAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), ...fields }),
  z.object({ action: z.literal("edit"), id: z.string().uuid(), ...fields }),
  z.object({ action: z.literal("toggle"), id: z.string().uuid(), isActive: z.boolean() }),
  z.object({ action: z.literal("pay"), id: z.string().uuid(), amount: som, account, date: ymd, forPrev: z.boolean().optional().default(false) }),
]);
export type RecurringAction = z.infer<typeof recurringAction>;

export class RecurringError extends Error {}

const monthStart = (d: string) => d.slice(0, 7) + "-01";
/** the item's due date in the month of `d` */
export function dueIn(d: string, dayOfMonth: number): string {
  const last = monthEnd(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
  return d.slice(0, 8) + String(Math.min(dayOfMonth, Number(last.slice(8, 10)))).padStart(2, "0");
}
/** the first month a new item is due: this month if its day has not gone yet, else the next */
export function firstMonth(today: string, dayOfMonth: number): string {
  if (dueIn(today, dayOfMonth) >= today) return monthStart(today);
  const n = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1));
  return n.toISOString().slice(0, 10);
}
const prevMonthStart = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);

export async function listRecurring(ctx: Ctx, today: string): Promise<RecurringItem[]> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  const month = monthStart(today), prev = prevMonthStart(today);
  const rows = await withContext(ctx, async (db) => (await db.query(
    `select r.id, r.name, r.category_id, c.name as cat, r.amount_tiyin, r.account, r.day_of_month, r.is_active, r.starts_on::text as starts,
            p.amount_tiyin as paid_amount, p.entry_date::text as paid_date, p.account as paid_account,
            exists (select 1 from finance_entries q where q.recurring_id = r.id and q.recurring_month = $3::date and q.is_test = $2 and q.voided_at is null) as prev_paid
       from recurring_expenses r join finance_categories c on c.id = r.category_id
       left join finance_entries p on p.recurring_id = r.id and p.recurring_month = $1::date and p.is_test = $2 and p.voided_at is null
      order by r.is_active desc, r.day_of_month, r.name`, [month, localTestMode(), prev])).rows);
  return rows.map((r): RecurringItem => {
    const due = dueIn(today, r.day_of_month);
    const paid = r.paid_amount != null ? { amountTiyin: Number(r.paid_amount), date: r.paid_date, account: r.paid_account } : null;
    const status: RecurringStatus = paid ? "PAID" : !r.is_active ? "STOPPED" : r.starts > month ? "LATER"
      : today < due ? "UPCOMING" : today === due ? "TODAY" : "LATE";
    return { id: r.id, name: r.name, categoryId: r.category_id, categoryName: r.cat, amountTiyin: Number(r.amount_tiyin), account: r.account,
      day: r.day_of_month, isActive: r.is_active, dueDate: due, status, lateDays: status === "LATE" ? daysBetween(due, today) : 0, paid,
      prevUnpaid: r.is_active && r.starts <= prev && !r.prev_paid ? { month: prev, dueDate: dueIn(prev, r.day_of_month) } : null };
  });
}

/** due today or late this month and not paid — for «Bugungi ishlar» and the Owner's report */
export async function recurringDue(ctx: Ctx, today: string): Promise<RecurringItem[]> {
  return (await listRecurring(ctx, today)).filter((r) => r.status === "TODAY" || r.status === "LATE" || r.prevUnpaid);
}

export async function applyRecurring(ctx: Ctx, a: RecurringAction, today: string): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  try {
    await withContext(ctx, async (db) => {
      const checkCategory = async (id: string) => {
        const c = (await db.query("select kind, name, is_active from finance_categories where id = $1", [id])).rows[0];
        if (!c || c.kind !== "EXPENSE" || !c.is_active) throw new RecurringError("Chiqim turini tanlang");
        if (c.name === SALARY_CATEGORY) throw new RecurringError("Ish haqi «Ish haqi» bo‘limi orqali to‘lanadi — boshqa turni tanlang");
      };
      switch (a.action) {
        case "add": {
          await checkCategory(a.categoryId);
          const id = (await db.query(
            `insert into recurring_expenses(name, category_id, amount_tiyin, account, day_of_month, starts_on, created_by, updated_by)
             values ($1, $2, $3, $4, $5, $6::date, $7, $7) returning id`,
            [a.name, a.categoryId, a.amount, a.account, a.day, firstMonth(today, a.day), ctx.userId])).rows[0].id;
          await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "recurring.add", entity: "recurring_expenses", entityId: id,
            details: { name: a.name, amount_tiyin: a.amount, day: a.day, account: a.account } });
          break;
        }
        case "edit": {
          await checkCategory(a.categoryId);
          const old = (await db.query("select name, amount_tiyin, day_of_month, account, category_id from recurring_expenses where id = $1", [a.id])).rows[0];
          if (!old) throw new RecurringError("Topilmadi");
          await db.query(
            `update recurring_expenses set name = $2, category_id = $3, amount_tiyin = $4, account = $5, day_of_month = $6, updated_by = $7, updated_at = now() where id = $1`,
            [a.id, a.name, a.categoryId, a.amount, a.account, a.day, ctx.userId]);
          await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "recurring.edit", entity: "recurring_expenses", entityId: a.id,
            details: { old: { name: old.name, amount_tiyin: Number(old.amount_tiyin), day: old.day_of_month, account: old.account, category_id: old.category_id },
              new: { name: a.name, amount_tiyin: a.amount, day: a.day, account: a.account, category_id: a.categoryId } } });
          break;
        }
        case "toggle": {
          const r = await db.query("update recurring_expenses set is_active = $2, updated_by = $3, updated_at = now() where id = $1 returning id", [a.id, a.isActive, ctx.userId]);
          if (!r.rowCount) throw new RecurringError("Topilmadi");
          await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "recurring.toggle", entity: "recurring_expenses", entityId: a.id, details: { is_active: a.isActive } });
          break;
        }
        case "pay": {
          if (a.date > today) throw new RecurringError("Kelajakdagi sana bo‘lmaydi");
          // review 4: last month's unpaid item can be paid «for last month» (dated last month or this month)
          const month = a.forPrev ? prevMonthStart(today) : monthStart(today);
          if (a.date < month || (!a.forPrev && a.date.slice(0, 7) !== today.slice(0, 7))) throw new RecurringError(a.forPrev ? "O‘tgan oy yoki shu oy ichidagi sanani tanlang" : "Shu oy ichidagi sanani tanlang");
          const r = (await db.query(
            `select r.name, r.category_id, r.is_active, r.starts_on::text as starts, c.is_active as cat_active
               from recurring_expenses r join finance_categories c on c.id = r.category_id where r.id = $1 for update of r`, [a.id])).rows[0];
          if (!r) throw new RecurringError("Topilmadi");
          if (!r.is_active) throw new RecurringError("Bu xarajat to‘xtatilgan");
          if (r.starts > month) throw new RecurringError(a.forPrev ? "O‘tgan oyda bu xarajat hali yo‘q edi" : "Bu xarajat keyingi oydan boshlanadi");
          const id = (await db.query(
            `insert into finance_entries(kind, account, category_id, amount_tiyin, entry_date, note, is_test, created_by, recurring_id, recurring_month)
             values ('EXPENSE', $1, $2, $3, $4::date, $5, $6, $7, $8, $9::date) returning id`,
            [a.account, r.category_id, a.amount, a.date, r.name, localTestMode(), ctx.userId, a.id, month])).rows[0].id;
          await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "finance.expense", entity: "finance_entries", entityId: String(id),
            details: { account: a.account, amount_tiyin: a.amount, recurring_id: a.id, month } });
          break;
        }
      }
    });
  } catch (e) {
    const code = (e as { code?: string }).code, constraint = (e as { constraint?: string }).constraint;
    if (code === "23505" && constraint === "finance_entries_recurring_once") throw new RecurringError("Bu oy uchun allaqachon to‘langan");
    if (code === "23505") throw new RecurringError("Bunday nom bor");
    if (code === "23514" && constraint === "finance_entries_not_future") throw new RecurringError("Kelajakdagi sana bo‘lmaydi");
    throw e;
  }
}

/** the expense types a recurring item can use (active, not «Ish haqi») */
export async function recurringCategories(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  return withContext(ctx, async (db) => (await db.query(
    "select id, name from finance_categories where kind = 'EXPENSE' and is_active and name <> $1 order by name", [SALARY_CATEGORY])).rows);
}
