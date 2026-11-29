/**
 * 025_book_cost (PO 19.11.2026): a book's recipe → its cost price; usage rules «1 unit ≈ N pages / N books».
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { applyWarehouseAction, getWarehouse, warehouseAction, WarehouseError } from "@/lib/services/warehouse";
import { applyRecipeAction, BookCostError, bookCosts, getBookCost, perBookQty, recipeAction } from "@/lib/services/bookCost";
import { todayYmd } from "@/lib/services/finance";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let cat: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("delete from book_recipe"); await c.query("delete from wh_items"); await c.query("delete from wh_suppliers");
  await c.query("update books set pages = 120 where id = $1", [f.book1]);
  cat = (await c.query("select id from finance_categories where kind = 'EXPENSE' limit 1")).rows[0].id;
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = todayYmd();
const wh = (a: Record<string, unknown>) => applyWarehouseAction(I(), warehouseAction.parse(a), { canFinance: true });
const rc = (a: Record<string, unknown>) => applyRecipeAction(I(), recipeAction.parse(a));
const err = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof BookCostError || e instanceof WarehouseError ? e.code : (e as Error).message; } };

/** a material with a usage rule and one priced arrival */
async function material(name: string, unit: string, basis: "PAGE" | "BOOK" | "", yieldQty: string, qty: string, cost: string | null) {
  await wh({ action: "addMaterial", name, unit, minQty: "0" });
  const id = (await getWarehouse(I(), "MATERIAL")).items.find((i) => i.name === name)!.id;
  await wh({ action: "editItem", id, minQty: "0", isActive: true, usageBasis: basis, usageYield: yieldQty });
  if (cost) await wh({ action: "in", itemId: id, qty, cost, date: today, toFinance: { account: "CASH", categoryId: cat } });
  return id;
}

it("quantity per book from the rule", () => {
  expect(perBookQty("PAGE", 10000, 1, 120)).toBeCloseTo(0.012);
  expect(perBookQty("PAGE", 1000, 1, null)).toBeNull();
  expect(perBookQty("BOOK", 250, 1, 120)).toBeCloseTo(0.004);
  expect(perBookQty(null, null, 2, 120)).toBe(2);
});

describe("cost price", () => {
  it("paper and ink by pages, glue by books, a cover per book; the latest purchase price counts", async () => {
    const paper = await material("A4 qog‘oz", "pachka", "PAGE", "1000", "10", "450000");   // 45 000 / pachka
    const ink = await material("Kartrij", "dona", "PAGE", "10000", "1", "300000");          // 300 000 / kartrij
    const glue = await material("Kley", "kg", "BOOK", "250", "1", "50000");                 // 50 000 / kg
    const cover = await material("Muqova", "dona", "", "", "100", "200000");                // 2 000 / dona
    for (const itemId of [paper, ink, glue, cover]) await rc({ action: "addLine", bookId: f.book1, itemId, factor: "1" });
    let c = await getBookCost(I(), f.book1);
    // 120 p: paper 120/1000×45 000 = 5 400; ink 120/10 000×300 000 = 3 600; glue 50 000/250 = 200; cover 2 000 → 11 200 so‘m
    expect(c.costTiyin).toBe(1_120_000);
    expect(c.complete).toBe(true);
    expect(c.lines.find((l) => l.itemId === glue)?.perBook).toBeCloseTo(0.004);
    // the material list shows the rule and the last price
    expect((await getWarehouse(I(), "MATERIAL")).items.find((i) => i.id === ink)).toMatchObject({ basis: "PAGE", yieldQty: 10000, unitPriceTiyin: 30_000_000 });

    await wh({ action: "in", itemId: paper, qty: "10", cost: "500000", date: today, toFinance: { account: "CASH", categoryId: cat } }); // paper is now 50 000
    c = await getBookCost(I(), f.book1);
    expect(c.costTiyin).toBe(1_180_000);
    // two covers
    await rc({ action: "setFactor", id: c.lines.find((l) => l.itemId === cover)!.id, factor: "2" });
    expect((await getBookCost(I(), f.book1)).costTiyin).toBe(1_380_000);
    expect((await bookCosts(I())).get(f.book1)).toEqual({ costTiyin: 1_380_000, complete: true });
  });

  it("missing page count or price is reported; the total counts what is known", async () => {
    const ink = await material("Kartrij", "dona", "PAGE", "10000", "1", "300000");
    const glue = await material("Kley", "kg", "BOOK", "250", "0", null); // never bought
    await rc({ action: "addLine", bookId: f.book1, itemId: ink, factor: "1" });
    await rc({ action: "addLine", bookId: f.book1, itemId: glue, factor: "1" });
    let c = await getBookCost(I(), f.book1);
    expect(c).toMatchObject({ costTiyin: 360_000, complete: false, missing: ["price"] });
    const m = new pg.Client({ connectionString: migratorUrl() });
    await m.connect(); await m.query("update books set pages = null where id = $1", [f.book1]); await m.end();
    c = await getBookCost(I(), f.book1);
    expect(c.missing.sort()).toEqual(["pages", "price"]);
  });

  it("copy from another book; apply to books without a recipe (nobody's recipe overwritten)", async () => {
    const ink = await material("Kartrij", "dona", "PAGE", "10000", "1", "300000");
    const cover = await material("Muqova", "dona", "", "", "10", "20000");
    await rc({ action: "addLine", bookId: f.book1, itemId: ink, factor: "1" });
    await rc({ action: "addLine", bookId: f.book1, itemId: cover, factor: "1" });
    expect(await err(rc({ action: "addLine", bookId: f.book1, itemId: ink, factor: "1" }))).toBe("exists");
    await rc({ action: "addLine", bookId: f.book2, itemId: cover, factor: "3" });
    // book2 already has a recipe → applyToAll leaves it alone
    expect(await applyRecipeAction(I(), recipeAction.parse({ action: "applyToAll", fromBookId: f.book1 }))).toEqual({ books: 0 });
    await rc({ action: "copyFrom", bookId: f.book2, fromBookId: f.book1 });
    expect((await getBookCost(I(), f.book2)).lines.map((l) => [l.name, l.factor]).sort()).toEqual([["Kartrij", 1], ["Muqova", 1]]);
    const line = (await getBookCost(I(), f.book2)).lines[0].id;
    await rc({ action: "removeLine", id: line });
    expect((await getBookCost(I(), f.book2)).lines).toHaveLength(1);
    expect(await err(rc({ action: "copyFrom", bookId: f.book1, fromBookId: f.book1 }))).toBe("invalid");
  });
});

