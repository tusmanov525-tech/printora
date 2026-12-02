/** 068_price_changes (PO 02.12.2026): many prices at once, rounded; placed orders keep theirs; the latest change can be undone. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { bulkNewPrice } from "@/lib/priceBulk";
import { applyPriceChange, listPriceChanges, priceChangeAction } from "@/lib/services/priceChanges";
import { applyPriceCheckAction } from "@/lib/services/bookCost";
import { orderInput, placeOrder } from "@/lib/services/orders";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try {
    await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
    const r = await c.query(sql, args);
    await c.query("commit");
    return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { await c.end(); }
}
const I = () => ({ zone: "internal" as const, userId: f.admin });
const act = (a: unknown) => applyPriceChange(I(), priceChangeAction.parse(a));
const price = async (id: string) => Number((await asMigrator("select price_tiyin from books where id = $1", [id])).rows[0].price_tiyin);
const setPrice = (id: string, som: number) => asMigrator("update books set price_tiyin = $2 where id = $1", [id, som * 100]);
const lines = async (...ids: string[]) => Promise.all(ids.map(async (bookId) => ({ bookId, oldTiyin: await price(bookId) })));

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  await setPrice(f.book1, 22_000); await setPrice(f.book2, 15_050);
  await asMigrator("update books set is_active = true where id = $1", [f.book2]); // the fixture hides it
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

describe("bulk price change", () => {
  it("the new price: by the percent, rounded to the chosen step, never below one step", () => {
    expect(bulkNewPrice(2_200_000, 8, 100)).toBe(2_380_000);      // 23 760 → 23 800
    expect(bulkNewPrice(1_505_000, -10, 500)).toBe(1_350_000);    // 13 545 → 13 500
    expect(bulkNewPrice(1_505_000, 8, 1000)).toBe(1_600_000);     // 16 254 → 16 000
    expect(bulkNewPrice(10_000, -50, 1000)).toBe(100_000);
  });

  it("changes the chosen books and their history; a placed order keeps its price; a stale page is refused", async () => {
    const { id: orderId } = await placeOrder({ zone: "workspace", orgId: f.orgA, userId: f.userA }, f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }));
    const before = (await asMigrator("select unit_price_tiyin, line_total_tiyin from order_items where order_id = $1", [orderId])).rows[0];
    const stale = await lines(f.book1, f.book2);
    expect(await act({ action: "apply", pct: 8, round: 100, lines: stale })).toEqual({ changed: 2 });
    expect(await price(f.book1)).toBe(2_380_000);
    expect(await price(f.book2)).toBe(1_630_000);                  // 15 050 + 8% = 16 254 → 16 300
    expect((await asMigrator("select price_tiyin from book_prices where book_id = $1 order by id desc limit 1", [f.book1])).rows[0].price_tiyin).toBe("2380000");
    expect((await asMigrator("select unit_price_tiyin, line_total_tiyin from order_items where order_id = $1", [orderId])).rows[0]).toEqual(before);
    const [c] = await listPriceChanges(I());
    expect(c).toMatchObject({ pct: 8, roundSom: 100, books: 2, undoneAt: null, notifiedAt: null, canUndo: true });
    // the same (now old) prices sent again — refused, nothing changes
    await expect(act({ action: "apply", pct: 8, round: 100, lines: stale })).rejects.toThrow("hozirgina o‘zgardi");
    expect(await price(f.book1)).toBe(2_380_000);
    // nothing to change after rounding
    await setPrice(f.book2, 10_000);
    await expect(act({ action: "apply", pct: 0.1, round: 1000, lines: await lines(f.book2) })).rejects.toThrow("hech bir narx");
    // wrong input
    expect(priceChangeAction.safeParse({ action: "apply", pct: 0, round: 100, lines: stale }).success).toBe(false);
    expect(priceChangeAction.safeParse({ action: "apply", pct: 150, round: 100, lines: stale }).success).toBe(false);
    expect(priceChangeAction.safeParse({ action: "apply", pct: 5, round: 200, lines: stale }).success).toBe(false);
    expect(priceChangeAction.safeParse({ action: "apply", pct: 5, round: 100, lines: [] }).success).toBe(false);
  });

  it("undo: only the latest change; a book changed by hand since stays; once only", async () => {
    await act({ action: "apply", pct: 10, round: 100, lines: await lines(f.book1) });
    const first = (await listPriceChanges(I()))[0].id;
    await act({ action: "apply", pct: 5, round: 100, lines: await lines(f.book1, f.book2) });
    const [last] = await listPriceChanges(I());
    expect((await listPriceChanges(I())).find((c) => c.id === first)!.canUndo).toBe(false);
    await expect(act({ action: "undo", id: first })).rejects.toThrow("eng oxirgi");
    // book2 is changed by hand after the change
    await applyPriceCheckAction(I(), { action: "setPrice", bookId: f.book2, priceTiyin: 2_000_000 });
    expect(await act({ action: "undo", id: last.id })).toEqual({ reverted: 1, skipped: 1 });
    expect(await price(f.book1)).toBe(2_420_000);                  // back to after the first change (22 000 + 10%)
    expect(await price(f.book2)).toBe(2_000_000);
    await expect(act({ action: "undo", id: last.id })).rejects.toThrow("allaqachon");
    expect((await listPriceChanges(I()))[0]).toMatchObject({ canUndo: false });
    await expect(act({ action: "notify", id: last.id })).rejects.toThrow("Ortga qaytarilgan");
  });

  it("staff only; test and real apart; history cannot be edited", async () => {
    await expect(applyPriceChange({ zone: "workspace", orgId: f.orgA, userId: f.userA } as never, priceChangeAction.parse({ action: "undo", id: "1" }))).rejects.toThrow();
    await expect(asMigrator("insert into price_changes(pct, round_tiyin, books, is_test, created_by) values (5, 10000, 1, false, $1)", [f.admin])).rejects.toThrow();
    await act({ action: "apply", pct: 5, round: 100, lines: await lines(f.book1) });
    const id = (await listPriceChanges(I()))[0].id;
    await expect(asMigrator("update price_changes set pct = 50 where id = $1", [id])).rejects.toThrow("cannot be edited");
    const au = (await asMigrator("select count(*)::int as n from audit_log where action = 'prices.bulk' and entity_id = $1", [id])).rows[0].n;
    expect(au).toBe(1);
  });
});
