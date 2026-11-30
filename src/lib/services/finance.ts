import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { parseSomToTiyin } from "@/lib/money";
import type { ReportRange } from "@/lib/services/salesReport";

/**
 * «Moliya» (PO 18.11.2026, migration 022): cash boxes, income, expenses. Customer payments (009) count as income
 * automatically, in the box of their payment method; everything else is entered by hand. Nothing is edited or
 * deleted — a wrong entry is voided with a reason. Test and real data are never mixed (server decides is_test).
 */
export type AccountCode = "CASH" | "BANK" | "CARD";
export const ACCOUNT_CODES: AccountCode[] = ["CASH", "BANK", "CARD"];
export interface Account { code: AccountCode; name: string; balanceTiyin: number; openingTiyin: number | null; hasOpening: boolean }
export interface Category { id: string; kind: "INCOME" | "EXPENSE"; name: string; isActive: boolean; used: number }
export interface Entry {
  id: string; kind: "INCOME" | "EXPENSE" | "TRANSFER" | "OPENING"; account: AccountCode; toAccount: AccountCode | null;
  categoryId: string | null; categoryName: string | null; amountTiyin: number; date: string; note: string | null;
  by: string | null; createdAt: Date; voidedAt: Date | null; voidReason: string | null; voidedBy: string | null;
}
/** a customer payment, shown in «Kirim» (read only here — managed on the order) */
export interface PaymentIncome { id: string; orderId: string; orderCode: string; orgName: string; account: AccountCode; amountTiyin: number; date: string; /** 054 */ advance?: "IN" | "REFUND"; orgId?: string }
export interface FinanceData {
  accounts: Account[]; categories: Category[]; entries: Entry[]; payments: PaymentIncome[];
  totals: { incomeTiyin: number; paymentsTiyin: number; otherIncomeTiyin: number; expenseTiyin: number; byCategory: { name: string; tiyin: number }[] };
  range: { from: string; to: string };
}

/** PO 27.11.2026: the expense type that salary payments use (030 creates it); paid through «Ish haqi», never by hand */
export const SALARY_CATEGORY = "Ish haqi";

export class FinanceError extends Error {
  constructor(public code: "forbidden" | "not_found" | "invalid" | "opening_exists" | "name_taken", message: string) { super(message); }
}
const staffOnly = (ctx: Ctx) => { if (ctx.zone !== "internal" || !ctx.userId) throw new FinanceError("forbidden", "Faqat PRINTORA xodimi"); };
const TZ = "Asia/Tashkent";
export const todayYmd = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().startsWith(s), "Sana noto‘g‘ri");

/** This month by default; to ≥ from; at most 3 years. */
export function financeRange(p: { from?: string; to?: string }): { from: string; to: string } {
  const today = todayYmd();
  const ok = (s: string | undefined) => (s && ymd.safeParse(s).success ? s : null);
  let from = ok(p.from) ?? today.slice(0, 8) + "01";
  let to = ok(p.to) ?? today;
  if (to < from) [from, to] = [to, from];
  return { from, to };
}

