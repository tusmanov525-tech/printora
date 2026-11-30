/** PO 30.11.2026: «Birga bosish» — the same book (format, paper) waiting in several orders, with the paper it needs. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, setDueDate, statusInput } from "@/lib/services/orders";
import { applyPaperAction, paperAction } from "@/lib/services/paper";
import { applyWarehouseAction, getWarehouse, warehouseAction } from "@/lib/services/warehouse";
import { todayYmd } from "@/lib/services/finance";
import { printBatches } from "@/lib/services/printBatches";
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
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const today = todayYmd();
const wh = (a: Record<string, unknown>) => applyWarehouseAction(I(), warehouseAction.parse(a), { canFinance: true });
async function confirmed(ctx: ReturnType<typeof A>, orgId: string, qty: number) {
  const { id } = await placeOrder(ctx, orgId, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  return id;
}

describe("print batches", () => {
  it("the same book in two waiting orders → one batch: copies, the nearest due first, the paper against the stock", async () => {
    await wh({ action: "addMaterial", name: "Ofset qog‘oz", unit: "pachka", minQty: "0" });
    const item = (await getWarehouse(I(), "MATERIAL")).items[0].id;
    await wh({ action: "editItem", id: item, minQty: "0", isActive: true, sheetsPerUnit: "500" });
    await wh({ action: "in", itemId: item, qty: "2", cost: "90000", date: today, toFinance: { account: "CASH", categoryId: cat } }); // 1 000 sheets
    await applyPaperAction(I(), paperAction.parse({ action: "save", formatId: A4, name: "Ofset 80 g", itemId: item, surchargePerPage: "0", isActive: true }));

    const a = await confirmed(A(), f.orgA, 6);
    const b = await confirmed(B(), f.orgB, 4);
    await setDueDate(I(), b, "2099-01-10");
    const [batch] = await printBatches(I());
    expect(batch).toMatchObject({ bookId: f.book1, copies: 10, nearestDue: "2099-01-10", formatCode: "A4", paperName: "Ofset 80 g" });
    expect(batch.orders.map((o) => o.id)).toEqual([b, a]); // the one with a due date first
    expect(batch.paper).toMatchObject({ sheets: 500, needed: 1, stock: 2, enough: true }); // 10 × 50 sheets = 1 pachka

    await confirmed(A(), f.orgA, 30); // + 1 500 sheets → 4 pachka needed, 2 in stock
    const [big] = await printBatches(I());
    expect(big.copies).toBe(40);
    expect(big.paper).toMatchObject({ needed: 4, enough: false });
  });

  it("one order, or an order already printing, makes no batch; customers see nothing", async () => {
    const a = await confirmed(A(), f.orgA, 5);
    expect(await printBatches(I())).toEqual([]);
    const b = await confirmed(B(), f.orgB, 5);
    expect(await printBatches(I())).toHaveLength(1);
    await changeOrderStatus(I(), b, statusInput.parse({ from: "CONFIRMED", to: "PRINTING" }));
    expect(await printBatches(I())).toEqual([]);
    expect(await printBatches(A())).toEqual([]);
    expect(a).toBeTruthy();
  });
});

describe("production queue: test and real orders never mix (30.11.2026)", () => {
  it("in local test mode the queue shows only test orders; in normal mode only real ones", async () => {
    const { getProductionQueue } = await import("@/lib/services/production");
    const a = await confirmed(A(), f.orgA, 2); // fixtures are test data
    expect((await getProductionQueue(I())).waiting.some((o) => o.id === a)).toBe(true);
    vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "0");
    expect((await getProductionQueue(I())).waiting.some((o) => o.id === a)).toBe(false);
  });
});
