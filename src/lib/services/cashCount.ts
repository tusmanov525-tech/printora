import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { formatUZS, parseSomToTiyin } from "@/lib/money";
import { getFinance, todayYmd } from "@/lib/services/finance";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { t } from "@/i18n";

/**
 * 046 (PO 30.11.2026): «Kassani yopish» — the cash in the box is counted, compared with what «Naqd pul» should hold;
 * a difference needs a reason and the Owner gets a Telegram message. Rows are never changed; a re-count is a new row.
 */
export class CashCountError extends Error { constructor(public code: "forbidden" | "invalid", message: string) { super(message); } }
export interface CashCount { id: string; date: string; countedTiyin: number; expectedTiyin: number; diffTiyin: number; note: string | null; by: string | null; at: string }

export const cashCountInput = z.object({
  counted: z.union([z.string(), z.number()]).transform((v, c) => {
    const s = String(v).trim();
    const x = /^0+([.,]0{1,2})?$/.test(s.replace(/\s/g, "")) ? 0 : parseSomToTiyin(s);
    if (x == null) { c.addIssue({ code: "custom", message: "Sanalgan summani so‘mda yozing, masalan 1 250 000" }); return z.NEVER; }
    return x;
  }),
  note: z.string().trim().max(500, "Ko‘pi bilan 500 belgi").optional().transform((s) => (s ? s : null)),
});

/** what the «Naqd pul» box should hold now */
export async function expectedCash(ctx: Ctx): Promise<number> {
  const today = todayYmd();
  const f = await getFinance(ctx, { from: today, to: today }, 1);
  return f.accounts.find((a) => a.code === "CASH")?.balanceTiyin ?? 0;
}

export async function recordCashCount(ctx: Ctx, a: z.infer<typeof cashCountInput>): Promise<CashCount> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new CashCountError("forbidden", "Faqat PRINTORA xodimi");
  const expected = await expectedCash(ctx);
  const diff = a.counted - expected;
  if (diff !== 0 && (a.note ?? "").length < 3) throw new CashCountError("invalid", `Farq bor (${diff > 0 ? "+" : "−"}${formatUZS(Math.abs(diff))}) — sababini yozing`);
  const today = todayYmd();
  const row = await withContext(ctx, async (db) => {
    const r = (await db.query(
      `insert into cash_counts(count_date, counted_tiyin, expected_tiyin, note, is_test, created_by) values ($1::date, $2, $3, $4, $5, $6)
       returning id, created_at`, [today, a.counted, expected, a.note, localTestMode(), ctx.userId])).rows[0];
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "cash.count", entity: "cash_counts", entityId: String(r.id),
      details: { counted_tiyin: a.counted, expected_tiyin: expected, diff_tiyin: diff } });
    const by = (await db.query("select full_name from users where id = $1", [ctx.userId])).rows[0]?.full_name ?? null;
    return { id: String(r.id), date: today, countedTiyin: a.counted, expectedTiyin: expected, diffTiyin: diff, note: a.note, by, at: new Date(r.created_at).toISOString() };
  });
  if (diff !== 0 && telegramConfigured()) {
    try {
      const chats = await withContext(ctx, async (db) => (await db.query("select chat_id from cash_count_owner_chats()")).rows.map((r) => String(r.chat_id)));
      const text = t(diff < 0 ? "cash.tgShort" : "cash.tgOver", { sum: formatUZS(Math.abs(diff)), counted: formatUZS(a.counted), expected: formatUZS(expected), by: row.by ?? "", note: a.note ?? "" });
      await Promise.all([...new Set(chats)].map((c) => sendMessage(c, text)));
    } catch (e) { console.warn("cash count notify failed:", (e as Error).message); }
  }
  return row;
}

export async function listCashCounts(ctx: Ctx, limit = 30): Promise<CashCount[]> {
  if (ctx.zone !== "internal") return [];
  return withContext(ctx, async (db) => (await db.query(
    `select c.id, to_char(c.count_date, 'YYYY-MM-DD') as d, c.counted_tiyin, c.expected_tiyin, c.note, u.full_name, c.created_at
       from cash_counts c left join users u on u.id = c.created_by where c.is_test = $1 order by c.id desc limit $2`, [localTestMode(), limit])).rows.map((r) => ({
    id: String(r.id), date: r.d, countedTiyin: Number(r.counted_tiyin), expectedTiyin: Number(r.expected_tiyin), diffTiyin: Number(r.counted_tiyin) - Number(r.expected_tiyin),
    note: r.note ?? null, by: r.full_name ?? null, at: new Date(r.created_at).toISOString() })));
}

/** the day's result for the evening report: the last count of that day */
export async function dayCashCount(ctx: Ctx, date: string): Promise<{ diffTiyin: number } | null> {
  if (ctx.zone !== "internal") return null;
  const r = await withContext(ctx, async (db) => (await db.query(
    "select counted_tiyin - expected_tiyin as d from cash_counts where is_test = $1 and count_date = $2::date order by id desc limit 1", [localTestMode(), date])).rows[0]);
  return r ? { diffTiyin: Number(r.d) } : null;
}
