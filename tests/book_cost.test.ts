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
