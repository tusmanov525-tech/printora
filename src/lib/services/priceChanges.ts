import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { t } from "@/i18n";
import { bulkNewPrice } from "@/lib/priceBulk";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { todayTashkent } from "@/lib/services/messages";

/**
 * 068 (PO 02.12.2026): «Narxlarni bir yo‘la o‘zgartirish» — many books by a percent at once, rounded. Placed orders keep their
 * prices (each order line has its own snapshot). The latest change can be undone: a book goes back to its old price unless
 * someone has changed it since. Customers can be told once in Telegram.
 */
export interface PriceChange { id: string; pct: number; roundSom: number; books: number; at: string; by: string | null; undoneAt: string | null; notifiedAt: string | null; canUndo: boolean }

export const priceChangeAction = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("apply"),
    pct: z.coerce.number().min(-50, "Ko‘pi bilan −50%").max(100, "Ko‘pi bilan +100%").refine((v) => v !== 0, "Foizni yozing")
      .transform((v) => Math.round(v * 10) / 10),
    round: z.union([z.literal(100), z.literal(500), z.literal(1000)]),
    lines: z.array(z.object({ bookId: z.string().uuid(), oldTiyin: z.number().int().min(0) })).min(1, "Kamida bitta kitobni tanlang").max(2000),
  }),
  z.object({ action: z.literal("undo"), id: z.string().regex(/^\d{1,18}$/) }),
  z.object({ action: z.literal("notify"), id: z.string().regex(/^\d{1,18}$/) }),
]);
export type PriceChangeAction = z.infer<typeof priceChangeAction>;
export class PriceChangeError extends Error {}

export async function listPriceChanges(ctx: Ctx, limit = 5): Promise<PriceChange[]> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  const rows = await withContext(ctx, async (db) => (await db.query(
    `select c.id, c.pct, c.round_tiyin, c.books, c.created_at, u.full_name, c.undone_at, c.notified_at
       from price_changes c left join users u on u.id = c.created_by
      where c.is_test = $1 order by c.id desc limit $2`, [localTestMode(), limit])).rows);
  const latestLive = rows.find((r) => !r.undone_at)?.id;
  return rows.map((r) => ({
    id: String(r.id), pct: Number(r.pct), roundSom: r.round_tiyin / 100, books: r.books, at: new Date(r.created_at).toISOString(), by: r.full_name ?? null,
    undoneAt: r.undone_at ? new Date(r.undone_at).toISOString() : null, notifiedAt: r.notified_at ? new Date(r.notified_at).toISOString() : null,
    canUndo: !r.undone_at && r.id === latestLive && r.id === rows[0]?.id,
  }));
}

