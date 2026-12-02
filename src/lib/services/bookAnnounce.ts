import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { formatUZS } from "@/lib/money";
import { priceList } from "@/lib/services/priceList";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { todayTashkent } from "@/lib/services/messages";
import { t } from "@/i18n";

/**
 * 062 (PO 02.12.2026): a new book → tell the customers in Telegram — those who took books of the same subject, or everyone —
 * with their own price (their discount) and a link to the book. A customer hears about a book once.
 */
export interface Audience { similar: number; all: number; sent: number; subject: string; isPrivate: boolean }
export const announceInput = z.object({ bookId: z.string().uuid(), scope: z.enum(["similar", "all"]) });

async function candidates(ctx: Ctx, bookId: string) {
  return withContext(ctx, async (db) => {
    const b = (await db.query("select id, title, subject, level, pages, org_id, is_active, is_test from books where id = $1", [bookId])).rows[0];
    if (!b || b.is_test !== localTestMode()) return null;
    const orgs = (await db.query(
      `select g.id, g.name,
              exists (select 1 from orders o join order_items i on i.order_id = o.id join books x on x.id = i.book_id
                       where o.org_id = g.id and o.status <> 'CANCELLED' and x.subject = $2) as similar,
              exists (select 1 from book_announcements a where a.book_id = $1 and a.org_id = g.id) as sent,
              array(select distinct l.chat_id::text from telegram_links l where l.org_id = g.id) as chats
         from organizations g
        where g.is_test = $3 and g.status = 'ACTIVE' and book_visible_to($4::uuid, g.id)
          and exists (select 1 from telegram_links l where l.org_id = g.id)`, [bookId, b.subject, b.is_test, b.org_id])).rows as { id: string; name: string; similar: boolean; sent: boolean; chats: string[] }[];
    return { book: b, orgs };
  });
}

export async function bookAudience(ctx: Ctx, bookId: string): Promise<Audience | null> {
  if (ctx.zone !== "internal") return null;
  const c = await candidates(ctx, bookId);
  if (!c) return null;
  const left = c.orgs.filter((o) => !o.sent);
  return { similar: left.filter((o) => o.similar).length, all: left.length, sent: c.orgs.filter((o) => o.sent).length, subject: c.book.subject, isPrivate: !!c.book.org_id };
}

export async function announceBook(ctx: Ctx, a: z.infer<typeof announceInput>): Promise<{ customers: number; failed: number }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  if (!telegramConfigured()) return { customers: 0, failed: 0 };
  // review 02.12.2026: one announcement of a book at a time — a second click waits and then finds the customers already told
  return withContext(ctx, async (lock) => {
  await lock.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", ["book_announce:" + a.bookId]);
  const c = await candidates(ctx, a.bookId);
  if (!c || !c.book.is_active) throw new Error("Kitob topilmadi yoki yashirilgan");
  const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const title = String(c.book.title).replace(/\s*\(TEST\)$/, "");
  let customers = 0, failed = 0;
  for (const o of c.orgs.filter((x) => !x.sent && (a.scope === "all" || x.similar))) {
    const pl = await priceList(ctx, o.id);
    const row = pl.rows.find((r) => r.bookId === a.bookId);
    const prices = row ? pl.formats.filter((f) => row.prices[f.code] != null).map((f) => `${f.code} — ${formatUZS(row.prices[f.code]!)}`).join(", ") : "";
    const text = [t("ann.tgTitle", { title }), [c.book.level, c.book.pages ? t("ann.pages", { n: c.book.pages }) : null].filter(Boolean).join(" · "),
      ...(prices ? [t("ann.price", { prices })] : []), t("ann.link"), `${base}/workspace/catalog/${a.bookId}`].filter(Boolean).join("\n");
    let ok = false;
    for (const chat of o.chats) if (await sendMessage(chat, text)) ok = true; else failed++;
    if (ok) {
      customers++;
      await withContext(ctx, (db) => db.query("insert into book_announcements(book_id, org_id, sent_by, is_test) values ($1, $2, $3, $4) on conflict do nothing", [a.bookId, o.id, ctx.userId, c.book.is_test]));
    }
  }
  await withContext(ctx, async (db) => {
    // it shows in «Xabarlar → Yuborilganlar» like a message sent by hand
    await db.query("insert into telegram_broadcasts(kind, body, run_date, recipients, failed, created_by) values ('MANUAL', $1, $2, $3, $4, $5)",
      [t("ann.history", { title }), todayTashkent(), customers, failed, ctx.userId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "book.announce", entity: "book", entityId: a.bookId, details: { scope: a.scope, customers, failed } });
  });
  return { customers, failed };
  });
}
