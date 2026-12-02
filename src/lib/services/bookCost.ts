import { z } from "zod";
import type { PoolClient } from "pg";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { sheetsInUnit, sheetsPerCopy } from "@/lib/services/paperOut";

/**
 * Cost price of a book (PO 19.11.2026, migration 025). A book's recipe lists the materials it uses; each material's
 * usage rule says how far one unit goes — N pages (ink, paper) or N books (glue) — and its price is the latest priced
 * arrival in the warehouse. Cost per book = Σ unit price × quantity per book.
 */
export type Basis = "PAGE" | "BOOK" | null;
export interface RecipeLine {
  id: string; itemId: string; name: string; unit: string; basis: Basis; yieldQty: number | null; factor: number;
  perBook: number | null;            // units of the material for one book (null: the book has no page count)
  unitPriceTiyin: number | null;     // latest purchase price per unit (null: never bought with a price)
  costTiyin: number | null;
  /** 026: the paper line — not part of the recipe, it follows the chosen / recommended paper */
  paper?: boolean;
  /** PO 02.12.2026: sheets one copy takes (pages ÷ 2 for A4) and sheets in one unit of the material — the same count as the warehouse */
  sheets?: number | null;
  sheetsPerUnit?: number;
}
export interface BookCost { lines: RecipeLine[]; costTiyin: number; complete: boolean; missing: ("pages" | "price")[] }
export interface Material { id: string; name: string; unit: string; basis: Basis; yieldQty: number | null; unitPriceTiyin: number | null; isActive: boolean; isPaper: boolean; sheetsPerUnit?: number | null }
type Paper = { id: string; name: string; item_id: string | null; is_default: boolean; sheet_share: string | number; fmt_default: boolean; fmt_code?: string };

/**
 * PO 02.12.2026 («Tannarxni chiqarishda dastur manimcha faqat xom ashyo xarajatini hisoblayapti. Aslida esa ish haqini ham
 * hisoblashi kerak edi.....»): the production pay of one copy at today's rates — pages (PRINT, and the two shares when someone
 * gets them) and per copy (cover, binding, cutting). The same count «Narxlarni tekshirish» uses.
 */
export interface PayLine { stage: "PRINT" | "HEAD" | "TYPO" | "COVER" | "BIND" | "CUT"; perPage: boolean; rateTiyin: number; qty: number; costTiyin: number }
type Rates = Map<string, { rate_tiyin: unknown; recipient_user_id: string | null }>;
const loadRates = async (db: PoolClient, format: string): Promise<Rates> =>
  new Map((await db.query("select stage, rate_tiyin, recipient_user_id from pay_rates where format_code = $1", [format])).rows.map((r) => [r.stage as string, r]));
export function payLinesOf(rates: Rates, pages: number | null): PayLine[] {
  const out: PayLine[] = [];
  for (const stage of ["PRINT", "HEAD", "TYPO", "COVER", "BIND", "CUT"] as const) {
    const r = rates.get(stage);
    if (!r || ((stage === "HEAD" || stage === "TYPO") && !r.recipient_user_id)) continue;
    const rate = n(r.rate_tiyin);
    if (rate <= 0) continue;
    const perPage = stage === "PRINT" || stage === "HEAD" || stage === "TYPO";
    const qty = perPage ? pages ?? 0 : 1;
    out.push({ stage, perPage, rateTiyin: rate, qty, costTiyin: rate * qty });
  }
  return out;
}
const sumPay = (l: PayLine[]) => l.reduce((s, x) => s + x.costTiyin, 0);

export class BookCostError extends Error {
  constructor(public code: "forbidden" | "not_found" | "invalid" | "exists", message: string) { super(message); }
}
const staffOnly = (ctx: Ctx) => { if (ctx.zone !== "internal" || !ctx.userId) throw new BookCostError("forbidden", "Faqat PRINTORA xodimi"); };
const n = (v: unknown) => Number(v ?? 0);

/** quantity of a material for one book */
export function perBookQty(basis: Basis, yieldQty: number | null, factor: number, pages: number | null): number | null {
  if (basis === "PAGE") return pages && yieldQty ? (factor * pages) / yieldQty : null;
  if (basis === "BOOK") return yieldQty ? factor / yieldQty : null;
  return factor;
}

