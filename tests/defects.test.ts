/** 051_production_defects (PO 30.11.2026): «Brak» — spoiled copies take their paper and lower the profit. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { applyPaperAction, paperAction } from "@/lib/services/paper";
import { applyWarehouseAction, getWarehouse, warehouseAction } from "@/lib/services/warehouse";
import { todayYmd } from "@/lib/services/finance";
import { orderProfits } from "@/lib/services/bookCost";
import { defectInput, defectReport, defectVoidInput, orderDefects, recordDefect, voidDefect } from "@/lib/services/defects";
import { monthSummary, monthSummaryText } from "@/lib/services/monthSummary";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let A4: string, cat: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("update books set paper_type_id = null");
  await c.query("delete from paper_types"); await c.query("delete from book_recipe"); await c.query("delete from wh_items");
  await c.query("update books set pages = 100 where id = $1", [f.book1]);
  await c.query(`insert into book_formats(code, price_pct, sheet_share, is_default, is_active, sort) values ('A4', 100, 1, true, true, 1), ('A5', 100, 0.5, false, false, 2) on conflict (code) do nothing`);
  await c.query("update book_formats set price_pct = 100, is_active = true, cover_item_id = null");
  A4 = (await c.query("select id from book_formats where code = 'A4'")).rows[0].id;
  cat = (await c.query("select id from finance_categories where kind = 'EXPENSE' limit 1")).rows[0].id;
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = todayYmd();
const wh = (a: Record<string, unknown>) => applyWarehouseAction(I(), warehouseAction.parse(a), { canFinance: true });
async function setupPaper() {
  await wh({ action: "addMaterial", name: "Ofset qog‘oz", unit: "pachka", minQty: "0" });
  const item = (await getWarehouse(I(), "MATERIAL")).items[0].id;
  await wh({ action: "editItem", id: item, minQty: "0", isActive: true, sheetsPerUnit: "500" });
  await wh({ action: "in", itemId: item, qty: "2", cost: "90000", date: today, toFinance: { account: "CASH", categoryId: cat } }); // 1 000 sheets
  await applyPaperAction(I(), paperAction.parse({ action: "save", formatId: A4, name: "Ofset 80 g", itemId: item, surchargePerPage: "0", isActive: true }));
}
async function printing(qty: number) {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "CONFIRMED", to: "PRINTING" }));
  return id;
}
const stock = async () => (await getWarehouse(I(), "MATERIAL")).items[0].stock;

describe("defects (brak)", () => {
  it("3 spoiled copies take 150 more sheets from the warehouse; voiding gives them back", async () => {
    await setupPaper();
    const id = await printing(4); // 4 × 50 = 200 sheets = 0.4 pachka
    expect(await stock()).toBeCloseTo(1.6);
    const r = await recordDefect(I(), defectInput.parse({ orderId: id, bookId: f.book1, stage: "PRINT", qty: "3", reason: "printer g‘ijimladi" }));
    expect(r.warning).toBeNull();
    expect(await stock()).toBeCloseTo(1.3); // 150 sheets = 0.3 pachka
    const [d] = await orderDefects(I(), id);
    expect(d).toMatchObject({ qty: 3, stage: "PRINT", reason: "printer g‘ijimladi", by: "Admin", voidedAt: null });
    await voidDefect(I(), defectVoidInput.parse({ id: d.id, reason: "xato yozildi" }));
    expect(await stock()).toBeCloseTo(1.6);
    expect((await orderDefects(I(), id))[0].voidedAt).not.toBeNull();
  });

  it("the loss lowers the order's profit and shows in the month report", async () => {
    const id = await printing(5);
    const before = (await orderProfits(I(), [id])).get(id)!;
    const per = before.lines[0].perCopyTiyin;
    const r = await recordDefect(I(), defectInput.parse({ orderId: id, bookId: f.book1, stage: "COVER", qty: "2", reason: "muqova yirtildi" }));
    expect(r.costTiyin).toBe(Math.round((per * 2) / 100) * 100);
    expect(r.warning).toContain("qog‘oz chiqim qilinmadi"); // no paper type in this test
    const after = (await orderProfits(I(), [id])).get(id)!;
    expect(after.defectsTiyin).toBe(r.costTiyin);
    expect(after.profitTiyin).toBe(before.profitTiyin - r.costTiyin);
    const rep = await defectReport(I(), { from: today, to: today });
    expect(rep).toMatchObject({ qty: 2, costTiyin: r.costTiyin });
    expect(rep.byStage[0].stage).toBe("COVER");
    const m = await monthSummary(I(), today.slice(0, 7), today);
    expect(m.defects.qty).toBe(2);
    expect(monthSummaryText(m)).toContain("Brak: 2 dona");
  });

  it("only for an order in printing or later; staff only; records cannot be changed", async () => {
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    await expect(recordDefect(I(), defectInput.parse({ orderId: id, bookId: f.book1, stage: "PRINT", qty: "1", reason: "sinov uchun" }))).rejects.toThrow("bosmaga berilgan");
    await expect(recordDefect(A() as never, defectInput.parse({ orderId: id, bookId: f.book1, stage: "PRINT", qty: "1", reason: "sinov uchun" }))).rejects.toThrow();
    expect(defectInput.safeParse({ orderId: id, bookId: f.book1, stage: "PRINT", qty: "0", reason: "abc" }).success).toBe(false);
    await expect(withContext(I(), (db) => db.query("update production_defects set qty = 1"))).rejects.toThrow();
    await expect(withContext(I(), (db) => db.query("delete from production_defects"))).rejects.toThrow();
  });
});
