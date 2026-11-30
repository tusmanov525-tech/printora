/** PO 30.11.2026: «Xarid rejasi» — stock against the queue and the usual use; how much to buy. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { applyPaperAction, paperAction } from "@/lib/services/paper";
import { applyWarehouseAction, getWarehouse, warehouseAction } from "@/lib/services/warehouse";
import { todayYmd } from "@/lib/services/finance";
import { purchasePlan } from "@/lib/services/purchasePlan";
import { todayActions } from "@/lib/services/todayActions";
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
async function confirmed(qty: number) {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  return id;
}

describe("purchase plan", () => {
  it("1 pachka left, 3 waiting in the queue → it runs out now; buy 3 (queue + two weeks of use − stock) at the last price", async () => {
    await wh({ action: "addMaterial", name: "Ofset qog‘oz", unit: "pachka", minQty: "0" });
    const item = (await getWarehouse(I(), "MATERIAL")).items[0].id;
    await wh({ action: "editItem", id: item, minQty: "0", isActive: true, sheetsPerUnit: "500" });
    await wh({ action: "in", itemId: item, qty: "2", cost: "90000", date: today, toFinance: { account: "CASH", categoryId: cat } }); // 45 000 a pachka
    await applyPaperAction(I(), paperAction.parse({ action: "save", formatId: A4, name: "Ofset 80 g", itemId: item, surchargePerPage: "0", isActive: true }));
    const printed = await confirmed(10); // 10 × 50 sheets = 1 pachka goes out when printing starts
    await changeOrderStatus(I(), printed, statusInput.parse({ from: "CONFIRMED", to: "PRINTING" }));
    await confirmed(30); // waiting: 1 500 sheets = 3 pachka
    const [r] = await purchasePlan(I(), today);
    expect(r).toMatchObject({ name: "Ofset qog‘oz", stock: 1, queued: 3, level: "URGENT", daysLeft: 0, buy: 3, lastPriceTiyin: 4_500_000, buyCostTiyin: 13_500_000 });
    expect(r.perDay).toBeCloseTo(1 / 30, 3);
    const a = (await todayActions(I(), today)).find((x) => x.key === "buy")!;
    expect(a).toMatchObject({ href: "/internal/purchase-plan" });
    expect(a.text).toContain("Ofset qog‘oz ≈ 0 kunga yetadi — 3 pachka oling");
  });

  it("plenty in stock and no use → nothing to buy; customers see nothing", async () => {
    await wh({ action: "addMaterial", name: "Kley", unit: "kg", minQty: "0" });
    const item = (await getWarehouse(I(), "MATERIAL")).items[0].id;
    await wh({ action: "in", itemId: item, qty: "50", cost: "500000", date: today, toFinance: { account: "CASH", categoryId: cat } });
    const [r] = await purchasePlan(I(), today);
    expect(r).toMatchObject({ stock: 50, queued: 0, perDay: 0, daysLeft: null, level: "IDLE", buy: 0, buyCostTiyin: null });
    expect(await purchasePlan(A(), today)).toEqual([]);
  });
});