async function materials(db: PoolClient, isTest: boolean): Promise<Material[]> {
  const r = await db.query(
    `select i.id, i.name, i.unit, i.usage_basis, i.usage_yield, i.is_active, i.sheets_per_unit,
            exists (select 1 from paper_types p where p.item_id = i.id) as is_paper,
            (select m.cost_tiyin::numeric / m.qty from wh_moves m
              where m.item_id = i.id and m.kind = 'IN' and m.cost_tiyin is not null and m.voided_at is null and m.is_test = $1
              order by m.move_date desc, m.id desc limit 1) as unit_price
       from wh_items i where i.kind = 'MATERIAL' order by i.is_active desc, i.name`, [isTest]);
  return r.rows.map((x) => ({ id: x.id, name: x.name, unit: x.unit, basis: x.usage_basis ?? null, yieldQty: x.usage_yield != null ? n(x.usage_yield) : null,
    unitPriceTiyin: x.unit_price != null ? n(x.unit_price) : null, isActive: x.is_active, isPaper: x.is_paper === true,
    sheetsPerUnit: x.sheets_per_unit != null ? n(x.sheets_per_unit) : null }));
}
const loadPapers = async (db: PoolClient): Promise<Paper[]> =>
  (await db.query("select p.id, p.name, p.item_id, p.is_default, f.sheet_share, f.is_default as fmt_default, f.code as fmt_code from paper_types p join book_formats f on f.id = p.format_id where p.is_active")).rows as Paper[];
/** the paper a book is costed with: its recommended one, else the default */
const paperFor = (papers: Paper[], bookPaper: string | null) => papers.find((p) => p.id === bookPaper) ?? papers.find((p) => p.is_default && p.fmt_default) ?? null;

function costOf(rows: { id: string; item_id: string; factor: unknown }[], pages: number | null, mats: Map<string, Material>, paper: Paper | null = null): BookCost {
  const missing = new Set<"pages" | "price">();
  // 026: paper materials in an old recipe are skipped — the paper follows the chosen paper type
  const recipeRows = rows.filter((r) => !mats.get(r.item_id)?.isPaper);
  const lines: RecipeLine[] = recipeRows.map((r) => {
    const m = mats.get(r.item_id)!;
    const factor = n(r.factor);
    const perBook = perBookQty(m.basis, m.yieldQty, factor, pages);
    if (perBook == null) missing.add("pages");
    if (m.unitPriceTiyin == null) missing.add("price");
    const cost = perBook != null && m.unitPriceTiyin != null ? perBook * m.unitPriceTiyin : null;
    return { id: r.id, itemId: m.id, name: m.name, unit: m.unit, basis: m.basis, yieldQty: m.yieldQty, factor, perBook, unitPriceTiyin: m.unitPriceTiyin, costTiyin: cost };
  });
  if (paper) {
    const m = paper.item_id ? mats.get(paper.item_id) : undefined;
    // PO 02.12.2026 («Biologiya misolida kitob tan narxini noto'g'ri hisoblayaptimi?»): paper is counted in sheets exactly as the
    // warehouse takes it when printing — pages ÷ 2 for A4 (÷ 4 for A5), then sheets ÷ sheets in one unit. It was «1 unit a book»
    // when the paper had no usage rule.
    const sheets = pages ? sheetsPerCopy(pages, Number(paper.sheet_share ?? 1)) : null;
    const perUnit = m ? sheetsInUnit(m.sheetsPerUnit ?? null, m.basis, m.yieldQty) : 1;
    const perBook = m && sheets != null ? sheets / perUnit : null;
    if (m && perBook == null) missing.add("pages");
    if (!m || m.unitPriceTiyin == null) missing.add("price");
    lines.unshift({ id: "paper", itemId: m?.id ?? "", name: paper.name, unit: m?.unit ?? "", basis: m?.basis ?? null, yieldQty: m?.yieldQty ?? null, factor: 1,
      perBook, unitPriceTiyin: m?.unitPriceTiyin ?? null, costTiyin: perBook != null && m?.unitPriceTiyin != null ? perBook * m.unitPriceTiyin : null, paper: true, sheets, sheetsPerUnit: perUnit });
  }
  return { lines, costTiyin: Math.round(lines.reduce((s, l) => s + (l.costTiyin ?? 0), 0)), complete: lines.length > 0 && missing.size === 0, missing: [...missing] };
}

