import { z } from "zod";
import type { PoolClient } from "pg";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { MAX_PRICE_TIYIN, parseSomToTiyin } from "@/lib/money";
import { localTestMode } from "@/lib/testMode";

export interface Book {
  id: string;
  title: string;
  subject: string;
  level: string | null;
  description: string | null;
  pages: number | null;
  /** 026: recommended paper (null = the default) */
  paperTypeId: string | null;
  priceTiyin: number;
  isActive: boolean;
  isTest: boolean;
  createdAt: Date;
  /** PO 13.11.2026: null = PRINTORA catalogue (everyone); set = this organisation's private book. */
  orgId: string | null;
  ownerName: string | null;
  /** 063: the owner's brand — all its branches see the book */
  brandName: string | null;
  brandBranches: number;
}

const map = (r: Record<string, unknown>): Book => ({
  id: r.id as string,
  title: r.title as string,
  subject: r.subject as string,
  level: (r.level as string) ?? null,
  description: (r.description as string) ?? null,
  pages: (r.pages as number) ?? null,
  paperTypeId: (r.paper_type_id as string) ?? null,
  priceTiyin: Number(r.price_tiyin),
  isActive: r.is_active as boolean,
  isTest: r.is_test as boolean,
  createdAt: r.created_at as Date,
  orgId: (r.org_id as string) ?? null,
  ownerName: (r.owner_name as string) ?? null,
  brandName: (r.brand_name as string) ?? null,
  brandBranches: Number(r.brand_branches ?? 0),
});

/** One catalogue book for the customer (active only). */
export async function getCatalogBook(ctx: Ctx, id: string): Promise<Book | null> {
  return withContext(ctx, async (db) => {
    const r = await db.query("select * from books where id = $1 and is_active", [id]);
    return r.rowCount ? map(r.rows[0]) : null;
  });
}

/** Books this customer orders most (own orders only — RLS limits order_items to the active organisation). */
export async function customerTopBookIds(ctx: Ctx, limit = 6): Promise<string[]> {
  return withContext(ctx, async (db) => (await db.query(
    `select i.book_id from order_items i join orders o on o.id = i.order_id
      where o.status <> 'CANCELLED' group by i.book_id order by sum(i.quantity) desc limit $1`, [limit],
  )).rows.map((r) => r.book_id as string));
}

/** Catalogue for customers: active books only. */
export async function listCatalog(ctx: Ctx, filter: { q?: string; subject?: string }) {
  return withContext(ctx, async (db) => {
    const q = (filter.q ?? "").trim().slice(0, 100);
    const r = await db.query(
      `select * from books where is_active
         and ($1 = '' or title ilike '%' || $1 || '%' or subject ilike '%' || $1 || '%')
         and ($2 = '' or subject = $2)
       order by subject, title`,
      [q, filter.subject ?? ""],
    );
    const subjects = await db.query("select distinct subject from books where is_active order by subject");
    return { books: r.rows.map(map), subjects: subjects.rows.map((x) => x.subject as string) };
  });
}

export async function listAllBooks(ctx: Ctx) {
  return withContext(ctx, async (db) => (await db.query(
    "select b.*, g.name as owner_name, br.name as brand_name, (select count(*) from organizations s where s.brand_id = g.brand_id)::int as brand_branches from books b left join organizations g on g.id = b.org_id left join brands br on br.id = g.brand_id order by b.is_active desc, (b.org_id is not null), b.subject, b.title")).rows.map(map));
}

export async function getBook(ctx: Ctx, id: string) {
  return withContext(ctx, async (db) => {
    const r = await db.query("select * from books where id = $1", [id]);
    if (!r.rowCount) return null;
    const prices = await db.query(
      `select p.price_tiyin, p.valid_from, u.full_name from book_prices p left join users u on u.id = p.set_by
        where p.book_id = $1 order by p.valid_from desc`,
      [id],
    );
    return {
      book: map(r.rows[0]),
      priceHistory: prices.rows.map((p) => ({ priceTiyin: Number(p.price_tiyin), validFrom: p.valid_from as Date, setBy: (p.full_name as string) ?? null })),
    };
  });
}

const price = z.string().transform((s, ctx) => {
  const t = parseSomToTiyin(s);
  if (t === null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Narx noto‘g‘ri (masalan: 35000)" });
    return z.NEVER;
  }
  if (t > MAX_PRICE_TIYIN) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Narx juda katta (ko‘pi bilan 100 000 000 so‘m)" });
    return z.NEVER;
  }
  return t;
});
const optText = (max: number) => z.string().trim().max(max).optional().transform((s) => (s ? s : null));