describe("rules", () => {
  it("only materials go into a recipe; customers see nothing; a bad rule is refused", async () => {
    await wh({ action: "addBook", bookId: f.book1, minQty: "0" });
    const bookItem = (await getWarehouse(I(), "BOOK")).items[0].id;
    expect(await err(rc({ action: "addLine", bookId: f.book1, itemId: bookItem, factor: "1" }))).toBe("not_found");
    await expectPgError(withContext(I(), (db) => db.query("insert into book_recipe(book_id, item_id) values ($1, $2)", [f.book1, bookItem])), { code: "23514" });
    expect((await withContext(A(), (db) => db.query("select * from book_recipe"))).rowCount).toBe(0);
    await wh({ action: "addMaterial", name: "Kley", unit: "kg", minQty: "0" });
    const glue = (await getWarehouse(I(), "MATERIAL")).items[0].id;
    await expectPgError(withContext(A(), (db) => db.query("insert into book_recipe(book_id, item_id) values ($1, $2)", [f.book1, glue])), PG.rls);
    expect(await err(wh({ action: "editItem", id: glue, minQty: "0", isActive: true, usageBasis: "BOOK", usageYield: "0" }))).toBe("invalid");
    expect(recipeAction.safeParse({ action: "addLine", bookId: f.book1, itemId: glue, factor: "0" }).success).toBe(false);
  });
});