export async function getBookCost(ctx: Ctx, bookId: string): Promise<BookCost & { materials: Material[]; otherBooks: { id: string; title: string; lines: number }[];
  pay: PayLine[]; payTiyin: number; totalTiyin: number }> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const b = await db.query("select pages, paper_type_id from books where id = $1 and is_test = $2", [bookId, isTest]);
    if (!b.rowCount) throw new BookCostError("not_found", "Kitob topilmadi");
    const mats = await materials(db, isTest);
    const rows = (await db.query("select id, item_id, factor from book_recipe where book_id = $1 order by created_at", [bookId])).rows;
    const others = (await db.query(
      `select b.id, regexp_replace(b.title, '\\s*\\(TEST\\)$', '') as title, count(r.id)::int as lines
         from books b join book_recipe r on r.book_id = b.id where b.is_test = $1 and b.id <> $2 group by b.id, b.title order by 2`, [isTest, bookId])).rows;
    const papers = await loadPapers(db);
    const paper = paperFor(papers, b.rows[0].paper_type_id ?? null);
    const c = costOf(rows, b.rows[0].pages ?? null, new Map(mats.map((m) => [m.id, m])), paper);
    const pay = payLinesOf(await loadRates(db, paper?.fmt_code ?? "A4"), b.rows[0].pages ?? null);
    const payTiyin = sumPay(pay);
    return { ...c, pay, payTiyin, totalTiyin: c.costTiyin + payTiyin, materials: mats,
      otherBooks: others.map((o) => ({ id: o.id, title: o.title, lines: o.lines })) };
  });
}

// ---- PO 30.11.2026: «Narxlarni tekshirish» ----
export interface PriceCheckRow {
  bookId: string; title: string; subject: string; pages: number | null; priceTiyin: number;
  materialsTiyin: number; payTiyin: number; costTiyin: number; complete: boolean;
  marginPct: number | null; level: "LOSS" | "LOW" | "OK" | "UNKNOWN"; suggestedTiyin: number | null;
}
/** the price that gives the wanted margin, rounded up to 1 000 so‘m */
export const suggestPrice = (costTiyin: number, marginPct: number) => Math.ceil(costTiyin / (1 - marginPct / 100) / 100_000) * 100_000;
/**
 * Each active book (A4 price) against what one copy costs today: the recipe at the latest purchase prices (as everywhere)
 * plus the production pay per copy at today's A4 rates (printing and the two shares per page, cover, binding, cutting).
 */
export async function priceCheck(ctx: Ctx): Promise<{ minMarginPct: number; rows: PriceCheckRow[] }> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const minMarginPct = n((await db.query("select min_margin_pct from site_settings where id = 1")).rows[0]?.min_margin_pct ?? 25);
    const mats = new Map((await materials(db, isTest)).map((m) => [m.id, m]));
    const papers = await loadPapers(db);
    const books = (await db.query(
      "select id, regexp_replace(title, '\\s*\\(TEST\\)$', '') as title, subject, pages, price_tiyin, paper_type_id from books where is_active and is_test = $1 order by subject, title", [isTest])).rows;
    const recipe = (await db.query("select r.id, r.book_id, r.item_id, r.factor from book_recipe r join books b on b.id = r.book_id where b.is_test = $1 order by r.created_at", [isTest])).rows;
    const rates = await loadRates(db, "A4");
    const rows = books.map((b): PriceCheckRow => {
      const c = costOf(recipe.filter((r) => r.book_id === b.id), b.pages ?? null, mats, paperFor(papers, b.paper_type_id ?? null));
      const pay = sumPay(payLinesOf(rates, b.pages ?? null));
      const cost = Math.round((c.costTiyin + pay) / 100) * 100;
      const price = n(b.price_tiyin);
      const margin = c.complete && price > 0 ? Math.round(((price - cost) / price) * 1000) / 10 : null;
      return {
        bookId: b.id, title: b.title, subject: b.subject, pages: b.pages ?? null, priceTiyin: price, materialsTiyin: Math.round(c.costTiyin), payTiyin: pay, costTiyin: cost,
        complete: c.complete, marginPct: margin,
        level: margin == null ? "UNKNOWN" : margin < 0 ? "LOSS" : margin < minMarginPct ? "LOW" : "OK",
        suggestedTiyin: c.complete && cost > 0 ? suggestPrice(cost, minMarginPct) : null,
      };
    });
    const order = { LOSS: 0, LOW: 1, OK: 2, UNKNOWN: 3 };
    return { minMarginPct, rows: rows.sort((a, b) => order[a.level] - order[b.level] || (a.marginPct ?? 0) - (b.marginPct ?? 0)) };
  });
}

