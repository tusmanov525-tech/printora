/** PO 30.11.2026: «Prays-list» — the same prices as an order would get (format, paper, cover, the customer's discount). */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { getOrder, orderInput, placeOrder, setOrgDiscount } from "@/lib/services/orders";
import { priceList } from "@/lib/services/priceList";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  const r = await c.query(sql, args);
  await c.end();
  return r;
}
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures();
  // a known setup: A4 (100%) with one default paper of 1 so‘m a page, A5 off; book1 has 100 pages
  await asMigrator("update books set paper_type_id = null");
  await asMigrator("delete from paper_types");
  await asMigrator("insert into book_formats(code, price_pct, sheet_share, is_default, is_active, sort) values ('A4', 100, 1, true, true, 1), ('A5', 100, 0.5, false, false, 2) on conflict (code) do nothing");
  await asMigrator("update book_formats set price_pct = 100, cover_item_id = null, is_active = (code = 'A4')");
  await asMigrator("insert into paper_types(name, surcharge_per_page_tiyin, is_default, is_active, format_id) select 'Ofset', 100, true, true, id from book_formats where code = 'A4'");
  await asMigrator("update books set pages = 100 where id = $1", [f.book1]);
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });

describe("price list", () => {
  it("each price equals what an order of one copy costs; with the customer's discount the same way", async () => {
    const general = await priceList(I(), null);
    const row = general.rows.find((r) => r.bookId === f.book1)!;
    expect(general.formats.map((x) => x.code)).toEqual(["A4"]);
    const code = "A4";
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    const unit = (await getOrder(A(), id))!.items[0].unitTiyin;
    expect(row.prices[code]).toBe(unit);
    await setOrgDiscount(I(), f.orgA, 7);
    const mine = await priceList(A(), f.orgA);
    expect(mine.org).toMatchObject({ discountPct: 7 });
    const { id: id2 } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    const unit2 = (await getOrder(A(), id2))!.items[0].unitTiyin;
    expect(mine.rows.find((r) => r.bookId === f.book1)!.prices[code]).toBe(unit2);
  });

  it("a customer sees only its own private books and only its own prices; hidden books are not listed", async () => {
    const priv = (await asMigrator("insert into books(title, subject, price_tiyin, is_active, is_test, org_id) values ('Faqat B uchun', 'Math', 500000, true, true, $1) returning id", [f.orgB])).rows[0].id;
    expect((await priceList(B(), f.orgB)).rows.some((r) => r.bookId === priv && r.own)).toBe(true);
    expect((await priceList(A(), f.orgA)).rows.some((r) => r.bookId === priv)).toBe(false);
    expect((await priceList(A(), f.orgB)).org?.id).toBe(f.orgA); // a customer asking for another's list gets its own
    expect((await priceList(I(), null)).rows.some((r) => r.bookId === f.book2)).toBe(false); // inactive
  });
});