/** limit: rows per list (the page shows the latest 500; the Excel export takes everything up to 20 000) */
export async function getFinance(ctx: Ctx, range: { from: string; to: string }, limit = 500): Promise<FinanceData> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const acc = await db.query(
      `with pay as (
         select a.code, (coalesce((select sum(p.amount_tiyin) from payments p join organizations g on g.id = p.org_id
                                   where p.method = a.payment_method and p.voided_at is null and g.is_test = $1), 0)
                       + coalesce((select sum(case when v.kind = 'IN' then v.amount_tiyin else -v.amount_tiyin end) from customer_advances v
                                   where v.method = a.payment_method and v.voided_at is null and v.is_test = $1), 0))::bigint s
           from finance_accounts a),
       ent as (
         select a.code,
                coalesce(sum(e.amount_tiyin) filter (where e.kind in ('INCOME', 'OPENING') and e.account = a.code), 0)
              - coalesce(sum(e.amount_tiyin) filter (where e.kind = 'EXPENSE' and e.account = a.code), 0)
              - coalesce(sum(e.amount_tiyin) filter (where e.kind = 'TRANSFER' and e.account = a.code), 0)
              + coalesce(sum(e.amount_tiyin) filter (where e.kind = 'TRANSFER' and e.to_account = a.code), 0) as s,
                max(e.amount_tiyin) filter (where e.kind = 'OPENING' and e.account = a.code) as opening
           from finance_accounts a left join finance_entries e on e.voided_at is null and e.is_test = $1 and (e.account = a.code or e.to_account = a.code)
          group by a.code)
       select a.code, a.name, (pay.s + ent.s)::bigint as balance, ent.opening from finance_accounts a
         join pay on pay.code = a.code join ent on ent.code = a.code order by a.sort`, [isTest]);
    const cats = await db.query(
      `select c.id, c.kind, c.name, c.is_active, (select count(*) from finance_entries e where e.category_id = c.id and e.is_test = $1)::int used
         from finance_categories c order by c.kind, c.is_active desc, c.created_at, c.name`, [isTest]);
    const ent = await db.query(
      `select e.id, e.kind, e.account, e.to_account, e.category_id, c.name as category_name, e.amount_tiyin, to_char(e.entry_date, 'YYYY-MM-DD') as d,
              e.note, u.full_name as by, e.created_at, e.voided_at, e.void_reason, vu.full_name as voided_by
         from finance_entries e left join finance_categories c on c.id = e.category_id
         left join users u on u.id = e.created_by left join users vu on vu.id = e.voided_by
        where e.is_test = $1 and e.entry_date between $2::date and $3::date
        order by e.entry_date desc, e.id desc limit $4`, [isTest, range.from, range.to, limit]);
    const pay = await db.query(
      `select p.id, p.order_id, g.order_prefix, o.org_number, g.name as org_name, a.code as account, p.amount_tiyin, to_char(p.paid_on, 'YYYY-MM-DD') as d
         from payments p join orders o on o.id = p.order_id join organizations g on g.id = p.org_id
         join finance_accounts a on a.payment_method = p.method
        where p.voided_at is null and g.is_test = $1 and p.paid_on between $2::date and $3::date
        order by p.paid_on desc, p.created_at desc limit $4`, [isTest, range.from, range.to, limit]);
    // 054: advances in (and refunds out) are money of the boxes too
    const adv = await db.query(
      `select v.id, v.kind, g.name as org_name, v.org_id, a.code as account, v.amount_tiyin, to_char(v.paid_on, 'YYYY-MM-DD') as d
         from customer_advances v join organizations g on g.id = v.org_id join finance_accounts a on a.payment_method = v.method
        where v.voided_at is null and v.is_test = $1 and v.paid_on between $2::date and $3::date order by v.paid_on desc limit $4`, [isTest, range.from, range.to, limit]);

    const entries: Entry[] = ent.rows.map((r) => ({
      id: String(r.id), kind: r.kind, account: r.account, toAccount: r.to_account ?? null, categoryId: r.category_id ?? null, categoryName: r.category_name ?? null,
      amountTiyin: Number(r.amount_tiyin), date: r.d, note: r.note ?? null, by: r.by ?? null, createdAt: r.created_at,
      voidedAt: r.voided_at ?? null, voidReason: r.void_reason ?? null, voidedBy: r.voided_by ?? null,
    }));
    const payments: PaymentIncome[] = [
      ...pay.rows.map((r) => ({
        id: r.id, orderId: r.order_id, orderCode: orderCode(r.order_prefix, r.org_number), orgName: r.org_name, account: r.account, amountTiyin: Number(r.amount_tiyin), date: r.d,
      })),
      ...adv.rows.map((r) => ({
        id: "a" + r.id, orderId: "", orderCode: "", orgName: r.org_name, account: r.account, amountTiyin: r.kind === "IN" ? Number(r.amount_tiyin) : -Number(r.amount_tiyin), date: r.d,
        advance: r.kind as "IN" | "REFUND", orgId: r.org_id as string,
      })),
    ].sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
    const active = entries.filter((e) => !e.voidedAt);
    const paymentsTiyin = payments.reduce((s, p) => s + p.amountTiyin, 0);
    const otherIncomeTiyin = active.filter((e) => e.kind === "INCOME").reduce((s, e) => s + e.amountTiyin, 0);
    const expenses = active.filter((e) => e.kind === "EXPENSE");
    const byCat = new Map<string, number>();
    for (const e of expenses) byCat.set(e.categoryName ?? "—", (byCat.get(e.categoryName ?? "—") ?? 0) + e.amountTiyin);
    return {
      range,
      accounts: acc.rows.map((r) => ({ code: r.code, name: r.name, balanceTiyin: Number(r.balance), openingTiyin: r.opening != null ? Number(r.opening) : null, hasOpening: r.opening != null })),
      categories: cats.rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name, isActive: r.is_active, used: r.used })),
      entries, payments,
      totals: {
        paymentsTiyin, otherIncomeTiyin, incomeTiyin: paymentsTiyin + otherIncomeTiyin,
        expenseTiyin: expenses.reduce((s, e) => s + e.amountTiyin, 0),
        byCategory: [...byCat.entries()].map(([name, tiyin]) => ({ name, tiyin })).sort((a, b) => b.tiyin - a.tiyin),
      },
    };
  });
}