export const priceCheckAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("setPrice"), bookId: z.string().uuid(), priceTiyin: z.number().int().min(100).max(10_000_000_000) }),
  z.object({ action: z.literal("setMargin"), minMarginPct: z.coerce.number().min(0, "0 dan kam bo‘lmaydi").max(90, "Ko‘pi bilan 90%") }),
]);
export async function applyPriceCheckAction(ctx: Ctx, a: z.infer<typeof priceCheckAction>): Promise<void> {
  staffOnly(ctx);
  await withContext(ctx, async (db) => {
    if (a.action === "setMargin") {
      await db.query("update site_settings set min_margin_pct = $1, updated_by = $2, updated_at = now() where id = 1", [a.minMarginPct, ctx.userId]);
      await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "prices.min_margin", entity: "site_settings", entityId: "1", details: { min_margin_pct: a.minMarginPct } });
      return;
    }
    // K-13: the same exclusive lock as a book edit — an order being placed finishes first; placed orders keep their prices (D-37)
    await db.query("select pg_advisory_xact_lock(hashtextextended('book:' || $1::text, 0))", [a.bookId]);
    const cur = (await db.query("select price_tiyin from books where id = $1 and is_test = $2 for update", [a.bookId, localTestMode()])).rows[0];
    if (!cur) throw new BookCostError("not_found", "Kitob topilmadi");
    if (n(cur.price_tiyin) === a.priceTiyin) return;
    await db.query("update books set price_tiyin = $2, updated_at = now() where id = $1", [a.bookId, a.priceTiyin]);
    await db.query("insert into book_prices(book_id, price_tiyin, set_by) values ($1, $2, $3)", [a.bookId, a.priceTiyin, ctx.userId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "book.update", entity: "book", entityId: a.bookId,
      details: { old_price_tiyin: n(cur.price_tiyin), new_price_tiyin: a.priceTiyin, via: "price_check" } });
  });
}

/** cost of many books at once (books list) */
export async function bookCosts(ctx: Ctx): Promise<Map<string, { costTiyin: number; complete: boolean }>> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const mats = new Map((await materials(db, isTest)).map((m) => [m.id, m]));
    const rows = (await db.query(
      "select r.id, r.book_id, r.item_id, r.factor, b.pages, b.paper_type_id from book_recipe r join books b on b.id = r.book_id where b.is_test = $1 order by r.created_at", [isTest])).rows;
    const papers = await loadPapers(db);
    const rates = new Map<string, Rates>();
    for (const f of ["A4", "A5"]) rates.set(f, await loadRates(db, f));
    const by = new Map<string, typeof rows>();
    for (const r of rows) by.set(r.book_id, [...(by.get(r.book_id) ?? []), r]);
    return new Map([...by.entries()].map(([id, rs]) => {
      const paper = paperFor(papers, rs[0].paper_type_id ?? null);
      const c = costOf(rs, rs[0].pages ?? null, mats, paper);
      // PO 02.12.2026: the cost of a copy includes the production pay
      return [id, { costTiyin: c.costTiyin + sumPay(payLinesOf(rates.get(paper?.fmt_code ?? "A4") ?? new Map(), rs[0].pages ?? null)), complete: c.complete }];
    }));
  });
}

