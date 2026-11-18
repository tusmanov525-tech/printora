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
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("update books set paper_type_id = null");
  await c.query("delete from paper_types"); await c.query("delete from book_recipe"); await c.query("delete from wh_items");
  await c.query("update books set pages = 120 where id = $1", [f.book1]);
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = todayYmd();
const pa = (a: Record<string, unknown>) => applyPaperAction(I(), paperAction.parse(a));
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
    expect(paperAction.safeParse({ action: "save", name: "X qog‘oz", surchargePerPage: "20000", isActive: true }).success).toBe(false); // > 10 000 so‘m a page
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
    expect(q.waiting.find((x) => x.id === o1.id)!.items[0].title).toBe("Book 1 · A4 bo‘r 115 g");
  });

  it("customers see only active paper types and cannot change them", async () => {
    await pa({ action: "save", name: "A4 ofset 80 g", surchargePerPage: "0", isActive: true });
    await pa({ action: "save", name: "A4 bo‘r 115 g", surchargePerPage: "50", isActive: false });
    expect((await listPaperTypes(A())).map((p) => p.name)).toEqual(["A4 ofset 80 g"]);
    await expectPgError(withContext(A(), (db) => db.query("insert into paper_types(name) values ('Hack')")), PG.rls);
    await expect(applyPaperAction(A(), paperAction.parse({ action: "save", name: "Hack qog‘oz", surchargePerPage: "0", isActive: true }))).rejects.toThrow(PaperError);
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
});