// ---- actions ----
const som = z.union([z.string(), z.number()]).transform((v, c) => {
  const tiyin = parseSomToTiyin(String(v));
  if (tiyin == null || tiyin <= 0) { c.addIssue({ code: z.ZodIssueCode.custom, message: "Summani to‘g‘ri kiriting" }); return z.NEVER; }
  return tiyin;
});
const account = z.enum(["CASH", "BANK", "CARD"]);
const note = z.string().trim().max(500, "Ko‘pi bilan 500 belgi").optional().transform((s) => (s ? s : null));
const date = ymd.refine((s) => s <= todayYmd(), "Kelajakdagi sana bo‘lmaydi");

export const financeAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("income"), account, categoryId: z.string().uuid("Turini tanlang"), amount: som, date, note }),
  z.object({ action: z.literal("expense"), account, categoryId: z.string().uuid("Turini tanlang"), amount: som, date, note }),
  z.object({ action: z.literal("transfer"), account, toAccount: account, amount: som, date, note }),
  z.object({ action: z.literal("opening"), account, amount: som, date, note }),
  z.object({ action: z.literal("void"), id: z.string().regex(/^\d{1,18}$/), reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
  z.object({ action: z.literal("addCategory"), kind: z.enum(["INCOME", "EXPENSE"]), name: z.string().trim().min(2, "Kamida 2 belgi").max(60) }),
  z.object({ action: z.literal("toggleCategory"), id: z.string().uuid(), isActive: z.boolean() }),
]).superRefine((v, c) => {
  if (v.action === "transfer" && v.account === v.toAccount) c.addIssue({ code: z.ZodIssueCode.custom, message: "Boshqa kassani tanlang", path: ["toAccount"] });
});
export type FinanceAction = z.infer<typeof financeAction>;

export async function applyFinanceAction(ctx: Ctx, a: FinanceAction): Promise<void> {
  staffOnly(ctx);
  const isTest = localTestMode();
  try {
    await withContext(ctx, async (db) => {
      const add = async (kind: string, acc: string, to: string | null, cat: string | null, amount: number, d: string, n: string | null) => {
        const id = (await db.query(
          `insert into finance_entries(kind, account, to_account, category_id, amount_tiyin, entry_date, note, is_test, created_by)
           values ($1,$2,$3,$4,$5,$6::date,$7,$8,$9) returning id`, [kind, acc, to, cat, amount, d, n, isTest, ctx.userId])).rows[0].id;
        await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: `finance.${kind.toLowerCase()}`, entity: "finance_entries", entityId: String(id), details: { account: acc, to_account: to, amount_tiyin: amount } });
      };
      switch (a.action) {
        case "income": case "expense": {
          const c = await db.query("select kind, is_active, name from finance_categories where id = $1", [a.categoryId]);
          if (!c.rowCount || c.rows[0].kind !== a.action.toUpperCase() || !c.rows[0].is_active) throw new FinanceError("invalid", "Turini tanlang");
          // PO 27.11.2026: a salary payment must say whom it was paid to — it goes through «Ish haqi» (salary_payments)
          if (a.action === "expense" && c.rows[0].name === SALARY_CATEGORY) throw new FinanceError("invalid", "Ish haqi to‘lovida kimga to‘langanini tanlang");
          await add(a.action.toUpperCase(), a.account, null, a.categoryId, a.amount, a.date, a.note);
          break;
        }
        case "transfer": await add("TRANSFER", a.account, a.toAccount, null, a.amount, a.date, a.note); break;
        case "opening": await add("OPENING", a.account, null, null, a.amount, a.date, a.note); break;
        case "void": {
          const r = await db.query(
            "update finance_entries set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1 and voided_at is null and is_test = $4 returning id",
            [a.id, ctx.userId, a.reason, isTest]);
          if (!r.rowCount) throw new FinanceError("not_found", "Yozuv topilmadi yoki allaqachon bekor qilingan");
          await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "finance.void", entity: "finance_entries", entityId: a.id, details: { reason: a.reason } });
          break;
        }
        case "addCategory": {
          const id = (await db.query("insert into finance_categories(kind, name) values ($1, $2) returning id", [a.kind, a.name])).rows[0].id;
          await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "finance.category_add", entity: "finance_categories", entityId: id, details: { kind: a.kind, name: a.name } });
          break;
        }
        case "toggleCategory": {
          const r = await db.query("update finance_categories set is_active = $2 where id = $1 returning id", [a.id, a.isActive]);
          if (!r.rowCount) throw new FinanceError("not_found", "Topilmadi");
          await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "finance.category_toggle", entity: "finance_categories", entityId: a.id, details: { is_active: a.isActive } });
          break;
        }
      }
    });
  } catch (e) {
    const code = (e as { code?: string; constraint?: string }).code;
    const constraint = (e as { constraint?: string }).constraint;
    if (code === "23505" && constraint === "finance_entries_one_opening") throw new FinanceError("opening_exists", "Bu kassaning boshlang‘ich qoldig‘i kiritilgan. Xato bo‘lsa, avval uni bekor qiling.");
    if (code === "23505") throw new FinanceError("name_taken", "Bunday nom bor");
    if (code === "23514" && constraint === "finance_entries_not_future") throw new FinanceError("invalid", "Kelajakdagi sana bo‘lmaydi");
    throw e;
  }
}