const factor = z.union([z.string(), z.number()]).transform((v, c) => {
  const s = String(v).replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,4}(\.\d{1,3})?$/.test(s) || Number(s) <= 0 || Number(s) > 1000) { c.addIssue({ code: z.ZodIssueCode.custom, message: "Sonni to‘g‘ri kiriting (masalan: 1 yoki 2)" }); return z.NEVER; }
  return Number(s);
});
export const recipeAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("addLine"), bookId: z.string().uuid(), itemId: z.string().uuid("Mahsulotni tanlang"), factor }),
  z.object({ action: z.literal("setFactor"), id: z.string().uuid(), factor }),
  z.object({ action: z.literal("removeLine"), id: z.string().uuid() }),
  z.object({ action: z.literal("copyFrom"), bookId: z.string().uuid(), fromBookId: z.string().uuid("Kitobni tanlang") }),
  z.object({ action: z.literal("applyToAll"), fromBookId: z.string().uuid() }),
]);
export type RecipeAction = z.infer<typeof recipeAction>;

/** returns how many books got the recipe (applyToAll) */
export async function applyRecipeAction(ctx: Ctx, a: RecipeAction): Promise<{ books?: number }> {
  staffOnly(ctx);
  const isTest = localTestMode();
  try {
    return await withContext(ctx, async (db) => {
      const book = async (id: string) => { if (!(await db.query("select 1 from books where id = $1 and is_test = $2", [id, isTest])).rowCount) throw new BookCostError("not_found", "Kitob topilmadi"); };
      const log = (action: string, id: string, details: Record<string, unknown>) =>
        audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: `recipe.${action}`, entity: "book_recipe", entityId: id, details });
      switch (a.action) {
        case "addLine": {
          await book(a.bookId);
          const m = await db.query("select 1 from wh_items where id = $1 and kind = 'MATERIAL'", [a.itemId]);
          if (!m.rowCount) throw new BookCostError("not_found", "Mahsulot topilmadi");
          await db.query("insert into book_recipe(book_id, item_id, factor) values ($1, $2, $3)", [a.bookId, a.itemId, a.factor]);
          await log("add", a.bookId, { item_id: a.itemId, factor: a.factor });
          return {};
        }
        case "setFactor": case "removeLine": {
          const r = await db.query("select r.book_id from book_recipe r join books b on b.id = r.book_id where r.id = $1 and b.is_test = $2", [a.id, isTest]);
          if (!r.rowCount) throw new BookCostError("not_found", "Topilmadi");
          if (a.action === "setFactor") await db.query("update book_recipe set factor = $2 where id = $1", [a.id, a.factor]);
          else await db.query("delete from book_recipe where id = $1", [a.id]);
          await log(a.action === "setFactor" ? "factor" : "remove", r.rows[0].book_id, { line: a.id });
          return {};
        }
        case "copyFrom": {
          await book(a.bookId); await book(a.fromBookId);
          if (a.bookId === a.fromBookId) throw new BookCostError("invalid", "Boshqa kitobni tanlang");
          await db.query("delete from book_recipe where book_id = $1", [a.bookId]);
          await db.query("insert into book_recipe(book_id, item_id, factor) select $1, item_id, factor from book_recipe where book_id = $2", [a.bookId, a.fromBookId]);
          await log("copy", a.bookId, { from: a.fromBookId });
          return {};
        }
        case "applyToAll": {
          await book(a.fromBookId);
          if (!(await db.query("select 1 from book_recipe where book_id = $1", [a.fromBookId])).rowCount) throw new BookCostError("invalid", "Bu kitobning retsepti bo‘sh");
          // only to books that have no recipe yet — nobody's work is overwritten
          const r = await db.query(
            `insert into book_recipe(book_id, item_id, factor)
             select b.id, r.item_id, r.factor from books b cross join book_recipe r
              where r.book_id = $1 and b.is_test = $2 and b.id <> $1 and not exists (select 1 from book_recipe x where x.book_id = b.id)
             returning book_id`, [a.fromBookId, isTest]);
          const books = new Set(r.rows.map((x) => x.book_id)).size;
          await log("apply_all", a.fromBookId, { books });
          return { books };
        }
      }
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new BookCostError("exists", "Bu mahsulot retseptda bor");
    throw e;
  }
}