describe("2nd step: monthly check (PO 19.11.2026)", () => {
  it("expected by recipes × printed copies vs actual (used + shortage from counting); suggests a corrected rule", async () => {
    const { changeOrderStatus, orderInput, placeOrder, statusInput } = await import("@/lib/services/orders");
    const { usageCheck } = await import("@/lib/services/bookCost");
    const ink = await material("Kartrij", "dona", "PAGE", "10000", "5", "1500000");   // 1 kartrij ≈ 10 000 bet
    const glue = await material("Kley", "kg", "BOOK", "250", "4", "200000");          // 1 kg ≈ 250 kitob
    await rc({ action: "addLine", bookId: f.book1, itemId: ink, factor: "1" });
    await rc({ action: "addLine", bookId: f.book1, itemId: glue, factor: "1" });
    // 500 copies × 120 pages = 60 000 pages → expected 6 kartrij, 2 kg kley
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 500 }] }));
    for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]] as const)
      await changeOrderStatus(I(), id, statusInput.parse({ from, to }));
    // the warehouse: 5 kartrij used (OUT), then a count found 2 fewer than written → 7 used in all; glue counted exactly as expected
    await wh({ action: "out", itemId: ink, qty: "3", date: today });
    await wh({ action: "count", itemId: ink, counted: "0", expected: "2", date: today, note: "oy oxiri sanash" });
    await wh({ action: "out", itemId: glue, qty: "2", date: today });

    const c = await usageCheck(I(), { from: today.slice(0, 8) + "01", to: today });
    expect(c).toMatchObject({ copies: 500, pages: 60000, booksNoRecipe: 0, booksNoPages: 0 });
    const inkRow = c.rows.find((r) => r.itemId === ink)!, glueRow = c.rows.find((r) => r.itemId === glue)!;
    expect(inkRow.expected).toBeCloseTo(6);
    expect(inkRow.actual).toBeCloseTo(5);
    expect(inkRow.diffPct).toBeCloseTo(-1 / 6);
    expect(inkRow.suggestedYield).toBe(12000); // 10 000 × 6 / 5
    expect(glueRow).toMatchObject({ expected: 2, actual: 2, diffPct: 0 });

    // apply the suggestion → the rule and the cost price change
    const before = (await getBookCost(I(), f.book1)).costTiyin;
    await wh({ action: "setRule", id: ink, usageBasis: "PAGE", usageYield: "12000" });
    expect((await getWarehouse(I(), "MATERIAL")).items.find((i) => i.id === ink)?.yieldQty).toBe(12000);
    expect((await getBookCost(I(), f.book1)).costTiyin).toBeLessThan(before);
    // another period: nothing printed, nothing used
    expect((await usageCheck(I(), { from: "2026-01-01", to: "2026-01-31" })).rows).toEqual([]);
    await expect(usageCheck(A(), { from: today, to: today })).rejects.toThrow();
  });
});

describe("order profit (PO 29.11.2026)", () => {
  it("sales − materials (recipe × copies) − production pay; a book without a recipe marks the sum incomplete; the report adds it up", async () => {
    const { placeOrder, orderInput, changeOrderStatus, statusInput } = await import("@/lib/services/orders");
    const { orderProfits, profitReport } = await import("@/lib/services/bookCost");
    const ink = await material("Kartrij", "dona", "PAGE", "10000", "1", "300000");   // 120 p → 3 600 so‘m a book
    const cover = await material("Muqova", "dona", "", "", "100", "200000");         // 2 000 so‘m a book
    for (const itemId of [ink, cover]) await rc({ action: "addLine", bookId: f.book1, itemId, factor: "1" });
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 10 }] }));
    // a NEW order has no sale yet
    expect((await orderProfits(I(), [id])).get(id)).toMatchObject({ salesTiyin: 0 });
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    const o = (await m.query("select total_tiyin from orders where id = $1", [id])).rows[0];
    const item = (await m.query("select id from order_items where order_id = $1", [id])).rows[0].id;
    await m.query(`insert into production_work(order_item_id, order_id, stage, worker_id, format_code, pages, copies, rate_tiyin, amount_tiyin, work_date, is_test, created_by)
                   values ($1, $2, 'COVER', $3, 'A4', 120, 10, 15000, 150000, current_date, true, $3)`, [item, id, f.admin]);
    await m.query("update books set is_active = true where id = $1", [f.book2]); // a book without a recipe
    await m.end();
    const p = (await orderProfits(I(), [id])).get(id)!;
    expect(p).toMatchObject({ salesTiyin: Number(o.total_tiyin), materialsTiyin: 5_600_000, payTiyin: 150_000, complete: true });
    expect(p.profitTiyin).toBe(Number(o.total_tiyin) - 5_600_000 - 150_000);
    // a second book without a recipe: still counted, but «incomplete»
    const { id: id2 } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book2, quantity: 1 }] }));
    await changeOrderStatus(I(), id2, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    expect((await orderProfits(I(), [id2])).get(id2)!.complete).toBe(false);
    const r = await profitReport(I(), { from: today, to: today });
    expect(r.orders).toBeGreaterThanOrEqual(2);
    expect(r.incomplete).toBeGreaterThanOrEqual(1);
    const b1 = r.books.find((b) => b.copies === 10)!;
    expect(b1.costTiyin).toBe(5_600_000 + 150_000);
    expect(r.totals.profitTiyin).toBe(r.totals.salesTiyin - r.totals.materialsTiyin - r.totals.payTiyin);
    await expect(orderProfits(A(), [id])).rejects.toBeInstanceOf(BookCostError);
  });
});