// ---- report (PO 18.11.2026, 2nd step: «Hisobot») ----
export interface FinPeriod { key: string; paymentsTiyin: number; otherIncomeTiyin: number; incomeTiyin: number; expenseTiyin: number; profitTiyin: number }
export interface FinanceReport {
  range: ReportRange; isTest: boolean; periods: FinPeriod[];
  totals: { paymentsTiyin: number; otherIncomeTiyin: number; incomeTiyin: number; expenseTiyin: number; profitTiyin: number };
  expenseByCategory: { name: string; tiyin: number }[]; incomeByCategory: { name: string; tiyin: number }[];
}

/**
 * Money that came in and went out in the chosen interval, by days / months / years (cash basis: payments by their
 * payment date, entries by their date). Profit = income − expenses. Transfers between boxes and starting balances
 * are not income or expenses. Voided records do not count. Test and real data are never added together.
 */
export async function financeReport(ctx: Ctx, range: ReportRange): Promise<FinanceReport> {
  staffOnly(ctx);
  const isTest = localTestMode();
  const { from, to, group } = range;
  const fmt = group === "day" ? "YYYY-MM-DD" : group === "month" ? "YYYY-MM" : "YYYY";
  return withContext(ctx, async (db) => {
    const rows = (await db.query(
      `with p as (select generate_series(date_trunc($4, $2::date::timestamp), date_trunc($4, $3::date::timestamp), ('1 ' || $4)::interval) as start),
            pay as (select b, sum(s) s from (
                      select date_trunc($4, p.paid_on::timestamp) b, p.amount_tiyin s from payments p join organizations g on g.id = p.org_id
                       where p.voided_at is null and g.is_test = $1 and p.method <> 'ADVANCE' and p.paid_on between $2::date and $3::date
                      union all -- 054: an advance is money in when paid, a refund money out; «from the advance» is not new money
                      select date_trunc($4, v.paid_on::timestamp), case when v.kind = 'IN' then v.amount_tiyin else -v.amount_tiyin end from customer_advances v
                       where v.voided_at is null and v.is_test = $1 and v.kind in ('IN', 'REFUND') and v.paid_on between $2::date and $3::date) x group by 1), -- 056: a CREDIT is no money
            ent as (select date_trunc($4, e.entry_date::timestamp) b,
                           sum(e.amount_tiyin) filter (where e.kind = 'INCOME') inc, sum(e.amount_tiyin) filter (where e.kind = 'EXPENSE') exp
                      from finance_entries e where e.voided_at is null and e.is_test = $1 and e.kind in ('INCOME', 'EXPENSE')
                       and e.entry_date between $2::date and $3::date group by 1)
       select to_char(p.start, '${fmt}') as key, coalesce(pay.s, 0) as pay, coalesce(ent.inc, 0) as inc, coalesce(ent.exp, 0) as exp
         from p left join pay on pay.b = p.start left join ent on ent.b = p.start order by p.start`,
      [isTest, from, to, group])).rows;
    const cats = (await db.query(
      `select c.kind, c.name, sum(e.amount_tiyin) s from finance_entries e join finance_categories c on c.id = e.category_id
        where e.voided_at is null and e.is_test = $1 and e.entry_date between $2::date and $3::date group by c.kind, c.name order by s desc`,
      [isTest, from, to])).rows;
    const periods: FinPeriod[] = rows.map((r) => {
      const paymentsTiyin = Number(r.pay), otherIncomeTiyin = Number(r.inc), expenseTiyin = Number(r.exp);
      return { key: r.key, paymentsTiyin, otherIncomeTiyin, incomeTiyin: paymentsTiyin + otherIncomeTiyin, expenseTiyin, profitTiyin: paymentsTiyin + otherIncomeTiyin - expenseTiyin };
    });
    const sum = (k: keyof Omit<FinPeriod, "key">) => periods.reduce((s, p) => s + p[k], 0);
    return {
      range, isTest, periods,
      totals: { paymentsTiyin: sum("paymentsTiyin"), otherIncomeTiyin: sum("otherIncomeTiyin"), incomeTiyin: sum("incomeTiyin"), expenseTiyin: sum("expenseTiyin"), profitTiyin: sum("profitTiyin") },
      expenseByCategory: cats.filter((c) => c.kind === "EXPENSE").map((c) => ({ name: c.name, tiyin: Number(c.s) })),
      incomeByCategory: cats.filter((c) => c.kind === "INCOME").map((c) => ({ name: c.name, tiyin: Number(c.s) })),
    };
  });
}