// ---- 2nd step (PO 19.11.2026): monthly check — expected use by the recipes vs actual use in the warehouse ----
export interface UsageRow {
  itemId: string; name: string; unit: string; basis: Basis; yieldQty: number | null;
  expected: number;          // by recipes × copies printed in the period
  actual: number;            // warehouse: used (OUT) + shortage found by counting (ADJUST −) − surplus (ADJUST +)
  diffPct: number | null;    // (actual − expected) / expected
  suggestedYield: number | null; // what the rule should be so that expected = actual
  isPaper: boolean;          // paper: expected = what printing needed (029), so a minus means the stock was short
  stock: number;             // in the warehouse now
}
export interface UsageCheck {
  from: string; to: string; copies: number; pages: number; booksNoRecipe: number; booksNoPages: number; rows: UsageRow[];
}

/**
 * PO 25.11.2026: books are counted on the day printing started (the day the paper leaves the warehouse; older orders
 * without that step — the day they became «Tayyor»). Paper: expected = what printing needed (029, by formula). Actual use comes from the warehouse
 * movements dated in the period — so the check is right when what was used is written down (Chiqim) or the stock is
 * counted at the end of the period (Sanash), as the PO noted.
 */
export async function usageCheck(ctx: Ctx, range: { from: string; to: string }): Promise<UsageCheck> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const mats = new Map((await materials(db, isTest)).map((m) => [m.id, m]));
    const printed = (await db.query(
      `select i.book_id, sum(i.quantity)::int as copies, b.pages, i.paper_type_id
         from orders o join organizations g on g.id = o.org_id join order_items i on i.order_id = o.id left join books b on b.id = i.book_id
        where g.is_test = $1 and i.book_id is not null
          and (coalesce((select min(e.changed_at) from order_status_events e where e.order_id = o.id and e.to_status = 'PRINTING'),
                        (select max(e.changed_at) from order_status_events e where e.order_id = o.id and e.to_status = 'READY')) at time zone 'Asia/Tashkent')::date between $2::date and $3::date
        group by i.book_id, b.pages, i.paper_type_id`, [isTest, range.from, range.to])).rows;
    const recipe = (await db.query("select book_id, item_id, factor from book_recipe where book_id = any($1::uuid[])", [printed.map((p) => p.book_id)])).rows;
    const expected = new Map<string, number>();
    let copies = 0, pages = 0, booksNoRecipe = 0, booksNoPages = 0;
    for (const p of printed) {
      copies += p.copies; pages += (p.pages ?? 0) * p.copies;
      const lines = recipe.filter((r) => r.book_id === p.book_id && !mats.get(r.item_id)?.isPaper);
      if (!lines.length) booksNoRecipe += p.copies;
      if (!p.pages) booksNoPages += p.copies;
      for (const l of lines) {
        const m = mats.get(l.item_id);
        if (!m) continue;
        const q = perBookQty(m.basis, m.yieldQty, n(l.factor), p.pages ?? null);
        if (q != null) expected.set(m.id, (expected.get(m.id) ?? 0) + q * p.copies);
      }
    }
    // paper: what printing needed, the day printing started (the same day the paper went out)
    for (const r of (await db.query(
      `select item_id, sum(needed) as needed from wh_order_paper
        where is_test = $1 and (created_at at time zone 'Asia/Tashkent')::date between $2::date and $3::date group by item_id`,
      [isTest, range.from, range.to])).rows) expected.set(r.item_id, (expected.get(r.item_id) ?? 0) + n(r.needed));
    const actual = new Map((await db.query(
      `select item_id, sum(case kind when 'OUT' then qty else -qty end) as used from wh_moves
        where is_test = $1 and voided_at is null and kind in ('OUT', 'ADJUST') and move_date between $2::date and $3::date group by item_id`,
      [isTest, range.from, range.to])).rows.map((r) => [r.item_id as string, n(r.used)]));
    const ids = new Set([...expected.keys(), ...[...actual.keys()]].filter((id) => mats.has(id)));
    const stock = new Map((await db.query("select id, wh_stock(id, $1) as s from wh_items where id = any($2::uuid[])", [isTest, [...ids]])).rows
      .map((r) => [r.id as string, n(r.s)]));
    const rows: UsageRow[] = [...ids].map((id) => {
      const m = mats.get(id)!;
      const e = expected.get(id) ?? 0, a = actual.get(id) ?? 0;
      return {
        itemId: id, name: m.name, unit: m.unit, basis: m.basis, yieldQty: m.yieldQty, expected: e, actual: a,
        diffPct: e > 0 ? (a - e) / e : null,
        suggestedYield: !m.isPaper && m.basis && m.yieldQty && e > 0 && a > 0 ? Math.round((m.yieldQty * e) / a) : null,
        isPaper: m.isPaper, stock: stock.get(id) ?? 0,
      };
    }).sort((x, y) => Math.abs(y.diffPct ?? 0) - Math.abs(x.diffPct ?? 0) || x.name.localeCompare(y.name));
    return { ...range, copies, pages, booksNoRecipe, booksNoPages, rows };
  });
}

