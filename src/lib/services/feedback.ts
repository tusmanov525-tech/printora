import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { t } from "@/i18n";

/**
 * PO 30.11.2026 (043): after delivery the customer rates the order 1–5 (Telegram buttons or the order page) and may
 * write a comment. A rating of 1–2 goes to PRINTORA's Telegram at once.
 */
export const LOW_RATING = 2;
export const feedbackInput = z.object({
  rating: z.coerce.number().int().min(1, "Bahoni tanlang").max(5, "Bahoni tanlang"),
  comment: z.string().trim().max(1000).optional().transform((x) => x || null),
});
export interface Feedback { rating: number; comment: string | null; via: "SITE" | "TELEGRAM"; createdAt: string; updatedAt: string }

const toFeedback = (r: Record<string, unknown> | undefined): Feedback | null => r ? ({
  rating: Number(r.rating), comment: (r.comment as string) ?? null, via: r.via as Feedback["via"],
  createdAt: new Date(r.created_at as Date).toISOString(), updatedAt: new Date(r.updated_at as Date).toISOString() }) : null;

export async function getFeedback(ctx: Ctx, orderId: string): Promise<Feedback | null> {
  return withContext(ctx, async (db) => toFeedback((await db.query("select * from order_feedback where order_id = $1", [orderId])).rows[0]));
}

/** the customer (site) rates or changes the rating / adds a comment */
export async function saveFeedback(ctx: Ctx, orderId: string, a: z.infer<typeof feedbackInput>): Promise<void> {
  if (ctx.zone !== "workspace" || !ctx.orgId || !ctx.userId) throw new Error("customers only");
  const before = await withContext(ctx, async (db) => {
    const prev = (await db.query("select rating from order_feedback where order_id = $1", [orderId])).rows[0];
    await db.query(
      `insert into order_feedback(order_id, org_id, rating, comment, via, user_id, is_test) values ($1, $2, $3, $4, 'SITE', $5, $6)
       on conflict (order_id) do update set rating = excluded.rating, comment = excluded.comment, via = 'SITE', user_id = excluded.user_id, updated_at = now()`,
      [orderId, ctx.orgId, a.rating, a.comment, ctx.userId, localTestMode()]);
    return prev ? Number(prev.rating) : null;
  });
  if (a.rating <= LOW_RATING && (before == null || before > LOW_RATING || a.comment)) await tellStaffLow(orderId, a.rating, a.comment);
}

/** a Telegram «★» button; answers what to tell the customer */
export async function rateFromTelegram(chatId: number, orderId: string, rating: number): Promise<"ok" | "denied" | "not_delivered"> {
  const r = await withContext({ zone: "auth" }, async (db) => (await db.query("select feedback_from_telegram($1, $2, $3) as r", [chatId, orderId, rating])).rows[0].r);
  if (r === "ok" && rating <= LOW_RATING) await tellStaffLow(orderId, rating, null);
  return r;
}

async function tellStaffLow(orderId: string, rating: number, comment: string | null): Promise<void> {
  if (!telegramConfigured()) return;
  try {
    const { chats, o } = await withContext({ zone: "auth" }, async (db) => ({
      chats: (await db.query("select feedback_staff_chats() as c")).rows.map((x) => String(x.c)),
      // only a low rating's order number and customer (043: feedback_notice)
      o: (await db.query("select order_prefix, org_number, org_name as name from feedback_notice($1)", [orderId])).rows[0] ?? null,
    }));
    const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    const text = t("feedback.tgLow", { stars: "★".repeat(rating) + "☆".repeat(5 - rating), code: o ? orderCode(o.order_prefix, o.org_number) : "", org: o?.name ?? "",
      comment: comment ? `\n«${comment}»` : "", url: `${base}/internal/orders/${orderId}` });
    await Promise.all(chats.map((c) => sendMessage(c, text)));
  } catch (e) { console.warn("low rating notify failed:", (e as Error).message); }
}

/** «Hisobotlar → Baholar» */
export interface FeedbackReport {
  count: number; average: number | null; byRating: Record<1 | 2 | 3 | 4 | 5, number>;
  rows: { orderId: string; code: string; org: string; rating: number; comment: string | null; date: string }[];
}
export async function feedbackReport(ctx: Ctx, range: { from: string; to: string }): Promise<FeedbackReport> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  const rows = await withContext(ctx, async (db) => (await db.query(
    `select f.order_id, f.rating, f.comment, to_char(f.updated_at at time zone 'Asia/Tashkent', 'YYYY-MM-DD') as d, g.order_prefix, o.org_number, g.name
       from order_feedback f join orders o on o.id = f.order_id join organizations g on g.id = o.org_id
      where f.is_test = $1 and (f.updated_at at time zone 'Asia/Tashkent')::date between $2::date and $3::date
      order by f.rating, f.updated_at desc limit 500`, [localTestMode(), range.from, range.to])).rows);
  const byRating = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as FeedbackReport["byRating"];
  for (const r of rows) byRating[r.rating as 1 | 2 | 3 | 4 | 5]++;
  return {
    count: rows.length, byRating,
    average: rows.length ? Math.round((rows.reduce((s, r) => s + r.rating, 0) / rows.length) * 10) / 10 : null,
    rows: rows.map((r) => ({ orderId: r.order_id, code: orderCode(r.order_prefix, r.org_number), org: r.name, rating: r.rating, comment: r.comment ?? null, date: r.d })),
  };
}
