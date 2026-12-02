/**
 * 026_paper_types (PO 19.11.2026): the customer chooses the paper; a dearer paper adds «+X so'm per page».
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, getOrder, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { applyPaperAction, listPaperTypes, paperAction, PaperError } from "@/lib/services/paper";
import { getProductionQueue } from "@/lib/services/production";
import { applyWarehouseAction, getWarehouse, warehouseAction } from "@/lib/services/warehouse";
import { getBookCost, usageCheck } from "@/lib/services/bookCost";
import { todayYmd } from "@/lib/services/finance";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let A4: string, A5: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("update books set paper_type_id = null");
  await c.query("delete from paper_types"); await c.query("delete from book_recipe"); await c.query("delete from wh_items");
  await c.query("update books set pages = 120 where id = $1", [f.book1]);
  // resetDb truncates users with CASCADE, which in the test database also empties the calculator items and, through
  // the cover link (028), the formats — put them back as the migrations create them
  await c.query("insert into price_items(kind, name, sort) values ('COVER', 'A3 muqova', 10), ('COVER', 'A4 muqova', 20) on conflict do nothing");
  await c.query(`insert into book_formats(code, price_pct, sheet_share, is_default, is_active, sort, cover_item_id) values
      ('A4', 100, 1, true, true, 1, (select id from price_items where kind = 'COVER' and name = 'A3 muqova' limit 1)),
      ('A5', 100, 0.5, false, false, 2, (select id from price_items where kind = 'COVER' and name = 'A4 muqova' limit 1))
    on conflict (code) do nothing`);
  await c.query("delete from price_item_prices");
  await c.query("update book_formats set price_pct = 100, is_active = (code = 'A4'), cover_item_id = (select id from price_items where kind = 'COVER' and name = (case code when 'A4' then 'A3 muqova' else 'A4 muqova' end) limit 1)");
  A4 = (await c.query("select id from book_formats where code = 'A4'")).rows[0].id;
  A5 = (await c.query("select id from book_formats where code = 'A5'")).rows[0].id;
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = todayYmd();
const pa = (a: Record<string, unknown>) => applyPaperAction(I(), paperAction.parse(a.action === "save" ? { formatId: A4, ...a } : a));
const err = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof PaperError ? e.code : (e as Error).message; } };
const byName = async (name: string) => (await listPaperTypes(I())).find((p) => p.name === name)!;
const order = (items: Record<string, unknown>[]) => placeOrder(A(), f.orgA, orderInput.parse({ items }));

describe("paper types", () => {
  it("the first one is the default; the default cannot be hidden; one default only", async () => {
    await pa({ action: "save", name: "A4 ofset 80 g", surchargePerPage: "0", isActive: true });
    await pa({ action: "save", name: "A4 bo‘r 115 g", surchargePerPage: "50", isActive: true });
    expect(await err(pa({ action: "save", name: " a4 OFSET 80 g ", surchargePerPage: "0", isActive: true }))).toBe("name_taken");
    const ofset = await byName("A4 ofset 80 g"), bor = await byName("A4 bo‘r 115 g");
    expect(ofset.isDefault).toBe(true);
    expect(bor).toMatchObject({ isDefault: false, surchargePerPageTiyin: 5000 });
    expect(await err(pa({ action: "save", id: ofset.id, name: ofset.name, surchargePerPage: "0", isActive: false }))).toBe("invalid");
    await pa({ action: "setDefault", id: bor.id });
    expect((await listPaperTypes(I())).filter((p) => p.isDefault).map((p) => p.name)).toEqual(["A4 bo‘r 115 g"]);
    expect(paperAction.safeParse({ action: "save", formatId: A4, name: "X qog‘oz", surchargePerPage: "20000", isActive: true }).success).toBe(false); // > 10 000 so‘m a page
  });

  it("price: chosen paper, else the book's recommended, else the default; fixed in the order; shown on the order and at the press", async () => {
    await pa({ action: "save", name: "A4 ofset 80 g", surchargePerPage: "0", isActive: true });
    await pa({ action: "save", name: "A4 bo‘r 115 g", surchargePerPage: "50", isActive: true });
    const bor = await byName("A4 bo‘r 115 g");
    // chosen: 35 000 + 120 × 50 = 41 000 so‘m
    const o1 = await order([{ bookId: f.book1, quantity: 2, paperTypeId: bor.id }]);
    expect(o1.totalTiyin).toBe(8_200_000);
    const got = await getOrder(A(), o1.id);
    expect(got!.items[0]).toMatchObject({ unitTiyin: 4_100_000, paperName: "A4 bo‘r 115 g", paperSurchargeTiyin: 600_000 });
    // default (no surcharge)
    const o2 = await order([{ bookId: f.book1, quantity: 1 }]);
    expect(o2.totalTiyin).toBe(3_500_000);
    expect((await getOrder(A(), o2.id))!.items[0].paperName).toBe("A4 ofset 80 g");
    // the book recommends the dearer paper
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    await m.query("update books set paper_type_id = $2 where id = $1", [f.book1, bor.id]); await m.end();
    expect((await order([{ bookId: f.book1, quantity: 1 }])).totalTiyin).toBe(4_100_000);
    // a later surcharge change does not touch placed orders
    await pa({ action: "save", id: bor.id, name: bor.name, surchargePerPage: "100", isActive: true });
    expect((await getOrder(A(), o1.id))!.totalTiyin).toBe(8_200_000);
    // a hidden paper cannot be chosen
    await pa({ action: "save", id: bor.id, name: bor.name, surchargePerPage: "100", isActive: false });
    await expect(order([{ bookId: f.book1, quantity: 1, paperTypeId: bor.id }])).rejects.toThrow(/qog‘oz/);
    // the press sees the paper
    await changeOrderStatus(I(), o1.id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    const q = await getProductionQueue(I());
    expect(q.waiting.find((x) => x.id === o1.id)!.items[0].title).toBe("Book 1 · A4 · A4 bo‘r 115 g");
  });

  it("customers see only active paper types and cannot change them", async () => {
    await pa({ action: "save", name: "A4 ofset 80 g", surchargePerPage: "0", isActive: true });
    await pa({ action: "save", name: "A4 bo‘r 115 g", surchargePerPage: "50", isActive: false });
    expect((await listPaperTypes(A())).map((p) => p.name)).toEqual(["A4 ofset 80 g"]);
    await expectPgError(withContext(A(), (db) => db.query("insert into paper_types(name) values ('Hack')")), PG.rls);
    await expect(applyPaperAction(A(), paperAction.parse({ action: "save", formatId: A4, name: "Hack qog‘oz", surchargePerPage: "0", isActive: true }))).rejects.toThrow(PaperError);
  });
});

describe("cost price follows the paper", () => {
  it("the book's cost uses its recommended / default paper; the monthly check counts the paper chosen in orders", async () => {
    const wh = (a: Record<string, unknown>) => applyWarehouseAction(I(), warehouseAction.parse(a), { canFinance: true });
    const c = new pg.Client({ connectionString: migratorUrl() }); await c.connect();
    const cat = (await c.query("select id from finance_categories where kind = 'EXPENSE' limit 1")).rows[0].id; await c.end();
    await wh({ action: "addMaterial", name: "Ofset qog‘oz", unit: "pachka", minQty: "0" });
    const item = (await getWarehouse(I(), "MATERIAL")).items[0].id;
    await wh({ action: "setRule", id: item, usageBasis: "PAGE", usageYield: "1000" });
    await wh({ action: "in", itemId: item, qty: "10", cost: "450000", date: today, toFinance: { account: "CASH", categoryId: cat } });
    await pa({ action: "save", name: "A4 ofset 80 g", itemId: item, surchargePerPage: "0", isActive: true });
    const cost = await getBookCost(I(), f.book1);
    expect(cost.lines[0]).toMatchObject({ id: "paper", name: "A4 ofset 80 g", paper: true });
    expect(cost.costTiyin).toBe(540_000); // 120 / 1000 × 45 000 = 5 400 so‘m
    // a paper material is not offered for recipes
    expect(cost.materials.find((m) => m.id === item)?.isPaper).toBe(true);
    // monthly check: 10 copies × 120 pages on the chosen paper → 1.2 pachka expected
    const { id } = await order([{ bookId: f.book1, quantity: 10 }]);
    for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]] as const)
      await changeOrderStatus(I(), id, statusInput.parse({ from, to }));
    const u = await usageCheck(I(), { from: today.slice(0, 8) + "01", to: today });
    expect(u.rows.find((r) => r.itemId === item)?.expected).toBeCloseTo(1.2);
  });

  it("PO 02.12.2026: paper bought by the sheet with no usage rule — 180 pages = 90 sheets a copy, not «1 a book»; a pachka of 500 sheets the same", async () => {
    const wh = (x: Record<string, unknown>) => applyWarehouseAction(I(), warehouseAction.parse(x), { canFinance: true });
    const c = new pg.Client({ connectionString: migratorUrl() }); await c.connect();
    const cat = (await c.query("select id from finance_categories where kind = 'EXPENSE' limit 1")).rows[0].id;
    await c.query("update books set pages = 180 where id = $1", [f.book1]);
    await wh({ action: "addMaterial", name: "A4 ofset dona", unit: "dona", minQty: "0" });
    const item = (await getWarehouse(I(), "MATERIAL")).items[0].id;
    await wh({ action: "in", itemId: item, qty: "1000", cost: "80000", date: today, toFinance: { account: "CASH", categoryId: cat } }); // 80 so‘m a sheet
    await pa({ action: "save", name: "A4 ofset 80 g", itemId: item, surchargePerPage: "0", isActive: true });
    let cost = await getBookCost(I(), f.book1);
    expect(cost.lines[0]).toMatchObject({ id: "paper", sheets: 90, sheetsPerUnit: 1, perBook: 90 });
    expect(cost.costTiyin).toBe(720_000); // 90 × 80 = 7 200 so‘m (it was 80 so‘m)
    // the same paper counted in pachka of 500 sheets at 40 000 so‘m → 90 / 500 × 40 000 = 7 200 so‘m
    await wh({ action: "addMaterial", name: "A4 ofset pachka", unit: "pachka", minQty: "0" });
    const pack = (await getWarehouse(I(), "MATERIAL")).items.find((i) => i.name === "A4 ofset pachka")!.id;
    await wh({ action: "in", itemId: pack, qty: "2", cost: "80000", date: today, toFinance: { account: "CASH", categoryId: cat } });
    await c.query("update wh_items set sheets_per_unit = 500 where id = $1", [pack]);
    await c.query("update paper_types set item_id = $1", [pack]); await c.end();
    cost = await getBookCost(I(), f.book1);
    expect(cost.costTiyin).toBe(720_000);
    expect(cost).toMatchObject({ pay: [], payTiyin: 0, totalTiyin: 720_000 }); // no rates yet
    // PO 02.12.2026: the copy also costs the production pay — 5 so‘m a page + 500 so‘m the cover; a share nobody gets is not counted
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    await m.query("delete from pay_rates");
    await m.query("insert into pay_rates(stage, format_code, rate_tiyin) values ('PRINT', 'A4', 500), ('COVER', 'A4', 50000), ('HEAD', 'A4', 200)");
    await m.end();
    cost = await getBookCost(I(), f.book1);
    expect(cost.pay.map((p) => [p.stage, p.costTiyin])).toEqual([["PRINT", 90_000], ["COVER", 50_000]]);
    expect(cost.totalTiyin).toBe(720_000 + 140_000); // 7 200 + 900 + 500 = 8 600 so‘m
  });
});

describe("027: A4 / A5 (PO 19.11.2026)", () => {
  it("A5 = the percentage PRINTORA sets of the A4 price, plus its own paper; offered only when switched on", async () => {
    await pa({ action: "save", name: "Ofset 80 g", surchargePerPage: "0", isActive: true });                  // A4 default
    await pa({ action: "save", formatId: A5, name: "Ofset 80 g (A5)", surchargePerPage: "0", isActive: true }); // A5 default
    await pa({ action: "save", formatId: A5, name: "Bo‘r 115 g (A5)", surchargePerPage: "50", isActive: true });
    const a5bor = await byName("Bo‘r 115 g (A5)");
    expect((await listPaperTypes(I())).filter((p) => p.isDefault).map((p) => p.name).sort()).toEqual(["Ofset 80 g", "Ofset 80 g (A5)"]); // one default per format
    // A5 is still switched off: its paper cannot be ordered
    await expect(order([{ bookId: f.book1, quantity: 1, paperTypeId: a5bor.id }])).rejects.toThrow(/qog‘oz/);
    expect(await err(applyPaperAction(I(), paperAction.parse({ action: "setFormat", id: A4, pricePct: "80", isActive: true })))).toBe("invalid"); // A4 is always 100%
    await applyPaperAction(I(), paperAction.parse({ action: "setFormat", id: A5, pricePct: "70", isActive: true }));
    // 35 000 × 70% = 24 500 + 120 × 50 = 6 000 → 30 500 so‘m
    const o = await order([{ bookId: f.book1, quantity: 2, paperTypeId: a5bor.id }]);
    expect(o.totalTiyin).toBe(6_100_000);
    expect((await getOrder(A(), o.id))!.items[0]).toMatchObject({ unitTiyin: 3_050_000, formatCode: "A5", formatPct: 70, paperName: "Bo‘r 115 g (A5)" });
    // without a choice: A4 default, full price
    expect((await order([{ bookId: f.book1, quantity: 1 }])).totalTiyin).toBe(3_500_000);
    expect(paperAction.safeParse({ action: "setFormat", id: A5, pricePct: "5", isActive: true }).success).toBe(false);
    // the press sees the format
    await changeOrderStatus(I(), o.id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    expect((await getProductionQueue(I())).waiting.find((x) => x.id === o.id)!.items[0].title).toBe("Book 1 · A5 · Bo‘r 115 g (A5)");
  });
});

describe("028: the cover by format (PO 19.11.2026)", () => {
  it("A4 adds the A3 cover, A5 the A4 cover — at today's calculator price; fixed in the order", async () => {
    await pa({ action: "save", name: "Ofset 80 g", surchargePerPage: "0", isActive: true });
    await pa({ action: "save", formatId: A5, name: "Ofset 80 g (A5)", surchargePerPage: "0", isActive: true });
    await applyPaperAction(I(), paperAction.parse({ action: "setFormat", id: A5, pricePct: "70", isActive: true }));
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    const cover = async (name: string, som: number) => {
      const id = (await m.query("select id from price_items where kind = 'COVER' and name = $1", [name])).rows[0].id;
      await m.query("insert into price_item_prices(item_id, price_tiyin, valid_from, set_by) values ($1, $2, current_date - 1, $3)", [id, som * 100, f.admin]);
    };
    await cover("A3 muqova", 4000); await cover("A4 muqova", 2500); await m.end();
    // A4 (default): 35 000 + A3 cover 4 000
    const o1 = await order([{ bookId: f.book1, quantity: 1 }]);
    expect(o1.totalTiyin).toBe(3_900_000);
    expect((await getOrder(A(), o1.id))!.items[0]).toMatchObject({ coverName: "A3 muqova", coverTiyin: 400_000 });
    // A5: 35 000 × 70% = 24 500 + A4 cover 2 500
    const a5 = (await listPaperTypes(I())).find((p) => p.formatCode === "A5")!;
    expect((await order([{ bookId: f.book1, quantity: 2, paperTypeId: a5.id }])).totalTiyin).toBe(5_400_000);
    // the owner can switch a format's cover off (A4 keeps 100%)
    await applyPaperAction(I(), paperAction.parse({ action: "setFormat", id: A4, pricePct: "100", isActive: true, coverItemId: "" }));
    expect((await order([{ bookId: f.book1, quantity: 1 }])).totalTiyin).toBe(3_500_000);
    expect((await getOrder(A(), o1.id))!.totalTiyin).toBe(3_900_000); // placed orders keep their price
  });
});