/**
 * PO 29.11.2026: «har bir buyurtmaning sof foydasi» — sales − materials (each book's recipe and its order line's
 * paper, at the latest purchase prices) − pay written for its production stages (030). Monthly salaries and other
 * expenses are not tied to an order and stay in «Moliya». `complete` is false when a book has no recipe, no page count
 * or a material without a price — then the material cost is too low and the profit too high.
 */
export interface OrderProfit {
  orderId: string; salesTiyin: number; materialsTiyin: number; payTiyin: number; profitTiyin: number; marginPct: number | null;
  /** 051: the material cost of spoiled copies (brak) */
  defectsTiyin: number;
  complete: boolean; lines: { title: string; copies: number; perCopyTiyin: number; complete: boolean }[];
}
export async function orderProfits(ctx: Ctx, orderIds: string[]): Promise<Map<string, OrderProfit>> {
  staffOnly(ctx);
  if (!orderIds.length) return new Map();
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const mats = new Map((await materials(db, isTest)).map((m) => [m.id, m]));
    const papers = await loadPapers(db);
    const orders = (await db.query("select id, total_tiyin, status from orders where id = any($1::uuid[])", [orderIds])).rows;
    const items = (await db.query(
      `select i.order_id, i.book_id, i.quantity, regexp_replace(i.title_snapshot, '\\s*\\(TEST\\)$', '') as title, i.paper_type_id, b.pages, b.paper_type_id as book_paper
         from order_items i left join books b on b.id = i.book_id where i.order_id = any($1::uuid[])`, [orderIds])).rows;
    const recipe = (await db.query("select id, book_id, item_id, factor from book_recipe where book_id = any($1::uuid[]) order by created_at",
      [[...new Set(items.map((i) => i.book_id).filter(Boolean))]])).rows;
    const pay = new Map((await db.query(
      "select order_id, sum(amount_tiyin) as s from production_work where order_id = any($1::uuid[]) and voided_at is null group by order_id", [orderIds])).rows
      .map((r) => [r.order_id as string, n(r.s)]));
    const defects = new Map((await db.query(
      "select order_id, sum(cost_tiyin) as s from production_defects where order_id = any($1::uuid[]) and voided_at is null group by order_id", [orderIds])).rows
      .map((r) => [r.order_id as string, n(r.s)]));
    const out = new Map<string, OrderProfit>();
    for (const o of orders) {
      const lines = items.filter((i) => i.order_id === o.id).map((i) => {
        const c = costOf(recipe.filter((r) => r.book_id === i.book_id), i.pages ?? null, mats, paperFor(papers, i.paper_type_id ?? i.book_paper ?? null));
        return { title: i.title as string, copies: n(i.quantity), perCopyTiyin: c.costTiyin, complete: c.complete };
      });
      const sales = o.status === "CANCELLED" || o.status === "NEW" ? 0 : n(o.total_tiyin);
      const materialsTiyin = Math.round(lines.reduce((s, l) => s + l.perCopyTiyin * l.copies, 0) / 100) * 100; // whole so‘m
      const payTiyin = pay.get(o.id) ?? 0;
      const defectsTiyin = defects.get(o.id) ?? 0;
      const profit = sales - materialsTiyin - payTiyin - defectsTiyin;
      out.set(o.id, { orderId: o.id, salesTiyin: sales, materialsTiyin, payTiyin, defectsTiyin, profitTiyin: profit, marginPct: sales > 0 ? Math.round((profit / sales) * 1000) / 10 : null,
        complete: lines.length > 0 && lines.every((l) => l.complete), lines });
    }
    return out;
  });
}

