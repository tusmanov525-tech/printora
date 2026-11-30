/** PO 30.11.2026: «Narxlarni tekshirish» — price against today's cost, thin margins, a suggested price. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { applyRecipeAction, applyPriceCheckAction, priceCheck, priceCheckAction, recipeAction, suggestPrice } from "@/lib/services/bookCost";
import { applyWarehouseAction, getWarehouse, warehouseAction } from "@/lib/services/warehouse";
import { todayYmd } from "@/lib/services/finance";
import { buildOwnerReport, ownerReportText } from "@/lib/services/ownerReport";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let cat: string;
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  const r = await c.query(sql, args);
  await c.end();
  return r;
}
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  await asMigrator("delete from book_recipe"); await asMigrator("delete from wh_items");
  await asMigrator("update books set pages = 120, price_tiyin = 220000 where id = $1", [f.book1]); // 2 200 so‘m
  await asMigrator("update site_settings set min_margin_pct = 25 where id = 1");
  cat = (await asMigrator("select id from finance_categories where kind = 'EXPENSE' limit 1")).rows[0].id;
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = todayYmd();
const wh = (a: Record<string, unknown>) => applyWarehouseAction(I(), warehouseAction.parse(a), { canFinance: true });
async function coverRecipe() {
  await wh({ action: "addMaterial", name: "Muqova", unit: "dona", minQty: "0" });
  const id = (await getWarehouse(I(), "MATERIAL")).items.find((i) => i.name === "Muqova")!.id;
  await wh({ action: "editItem", id, minQty: "0", isActive: true, usageBasis: "", usageYield: "" });
  await wh({ action: "in", itemId: id, qty: "100", cost: "200000", date: today, toFinance: { account: "CASH", categoryId: cat } }); // 2 000 so‘m a cover
  await applyRecipeAction(I(), recipeAction.parse({ action: "addLine", bookId: f.book1, itemId: id, factor: "1" }));
}

describe("price check", () => {
  it("2 200 so‘m against a 2 000 so‘m cost = 9.1% → below 25%; suggested 3 000 so‘m; setting it changes only the price", async () => {
    await coverRecipe();
    const r = (await priceCheck(I())).rows.find((x) => x.bookId === f.book1)!;
    expect(r).toMatchObject({ costTiyin: 200000, complete: true, marginPct: 9.1, level: "LOW", suggestedTiyin: 300000 });
    expect(ownerReportText(await buildOwnerReport(I(), today))).toContain("kitob foydasi 25% dan past");
    await applyPriceCheckAction(I(), priceCheckAction.parse({ action: "setPrice", bookId: f.book1, priceTiyin: 300000 }));
    const after = (await priceCheck(I())).rows.find((x) => x.bookId === f.book1)!;
    expect(after).toMatchObject({ priceTiyin: 300000, level: "OK" });
    const hist = await withContext(I(), (db) => db.query("select price_tiyin from book_prices where book_id = $1 order by valid_from desc, price_tiyin desc limit 1", [f.book1]));
    expect(Number(hist.rows[0].price_tiyin)).toBe(300000);
  });

  it("below cost = a loss; production pay counts; no recipe = unknown; the wanted margin is the Owner's", async () => {
    await coverRecipe();
    await asMigrator("update books set price_tiyin = 150000 where id = $1", [f.book1]);
    expect((await priceCheck(I())).rows.find((x) => x.bookId === f.book1)!.level).toBe("LOSS");
    await asMigrator("insert into pay_rates(stage, format_code, rate_tiyin) values ('PRINT', 'A4', 10) on conflict (stage, format_code) do update set rate_tiyin = 10"); // (resetDb's cascade may have emptied the rates) // 0.10 so‘m a page
    expect((await priceCheck(I())).rows.find((x) => x.bookId === f.book1)!).toMatchObject({ payTiyin: 1200, costTiyin: 201200 });
    await asMigrator("update pay_rates set rate_tiyin = 0 where stage = 'PRINT'");
    await asMigrator("delete from book_recipe");
    expect((await priceCheck(I())).rows.find((x) => x.bookId === f.book1)!).toMatchObject({ level: "UNKNOWN", suggestedTiyin: null });
    await applyPriceCheckAction(I(), priceCheckAction.parse({ action: "setMargin", minMarginPct: "40" }));
    expect((await priceCheck(I())).minMarginPct).toBe(40);
    expect(suggestPrice(200000, 40)).toBe(400000); // 2 000 / 0.6 = 3 333 → 4 000
    await expect(priceCheck(A())).rejects.toThrow();
  });
});
