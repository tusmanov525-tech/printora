import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { parseSomToTiyin } from "@/lib/money";
import { monthEnd } from "@/lib/services/salesReport";

/**
 * 065 (PO 02.12.2026): «Xarajat rejasi» — a monthly limit for each expense type; how much of it «Chiqim» has spent this month;
 * 80% → a warning in «Bugungi ishlar» and the Owner's report, above 100% → red. For the month going on, the pace to its end.
 */
export const WARN_PCT = 80;
export type BudgetLevel = "NONE" | "OK" | "WARN" | "OVER";
export interface BudgetRow { categoryId: string; name: string; isActive: boolean; limitTiyin: number; spentTiyin: number; pct: number | null; level: BudgetLevel; forecastTiyin: number | null }
export interface Budget { month: string; current: boolean; rows: BudgetRow[]; totals: { limitTiyin: number; spentTiyin: number } }

export const budgetInput = z.object({
  categoryId: z.string().uuid(),
  limit: z.union([z.string(), z.number()]).transform((v, c) => {
    const s = String(v).trim();
    if (s === "" || s === "0") return 0;
    const x = parseSomToTiyin(s);
    if (x == null || x < 0) { c.addIssue({ code: "custom", message: "Summani so‘mda yozing (0 — reja yo‘q)" }); return z.NEVER; }
    return x;
  }),
});
export const monthParam = (m: string | undefined, today: string) => (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) && m <= today.slice(0, 7) ? m : today.slice(0, 7));

export const levelOf = (limit: number, spent: number): BudgetLevel =>
  limit <= 0 ? "NONE" : spent > limit ? "OVER" : spent * 100 >= limit * WARN_PCT ? "WARN" : "OK";

export async function getBudget(ctx: Ctx, month: string, today: string): Promise<Budget> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  const [y, m] = month.split("-").map(Number);
  const from = `${month}-01`, to = monthEnd(y, m);
  const current = today.slice(0, 7) === month;
  const rows = await withContext(ctx, async (db) => (await db.query(
    `select c.id, c.name, c.is_active, coalesce(b.limit_tiyin, 0) as lim,
            coalesce((select sum(e.amount_tiyin) from finance_entries e where e.category_id = c.id and e.kind = 'EXPENSE' and e.voided_at is null
                       and e.is_test = $1 and e.entry_date between $2::date and $3::date), 0) as spent
       from finance_categories c left join finance_budgets b on b.category_id = c.id
      where c.kind = 'EXPENSE' order by c.is_active desc, c.name`, [localTestMode(), from, to])).rows);
  const day = current ? Number(today.slice(8, 10)) : 0, days = Number(to.slice(8, 10));
  const out = rows.map((r): BudgetRow => {
    const limit = Number(r.lim), spent = Number(r.spent);
    return { categoryId: r.id, name: r.name, isActive: r.is_active, limitTiyin: limit, spentTiyin: spent,
      pct: limit > 0 ? Math.round((spent / limit) * 100) : null, level: levelOf(limit, spent),
      // at this pace by the end of the month (only the month going on, from its 3rd day)
      forecastTiyin: current && day >= 3 && spent > 0 ? Math.round((spent / day) * days / 100) * 100 : null };
  }).filter((r) => r.isActive || r.limitTiyin > 0 || r.spentTiyin > 0);
  return { month, current, rows: out, totals: { limitTiyin: out.reduce((s, r) => s + r.limitTiyin, 0), spentTiyin: out.filter((r) => r.limitTiyin > 0).reduce((s, r) => s + r.spentTiyin, 0) } };
}

/** the types at 80% and above this month — for «Bugungi ishlar» and the Owner's report (percent only, no sums) */
export async function budgetAlerts(ctx: Ctx, today: string): Promise<{ name: string; pct: number; level: "WARN" | "OVER" }[]> {
  const b = await getBudget(ctx, today.slice(0, 7), today);
  return b.rows.filter((r) => r.level === "WARN" || r.level === "OVER").sort((a, c) => (c.pct ?? 0) - (a.pct ?? 0))
    .map((r) => ({ name: r.name, pct: r.pct ?? 0, level: r.level as "WARN" | "OVER" }));
}

export async function saveBudget(ctx: Ctx, a: z.infer<typeof budgetInput>): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  await withContext(ctx, async (db) => {
    const c = (await db.query("select kind from finance_categories where id = $1", [a.categoryId])).rows[0];
    if (!c || c.kind !== "EXPENSE") throw new Error("Chiqim turi topilmadi");
    const old = (await db.query("select limit_tiyin from finance_budgets where category_id = $1", [a.categoryId])).rows[0];
    await db.query(
      `insert into finance_budgets(category_id, limit_tiyin, updated_by) values ($1, $2, $3)
       on conflict (category_id) do update set limit_tiyin = excluded.limit_tiyin, updated_by = excluded.updated_by, updated_at = now()`, [a.categoryId, a.limit, ctx.userId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "finance.budget", entity: "finance_budgets", entityId: a.categoryId,
      details: { old_tiyin: old ? Number(old.limit_tiyin) : null, new_tiyin: a.limit } });
  });
}
