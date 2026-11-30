import { withContext, type Ctx } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";

/**
 * PO 30.11.2026: «Prays-list» — every book a customer can order, by subject, with its price in each active format (the
 * format's default paper, its cover) — the same rule as the cart and placing an order; with a customer chosen, its own
 * discount (044) the same way as on its orders. Read-only.
 */
export interface PriceListFormat { id: string; code: string; paperName: string | null }
export interface PriceListRow { bookId: string; title: string; subject: string; level: string | null; pages: number | null; prices: Record<string, number | null>; own: boolean }
export interface PriceList { org: { id: string; name: string; discountPct: number } | null; formats: PriceListFormat[]; rows: PriceListRow[]; date: string }

export async function priceList(ctx: Ctx, orgId: string | null): Promise<PriceList> {
  if (ctx.zone === "workspace" && ctx.orgId !== orgId) orgId = ctx.orgId ?? null;
  const isTest = ctx.zone === "internal" ? localTestMode() : null;
  return withContext(ctx, async (db) => {
    const org = orgId ? (await db.query("select id, name, discount_pct, is_test from organizations where id = $1", [orgId])).rows[0] ?? null : null;
    const test = org ? org.is_test : isTest ?? false;
    const formats = (await db.query(
      `select f.id, f.code, f.price_pct, f.is_default,
              (select p.price_tiyin from price_item_prices p where p.item_id = f.cover_item_id and p.valid_from <= (now() at time zone 'Asia/Tashkent')::date order by p.valid_from desc limit 1) as cover
         from book_formats f where f.is_active order by f.sort, f.code`)).rows;
    const papers = (await db.query("select id, name, surcharge_per_page_tiyin, is_default, format_id from paper_types where is_active")).rows;
    const books = (await db.query(
      `select id, regexp_replace(title, '\\s*\\(TEST\\)$', '') as title, subject, level, pages, price_tiyin, paper_type_id, org_id
         from books where is_active and is_test = $1 and (org_id is null or org_id = $2) order by subject, level nulls last, title`, [test, orgId])).rows;
    const disc = org ? Number(org.discount_pct ?? 0) : 0;
    const defPaper = (fid: string) => papers.find((p) => p.format_id === fid && p.is_default) ?? papers.find((p) => p.format_id === fid) ?? null;
    const fmts = formats.filter((f) => defPaper(f.id)); // a format without a paper cannot be ordered
    const rows = books.map((b): PriceListRow => {
      const prices: Record<string, number | null> = {};
      for (const f of fmts) {
        // the book's own paper when it belongs to this format, else the format's default (same as the order)
        const own = papers.find((p) => p.id === b.paper_type_id && p.format_id === f.id);
        const paper = own ?? defPaper(f.id);
        const list = Math.round((Number(b.price_tiyin) * Number(f.price_pct)) / 100 / 100) * 100
          + (paper && b.pages ? Number(paper.surcharge_per_page_tiyin) * Number(b.pages) : 0) + (f.cover != null ? Number(f.cover) : 0);
        prices[f.code] = disc > 0 ? Math.round((list * (100 - disc)) / 100 / 100) * 100 : list;
      }
      return { bookId: b.id, title: b.title, subject: b.subject, level: b.level ?? null, pages: b.pages ?? null, prices, own: !!b.org_id };
    });
    return {
      org: org ? { id: org.id, name: String(org.name).replace(/\s*\(TEST\)$/, ""), discountPct: disc } : null,
      formats: fmts.map((f) => ({ id: f.id, code: f.code, paperName: defPaper(f.id)?.name ?? null })),
      rows, date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date()),
    };
  });
}