export async function applyPriceChange(ctx: Ctx, a: PriceChangeAction): Promise<{ changed?: number; reverted?: number; skipped?: number; customers?: number; failed?: number }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  const isTest = localTestMode();
  if (a.action === "notify") return notify(ctx, a.id, isTest);
  return withContext(ctx, async (db) => {
    // one bulk change at a time
    await db.query("select pg_advisory_xact_lock(hashtextextended('price_bulk', 0))");
    if (a.action === "apply") {
      const lines = [...new Map(a.lines.map((l) => [l.bookId, l])).values()].sort((x, y) => x.bookId.localeCompare(y.bookId));
      const out: { bookId: string; old: number; next: number }[] = [];
      for (const l of lines) {
        // K-13: the same lock as a book edit — an order being placed finishes first
        await db.query("select pg_advisory_xact_lock(hashtextextended('book:' || $1::text, 0))", [l.bookId]);
        const b = (await db.query("select price_tiyin from books where id = $1 and is_test = $2 and is_active for update", [l.bookId, isTest])).rows[0];
        if (!b) throw new PriceChangeError("Kitob topilmadi yoki yashirilgan — sahifani yangilang");
        if (Number(b.price_tiyin) !== l.oldTiyin) throw new PriceChangeError("Bir kitobning narxi hozirgina o‘zgardi — sahifani yangilab, qayta ko‘ring");
        const next = bulkNewPrice(l.oldTiyin, a.pct, a.round);
        if (next !== l.oldTiyin) out.push({ bookId: l.bookId, old: l.oldTiyin, next });
      }
      if (!out.length) throw new PriceChangeError("Yaxlitlashdan keyin hech bir narx o‘zgarmadi");
      const id = String((await db.query("insert into price_changes(pct, round_tiyin, books, is_test, created_by) values ($1, $2, $3, $4, $5) returning id",
        [a.pct, a.round * 100, out.length, isTest, ctx.userId])).rows[0].id);
      for (const o of out) {
        await db.query("insert into price_change_lines(change_id, book_id, old_tiyin, new_tiyin) values ($1, $2, $3, $4)", [id, o.bookId, o.old, o.next]);
        await db.query("update books set price_tiyin = $2, updated_at = now() where id = $1", [o.bookId, o.next]);
        await db.query("insert into book_prices(book_id, price_tiyin, set_by) values ($1, $2, $3)", [o.bookId, o.next, ctx.userId]);
      }
      await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "prices.bulk", entity: "price_changes", entityId: id, details: { pct: a.pct, round_som: a.round, books: out.length } });
      return { changed: out.length };
    }
    // undo: only the latest change, and only books still at its price
    const c = (await db.query("select id, undone_at from price_changes where id = $1 and is_test = $2 for update", [a.id, isTest])).rows[0];
    if (!c) throw new PriceChangeError("Topilmadi");
    if (c.undone_at) throw new PriceChangeError("Bu o‘zgarish allaqachon ortga qaytarilgan");
    const latest = (await db.query("select max(id) as id from price_changes where is_test = $1", [isTest])).rows[0].id;
    if (String(latest) !== a.id) throw new PriceChangeError("Faqat eng oxirgi o‘zgarishni ortga qaytarish mumkin");
    const lines = (await db.query("select book_id, old_tiyin, new_tiyin from price_change_lines where change_id = $1 order by book_id", [a.id])).rows;
    let reverted = 0, skipped = 0;
    for (const l of lines) {
      await db.query("select pg_advisory_xact_lock(hashtextextended('book:' || $1::text, 0))", [l.book_id]);
      const b = (await db.query("select price_tiyin from books where id = $1 for update", [l.book_id])).rows[0];
      if (!b || Number(b.price_tiyin) !== Number(l.new_tiyin)) { skipped++; continue; }
      await db.query("update books set price_tiyin = $2, updated_at = now() where id = $1", [l.book_id, l.old_tiyin]);
      await db.query("insert into book_prices(book_id, price_tiyin, set_by) values ($1, $2, $3)", [l.book_id, l.old_tiyin, ctx.userId]);
      reverted++;
    }
    await db.query("update price_changes set undone_at = now(), undone_by = $2 where id = $1", [a.id, ctx.userId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "prices.bulk_undo", entity: "price_changes", entityId: a.id, details: { reverted, skipped } });
    return { reverted, skipped };
  });
}

async function notify(ctx: Ctx, id: string, isTest: boolean): Promise<{ customers: number; failed: number }> {
  return withContext(ctx, async (db) => {
    const c = (await db.query("select id, books, undone_at, notified_at, created_at from price_changes where id = $1 and is_test = $2 for update", [id, isTest])).rows[0];
    if (!c) throw new PriceChangeError("Topilmadi");
    if (c.undone_at) throw new PriceChangeError("Ortga qaytarilgan o‘zgarish haqida xabar yuborilmaydi");
    if (c.notified_at) throw new PriceChangeError("Mijozlarga allaqachon xabar berilgan");
    if (!telegramConfigured()) throw new PriceChangeError("Telegram ulanmagan");
    // customers who see at least one of the changed books (063: a brand's book — only its branches)
    const orgs = (await db.query(
      `select g.id, array(select distinct l.chat_id::text from telegram_links l where l.org_id = g.id) as chats
         from organizations g
        where g.is_test = $2 and g.status = 'ACTIVE' and exists (select 1 from telegram_links l where l.org_id = g.id)
          and exists (select 1 from price_change_lines x join books b on b.id = x.book_id where x.change_id = $1 and book_visible_to(b.org_id, g.id))`,
      [id, isTest])).rows as { id: string; chats: string[] }[];
    const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    const text = [t("bulk.tgTitle"), t("bulk.tgBody"), `${base}/pricelist`].join("\n");
    let customers = 0, failed = 0;
    for (const o of orgs) {
      let ok = false;
      for (const chat of o.chats) if (await sendMessage(chat, text)) ok = true; else failed++;
      if (ok) customers++;
    }
    await db.query("update price_changes set notified_at = now(), notified_by = $2 where id = $1", [id, ctx.userId]);
    await db.query("insert into telegram_broadcasts(kind, body, run_date, recipients, failed, created_by) values ('MANUAL', $1, $2, $3, $4, $5)",
      [t("bulk.history", { n: c.books }), todayTashkent(), customers, failed, ctx.userId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "prices.bulk_notify", entity: "price_changes", entityId: id, details: { customers, failed } });
    return { customers, failed };
  });
}