export const bookInput = z.object({
  title: z.string().trim().min(2, "Kamida 2 belgi").max(200),
  subject: z.string().trim().min(2, "Kamida 2 belgi").max(80),
  level: optText(40),
  description: optText(2000),
  pages: z.union([z.literal(""), z.coerce.number().int().min(1).max(2000)]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  price,
  isActive: z.boolean().default(true),
  /** PO 13.11.2026: owner organisation for a private book; empty = PRINTORA catalogue (everyone). */
  orgId: z.union([z.literal(""), z.string().uuid()]).optional().nullable().transform((v) => (v ? v : null)),
  /** 026 (PO 19.11.2026): recommended paper; "" = the default paper; not sent = unchanged */
  paperTypeId: z.union([z.literal(""), z.string().uuid()]).optional().transform((v) => (v === undefined ? undefined : v || null)),
});
export type BookInput = z.infer<typeof bookInput>;

/** The owner organisation is not active / does not exist, or a test/real mismatch (008, 014). */
export class BookOwnerError extends Error {}

/**
 * Inserts a book inside an open transaction (also used when a customer's PDF request is accepted).
 * is_test is decided by the server only, never by the request (PO 2026-11-09): a private book takes its owner
 * organisation's is_test; a catalogue book follows local test mode.
 */
export async function insertBook(db: PoolClient, ctx: Ctx, input: BookInput): Promise<string> {
  let isTest = localTestMode();
  if (input.orgId) {
    const o = await db.query("select is_test from organizations where id = $1 and status = 'ACTIVE'", [input.orgId]);
    if (!o.rowCount) throw new BookOwnerError("Mijoz topilmadi yoki faol emas");
    isTest = o.rows[0].is_test;
  }
  const r = await db.query(
    `insert into books(title, subject, level, description, pages, price_tiyin, is_active, created_by, is_test, org_id, paper_type_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [input.title, input.subject, input.level, input.description, input.pages, input.price, input.isActive, ctx.userId, isTest, input.orgId, input.paperTypeId ?? null],
  );
  const id = r.rows[0].id as string;
  await db.query("insert into book_prices(book_id, price_tiyin, set_by) values ($1,$2,$3)", [id, input.price, ctx.userId]);
  await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, orgId: input.orgId, action: "book.create", entity: "book", entityId: id, details: { title: input.title, price_tiyin: input.price, is_test: isTest, private_for: input.orgId } });
  return id;
}

export async function createBook(ctx: Ctx, input: BookInput) {
  return withContext(ctx, (db) => insertBook(db, ctx, input));
}

export async function updateBook(ctx: Ctx, id: string, input: BookInput) {
  return withContext(ctx, async (db) => {
    // K-13: exclusive lock per book — an order being placed for this book finishes first (or waits).
    await db.query("select pg_advisory_xact_lock(hashtextextended('book:' || $1::text, 0))", [id]);
    const cur = await db.query("select price_tiyin from books where id = $1 for update", [id]);
    if (!cur.rowCount) return false;
    const oldPrice = Number(cur.rows[0].price_tiyin);
    try {
      await db.query(
        `update books set title=$2, subject=$3, level=$4, description=$5, pages=$6, price_tiyin=$7, is_active=$8, org_id=$9, updated_at=now() where id=$1`,
        [id, input.title, input.subject, input.level, input.description, input.pages, input.price, input.isActive, input.orgId],
      );
      if (input.paperTypeId !== undefined) await db.query("update books set paper_type_id = $2 where id = $1", [id, input.paperTypeId]);
    } catch (e) {
      if ((e as { constraint?: string }).constraint === "books_owner_test_data") throw new BookOwnerError("Sinov va haqiqiy ma’lumotlarni aralashtirib bo‘lmaydi: kitob va mijoz turi har xil");
      throw e;
    }
    if (oldPrice !== input.price) {
      // D-37: price history is versioned; confirmed orders keep their own snapshot.
      await db.query("insert into book_prices(book_id, price_tiyin, set_by) values ($1,$2,$3)", [id, input.price, ctx.userId]);
    }
    await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "book.update", entity: "book", entityId: id, details: { old_price_tiyin: oldPrice, new_price_tiyin: input.price, is_active: input.isActive, private_for: input.orgId } });
    return true;
  });
}
