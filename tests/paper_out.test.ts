/**
 * 029_auto_paper_out (PO 19.11.2026): printing starts → the paper leaves the warehouse.
 * A4 = pages ÷ 2, A5 = pages ÷ 4, a remainder takes one more sheet; short stock warns but never stops printing.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { applyPaperAction, listPaperTypes, paperAction } from "@/lib/services/paper";
import { applyWarehouseAction, getWarehouse, warehouseAction } from "@/lib/services/warehouse";
import { orderPaper, sheetsInUnit, sheetsPerCopy } from "@/lib/services/paperOut";
import { getProductionQueue } from "@/lib/services/production";
import { todayYmd } from "@/lib/services/finance";
import { usageCheck } from "@/lib/services/bookCost";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let A4: string, A5: string, cat: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("update books set paper_type_id = null");
  await c.query("delete from paper_types"); await c.query("delete from book_recipe"); await c.query("delete from wh_items");
  await c.query("update books set pages = 101 where id = $1", [f.book1]);
  // resetDb's cascade empties the formats in the test database — put them back as the migrations create them
  await c.query(`insert into book_formats(code, price_pct, sheet_share, is_default, is_active, sort) values ('A4', 100, 1, true, true, 1), ('A5', 100, 0.5, false, false, 2) on conflict (code) do nothing`);
  await c.query("update book_formats set price_pct = 100, is_active = true, cover_item_id = null");
  A4 = (await c.query("select id from book_formats where code = 'A4'")).rows[0].id;
  A5 = (await c.query("select id from book_formats where code = 'A5'")).rows[0].id;
  cat = (await c.query("select id from finance_categories where kind = 'EXPENSE' limit 1")).rows[0].id;
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = todayYmd();
const wh = (a: Record<string, unknown>) => applyWarehouseAction(I(), warehouseAction.parse(a), { canFinance: true });
const pa = (a: Record<string, unknown>) => applyPaperAction(I(), paperAction.parse(a));
async function toPrinting(orderId: string) {
  await changeOrderStatus(I(), orderId, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  return changeOrderStatus(I(), orderId, statusInput.parse({ from: "CONFIRMED", to: "PRINTING" }));
}
const stock = async () => (await getWarehouse(I(), "MATERIAL")).items[0].stock;

it("sheets: A4 = pages ÷ 2, A5 = pages ÷ 4, a remainder takes one more sheet", () => {
  expect([sheetsPerCopy(101, 1), sheetsPerCopy(100, 1), sheetsPerCopy(101, 0.5), sheetsPerCopy(100, 0.5), sheetsPerCopy(1, 0.5)]).toEqual([51, 50, 26, 25, 1]);
  expect(sheetsInUnit(500, null, null)).toBe(500);
  expect(sheetsInUnit(null, "PAGE", 1000)).toBe(500);
  expect(sheetsInUnit(null, null, null)).toBe(1);
});

describe("printing takes the paper", () => {
  async function setup() {
    await wh({ action: "addMaterial", name: "Ofset qog‘oz", unit: "pachka", minQty: "0" });
    const item = (await getWarehouse(I(), "MATERIAL")).items[0].id;
    await wh({ action: "editItem", id: item, minQty: "0", isActive: true, sheetsPerUnit: "500" });
    await wh({ action: "in", itemId: item, qty: "2", cost: "90000", date: today, toFinance: { account: "CASH", categoryId: cat } }); // 1 000 sheets
    await pa({ action: "save", formatId: A4, name: "Ofset 80 g", itemId: item, surchargePerPage: "0", isActive: true });
    await pa({ action: "save", formatId: A5, name: "Ofset 80 g (A5)", itemId: item, surchargePerPage: "0", isActive: true });
    return item;
  }

  it("A4: 10 copies × 51 sheets = 510 sheets = 1.02 pachka out; recorded on the order", async () => {
    const item = await setup();
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 10 }] }));
    const r = await toPrinting(id);
    expect(r).toEqual({ status: "PRINTING", warnings: [] });
    expect(await stock()).toBeCloseTo(0.98);
    expect(await orderPaper(I(), id)).toEqual([{ itemName: "Ofset qog‘oz", unit: "pachka", sheets: 510, needed: 1.02, taken: 1.02, voided: false }]);
    const mv = (await getWarehouse(I(), "MATERIAL")).moves[0];
    expect(mv).toMatchObject({ kind: "OUT", qty: 1.02, itemId: item });
    expect(mv.note).toMatch(/OA-000001 — 510 varaq/);
  });

  it("A5 with short stock: what is there goes out, a warning, printing goes on", async () => {
    await setup();
    const a5 = (await listPaperTypes(I())).find((p) => p.formatCode === "A5")!;
    // 40 copies × 26 sheets = 1 040 sheets = 2.08 pachka, only 2 in stock
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 40, paperTypeId: a5.id }] }));
    const r = await toPrinting(id);
    expect(r.status).toBe("PRINTING");
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/yetmadi.*2,08 pachka.*1040 varaq.*chiqim qilindi 2 pachka/);
    expect(await stock()).toBe(0);
    expect((await orderPaper(I(), id))[0]).toMatchObject({ sheets: 1040, needed: 2.08, taken: 2 });
    expect((await getProductionQueue(I())).printing.find((o) => o.id === id)!.paperShort).toEqual(["Ofset qog‘oz: 0,08 pachka"]);
    // empty warehouse: nothing goes out, still recorded as short, still printing
    const o2 = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    const r2 = await toPrinting(o2.id);
    expect(r2.status).toBe("PRINTING");
    expect((await orderPaper(I(), o2.id))[0]).toMatchObject({ needed: 0.102, taken: 0 });
    // PO 25.11.2026: the usage check counts the paper the day printing started — needed vs what went out, and the stock left
    const u = await usageCheck(I(), { from: today, to: today });
    expect(u.copies).toBe(41);
    expect(u.rows.find((x) => x.name === "Ofset qog‘oz")).toMatchObject({ isPaper: true, expected: 2.182, actual: 2, stock: 0 });
  });

  it("a material's name and unit can be corrected (PO 25.11.2026: unit «500» → «varaq»)", async () => {
    await wh({ action: "addMaterial", name: "DOUBLE A", unit: "500", minQty: "0" });
    await wh({ action: "addMaterial", name: "Kley", unit: "kg", minQty: "0" });
    const item = (await getWarehouse(I(), "MATERIAL")).items.find((i) => i.name === "DOUBLE A")!;
    await wh({ action: "editItem", id: item.id, minQty: "0", isActive: true, name: "A4 DOUBLE A", unit: "varaq" });
    expect((await getWarehouse(I(), "MATERIAL")).items.find((i) => i.id === item.id)).toMatchObject({ name: "A4 DOUBLE A", unit: "varaq" });
    await expect(wh({ action: "editItem", id: item.id, minQty: "0", isActive: true, name: "kley" })).rejects.toMatchObject({ code: "name_taken" });
  });

  it("no paper types: nothing happens; a paper type not linked to the warehouse: a warning", async () => {
    const o1 = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    expect(await toPrinting(o1.id)).toEqual({ status: "PRINTING", warnings: [] });
    await pa({ action: "save", formatId: A4, name: "Bog‘lanmagan qog‘oz", surchargePerPage: "0", isActive: true });
    const o2 = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    const r = await toPrinting(o2.id);
    expect(r.status).toBe("PRINTING");
    expect(r.warnings[0]).toMatch(/Omborga bog‘lanmagan/);
  });
});