/** «Hisobotlar → Foyda»: orders from «Tasdiqlandi» on, by the day they were placed (as the sales report) */
export interface ProfitReport {
  range: { from: string; to: string }; orders: number; incomplete: number;
  totals: { salesTiyin: number; materialsTiyin: number; payTiyin: number; defectsTiyin: number; profitTiyin: number; marginPct: number | null };
  books: { title: string; copies: number; salesTiyin: number; costTiyin: number; profitTiyin: number; marginPct: number | null }[];
  customers: { name: string; orders: number; salesTiyin: number; profitTiyin: number }[];
}
export async function profitReport(ctx: Ctx, range: { from: string; to: string }): Promise<ProfitReport> {
  staffOnly(ctx);
  const isTest = localTestMode();
  const rows = await withContext(ctx, async (db) => (await db.query(
    `select o.id, g.name from orders o join organizations g on g.id = o.org_id
      where g.is_test = $1 and o.status in ('CONFIRMED', 'PRINTING', 'READY', 'DELIVERED')
        and (o.created_at at time zone 'Asia/Tashkent')::date between $2::date and $3::date
      order by o.created_at limit 5000`, [isTest, range.from, range.to])).rows);
  const p = await orderProfits(ctx, rows.map((r) => r.id));
  const lineSales = await withContext(ctx, async (db) => new Map((await db.query(
    "select order_id, regexp_replace(title_snapshot, '\\s*\\(TEST\\)$', '') as title, sum(line_total_tiyin) as s from order_items where order_id = any($1::uuid[]) group by 1, 2",
    [rows.map((r) => r.id)])).rows.map((r) => [`${r.order_id}|${r.title}`, n(r.s)])));
  const t = { salesTiyin: 0, materialsTiyin: 0, payTiyin: 0, defectsTiyin: 0, profitTiyin: 0 };
  const books = new Map<string, { title: string; copies: number; salesTiyin: number; costTiyin: number }>();
  const customers = new Map<string, { name: string; orders: number; salesTiyin: number; profitTiyin: number }>();
  let incomplete = 0;
  for (const r of rows) {
    const x = p.get(r.id)!;
    t.salesTiyin += x.salesTiyin; t.materialsTiyin += x.materialsTiyin; t.payTiyin += x.payTiyin; t.defectsTiyin += x.defectsTiyin; t.profitTiyin += x.profitTiyin;
    if (!x.complete) incomplete++;
    const c = customers.get(r.name) ?? { name: r.name, orders: 0, salesTiyin: 0, profitTiyin: 0 };
    c.orders++; c.salesTiyin += x.salesTiyin; c.profitTiyin += x.profitTiyin; customers.set(r.name, c);
    // the order's pay is shared out over its lines by copies (stages are per line, shares follow printing)
    const copies = x.lines.reduce((s, l) => s + l.copies, 0) || 1;
    for (const l of x.lines) {
      const b = books.get(l.title) ?? { title: l.title, copies: 0, salesTiyin: 0, costTiyin: 0 };
      b.copies += l.copies; b.salesTiyin += lineSales.get(`${r.id}|${l.title}`) ?? 0;
      b.costTiyin += Math.round((l.perCopyTiyin * l.copies + (x.payTiyin * l.copies) / copies) / 100) * 100; // whole so‘m
      books.set(l.title, b);
    }
  }
  const pct = (profit: number, sales: number) => (sales > 0 ? Math.round((profit / sales) * 1000) / 10 : null);
  return {
    range, orders: rows.length, incomplete,
    totals: { ...t, marginPct: pct(t.profitTiyin, t.salesTiyin) },
    books: [...books.values()].map((b) => ({ ...b, profitTiyin: b.salesTiyin - b.costTiyin, marginPct: pct(b.salesTiyin - b.costTiyin, b.salesTiyin) }))
      .sort((a, b) => b.profitTiyin - a.profitTiyin),
    customers: [...customers.values()].sort((a, b) => b.profitTiyin - a.profitTiyin),
  };
}
