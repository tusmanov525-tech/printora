import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { parseSomToTiyin } from "@/lib/money";
import { DEBT_STATUSES } from "@/lib/services/payments";
import { monthEnd } from "@/lib/services/salesReport";

/**
 * 069 (PO 02.12.2026): «Savdo rejasi» — a target for the month; sold so far (confirmed orders by the day they were placed,
 * the same as «Hisobotlar»), how much a day is still needed, the pace to the month's end, last month to the same day.
 */
const TZ = "Asia/Tashkent";
export interface SalesPlan {
  month: string; targetTiyin: number | null; soldTiyin: number; pct: number | null;
  day: number; days: number; daysLeft: number;
  needPerDayTiyin: number | null; forecastTiyin: number | null;
  prevSameDayTiyin: number; prevTotalTiyin: number;
  nextMonth: string; nextTargetTiyin: number | null;
  history: { month: string; targetTiyin: number; soldTiyin: number; pct: number }[];
}

export const targetInput = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Oy noto‘g‘ri"),
  target: z.union([z.string(), z.number()]).transform((v, c) => {
    const s = String(v).replace(/\s/g, "");
    if (s === "" || s === "0") return 0;
    const x = parseSomToTiyin(s);
    if (x == null || x < 0) { c.addIssue({ code: "custom", message: "Summani so‘mda yozing (0 — reja yo‘q)" }); return z.NEVER; }
    return x;
  }),
});

const first = (ym: string) => `${ym}-01`;
const shift = (ym: string, k: number) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + k, 1)).toISOString().slice(0, 7);
const lastDay = (ym: string) => monthEnd(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)));

export async function getSalesPlan(ctx: Ctx, today: string): Promise<SalesPlan> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  const isTest = localTestMode();
  const month = today.slice(0, 7), prev = shift(month, -1), next = shift(month, 1);
  const day = Number(today.slice(8, 10)), days = Number(lastDay(month).slice(8, 10));
  const prevDays = Number(lastDay(prev).slice(8, 10));
  return withContext(ctx, async (db) => {
    const sold = async (from: string, to: string) => Number((await db.query(
      `select coalesce(sum(o.total_tiyin), 0) as s from orders o join organizations g on g.id = o.org_id
        where g.is_test = $1 and o.status = any($4::text[]) and (o.created_at at time zone '${TZ}')::date between $2::date and $3::date`,
      [isTest, from, to, DEBT_STATUSES])).rows[0].s);
    const targets = new Map((await db.query(
      "select to_char(month, 'YYYY-MM') as m, target_tiyin from sales_targets where month >= $1::date and month <= $2::date and target_tiyin > 0",
      [first(shift(month, -6)), first(next)])).rows.map((r) => [r.m as string, Number(r.target_tiyin)]));
    const soldNow = await sold(first(month), today);
    const target = targets.get(month) ?? null;
    const daysLeft = days - day + 1;   // today counts: its sales are still coming
    const history = [];
    for (let k = 1; k <= 6; k++) {
      const m = shift(month, -k), tg = targets.get(m);
      if (!tg) continue;
      const s = await sold(first(m), lastDay(m));
      history.push({ month: m, targetTiyin: tg, soldTiyin: s, pct: Math.round((s / tg) * 100) });
    }
    return {
      month, targetTiyin: target, soldTiyin: soldNow, pct: target ? Math.round((soldNow / target) * 100) : null,
      day, days, daysLeft,
      needPerDayTiyin: target ? Math.ceil(Math.max(0, target - soldNow) / daysLeft / 10_000) * 10_000 : null,
      // the pace so far to the month's end — from its 3rd day, like the expense budget
      forecastTiyin: day >= 3 ? Math.round((soldNow / day) * days / 100) * 100 : null,
      prevSameDayTiyin: await sold(first(prev), `${prev}-${String(Math.min(day, prevDays)).padStart(2, "0")}`),
      prevTotalTiyin: await sold(first(prev), lastDay(prev)),
      nextMonth: next, nextTargetTiyin: targets.get(next) ?? null,
      history,
    };
  });
}

/** this month or the next only — a past month's target stays as it was */
export async function saveTarget(ctx: Ctx, a: z.infer<typeof targetInput>, today: string): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  const month = today.slice(0, 7);
  if (a.month !== month && a.month !== shift(month, 1)) throw new Error("Faqat shu oy yoki keyingi oy uchun");
  await withContext(ctx, async (db) => {
    const old = (await db.query("select target_tiyin from sales_targets where month = $1::date", [first(a.month)])).rows[0];
    await db.query(
      `insert into sales_targets(month, target_tiyin, updated_by) values ($1::date, $2, $3)
       on conflict (month) do update set target_tiyin = excluded.target_tiyin, updated_by = excluded.updated_by, updated_at = now()`,
      [first(a.month), a.target, ctx.userId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "sales.target", entity: "sales_targets", entityId: a.month,
      details: { old_tiyin: old ? Number(old.target_tiyin) : null, new_tiyin: a.target } });
  });
}
