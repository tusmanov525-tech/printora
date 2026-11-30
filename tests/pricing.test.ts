/**
 * 016_price_calculator (PO 14.11.2026): admin enters prices by hand; a new price counts from its date and never
 * changes earlier prices; services and quantity rules can be added or removed; customers only read.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { calculatePrice } from "@/lib/pricing";
import { applyPricingAction, getAdminTariff, getTariff, pricingAction, PricingError, todayTashkent } from "@/lib/services/pricing";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const act = (a: Record<string, unknown>) => applyPricingAction(I(), pricingAction.parse(a));
const day = (offset: number) => { const d = new Date(todayTashkent() + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
const idOf = async (name: string) => (await getAdminTariff(I())).items.find((i) => i.name === name)!.id;
async function asOwner(sql: string, params: unknown[]) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try { await c.query(sql, params); } finally { await c.end(); }
}

describe("calculation", () => {
  const items = [
    { id: "p1", kind: "PAGE" as const, name: "A5 oq-qora bet", priceTiyin: 25000 },   // 250 so'm
    { id: "p2", kind: "PAGE" as const, name: "A5 rangli bet", priceTiyin: 100000 },   // 1 000 so'm
    { id: "c1", kind: "COVER" as const, name: "A4 muqova", priceTiyin: 500000 },      // 5 000 so'm
    { id: "x1", kind: "EXTRA" as const, name: "Narxsiz", priceTiyin: null },
  ];
  const rules = [
    { id: "r1", minCopies: 100, discountPercent: 0, note: "Namangan viloyati bo‘yicha yetkazib berish bepul" },
    { id: "r2", minCopies: 500, discountPercent: 5, note: null },
  ];
  it("per copy = pages × page price + per-copy services; total = per copy × copies", () => {
    const r = calculatePrice(items, rules, { pages: { p1: 96, p2: 4 }, chosen: ["c1"], copies: 50 });
    expect(r.perCopyTiyin).toBe(96 * 25000 + 4 * 100000 + 500000); // 33 000 so'm
    expect([r.subtotalTiyin, r.discountTiyin, r.totalTiyin, r.notes]).toEqual([165_000_000, 0, 165_000_000, []]);
  });
  it("PO 19.11.2026: the chosen paper adds its surcharge for every page; 30.11: inside each page line, never a second paper line", () => {
    const r = calculatePrice(items, rules, { pages: { p1: 96, p2: 4 }, chosen: ["c1"], copies: 10, paper: { name: "bo‘r 115 g", perPageTiyin: 5000 } });
    expect(r.lines.filter((l) => /bo‘r/.test(l.name))).toHaveLength(2); // the two page lines, each with the paper
    expect(r.lines.find((l) => l.qty === 96)).toMatchObject({ unitTiyin: 25000 + 5000, totalTiyin: 96 * 30000 });
    expect(r.lines.some((l) => l.name === "bo‘r 115 g")).toBe(false);
    expect(r.perCopyTiyin).toBe(96 * 25000 + 4 * 100000 + 500000 + 100 * 5000); // 38 000 so‘m
    expect(calculatePrice(items, rules, { pages: { p1: 10 }, chosen: [], copies: 1, paper: { name: "Ofset", perPageTiyin: 0 } }).lines).toHaveLength(1);
    expect(calculatePrice(items, rules, { pages: {}, chosen: ["c1"], copies: 1, paper: { name: "Bo‘r", perPageTiyin: 5000 } }).perCopyTiyin).toBe(500000);
  });
  it("from 100 copies: the note; from 500 copies: 5 % and the note", () => {
    const at = (copies: number) => calculatePrice(items, rules, { pages: { p1: 100 }, chosen: [], copies });
    expect([at(99).discountPercent, at(99).notes.length]).toEqual([0, 0]);
    expect([at(100).discountPercent, at(100).notes]).toEqual([0, ["Namangan viloyati bo‘yicha yetkazib berish bepul"]]);
    const big = at(500); // 100 pages × 250 = 25 000 so'm per copy × 500 = 12 500 000 so'm; 5 % = 625 000 so'm
    expect([big.discountPercent, big.discountTiyin, big.totalTiyin, big.notes.length]).toEqual([5, 62_500_000, 1_187_500_000, 1]);
  });
  it("a service without a price is ignored; nonsense input counts as zero", () => {
    const r = calculatePrice(items, rules, { pages: { p1: -5, p2: NaN }, chosen: ["x1"], copies: 10 });
    expect([r.lines.length, r.totalTiyin]).toEqual([0, 0]);
  });
});

describe("tariffs entered by admin", () => {
  it("the services PO listed come without prices; admin adds a service with a price", async () => {
    await asOwner("insert into price_items(kind, name, sort) values ('PAGE','A5 oq-qora bet',10)", []);
    expect((await getTariff(I())).items.find((i) => i.name === "A5 oq-qora bet")!.priceTiyin).toBeNull();
    await act({ action: "addItem", kind: "EXTRA", name: "Laminatsiya", price: "1500" });
    expect((await getTariff(A())).items.find((i) => i.name === "Laminatsiya")!.priceTiyin).toBe(150000);
  });

  it("a new price counts from its date; the earlier price stays in force until then and stays in history", async () => {
    await act({ action: "addItem", kind: "PAGE", name: "A4 oq-qora bet" });
    const id = await idOf("A4 oq-qora bet");
    await asOwner("insert into price_item_prices(item_id, price_tiyin, valid_from) values ($1, 30000, $2)", [id, day(-30)]); // an old price
    await act({ action: "setPrice", itemId: id, price: "400", validFrom: day(10) });
    expect((await getTariff(I())).items.find((i) => i.id === id)!.priceTiyin).toBe(30000);            // today: still the old one
    expect((await getTariff(I(), day(10))).items.find((i) => i.id === id)!.priceTiyin).toBe(40000);   // from that day: the new one
    expect((await getTariff(I(), day(-31))).items.find((i) => i.id === id)!.priceTiyin).toBeNull();   // before any price
    const a = (await getAdminTariff(I())).items.find((i) => i.id === id)!;
    expect([a.priceTiyin, a.next?.priceTiyin, a.history.length]).toEqual([30000, 40000, 2]);
  });

  it("a past date is refused; a past price can never be changed or deleted (database)", async () => {
    await act({ action: "addItem", kind: "COVER", name: "A3 muqova" });
    const id = await idOf("A3 muqova");
    await expect(act({ action: "setPrice", itemId: id, price: "500", validFrom: day(-1) })).rejects.toBeInstanceOf(PricingError);
    await expectPgError(withContext(I(), (db) => db.query("insert into price_item_prices(item_id, price_tiyin, valid_from) values ($1, 1, $2)", [id, day(-1)])), PG.raised);
    await asOwner("insert into price_item_prices(item_id, price_tiyin, valid_from) values ($1, 30000, $2)", [id, day(-5)]);
    await expectPgError(withContext(I(), (db) => db.query("update price_item_prices set price_tiyin = 1 where item_id = $1", [id])), PG.raised);
    await expectPgError(withContext(I(), (db) => db.query("delete from price_item_prices where item_id = $1", [id])), PG.denied);
  });

  it("today's price may be corrected the same day (a typo), still one row", async () => {
    await act({ action: "addItem", kind: "COVER", name: "Prujinali", price: "3000" });
    const id = await idOf("Prujinali");
    await act({ action: "setPrice", itemId: id, price: "3500", validFrom: todayTashkent() });
    const a = (await getAdminTariff(I())).items.find((i) => i.id === id)!;
    expect([a.priceTiyin, a.history.length]).toEqual([350000, 1]);
  });

  it("a removed service leaves the calculator but keeps its history; it can be restored", async () => {
    await act({ action: "addItem", kind: "EXTRA", name: "Qattiq muqova", price: "9000" });
    const id = await idOf("Qattiq muqova");
    await act({ action: "setItemActive", itemId: id, isActive: false });
    expect((await getTariff(I())).items.some((i) => i.id === id)).toBe(false);
    expect((await getAdminTariff(I())).items.find((i) => i.id === id)!.history).toHaveLength(1);
    await act({ action: "setItemActive", itemId: id, isActive: true });
    expect((await getTariff(I())).items.some((i) => i.id === id)).toBe(true);
  });

  it("rules: add, change, remove; a rule needs a percent or a note", async () => {
    await act({ action: "addRule", minCopies: "500", discountPercent: "5", note: "" });
    let { rules } = await getAdminTariff(I());
    expect(rules).toMatchObject([{ minCopies: 500, discountPercent: 5, isActive: true }]);
    await act({ action: "updateRule", ruleId: rules[0].id, minCopies: "300", discountPercent: "7.5", note: "Doimiy mijoz", isActive: true });
    expect((await getTariff(A())).rules).toMatchObject([{ minCopies: 300, discountPercent: 7.5, note: "Doimiy mijoz" }]);
    ({ rules } = await getAdminTariff(I()));
    await act({ action: "updateRule", ruleId: rules[0].id, minCopies: "300", discountPercent: "7.5", note: "Doimiy mijoz", isActive: false });
    expect((await getTariff(A())).rules).toEqual([]);
    expect(pricingAction.safeParse({ action: "addRule", minCopies: "100", discountPercent: "0", note: "" }).success).toBe(false);
    expect(pricingAction.safeParse({ action: "addRule", minCopies: "100", discountPercent: "150", note: "x" }).success).toBe(false);
  });

  it("customers read the tariffs but cannot change anything", async () => {
    await act({ action: "addItem", kind: "PAGE", name: "A5 rangli bet", price: "1000" });
    const id = await idOf("A5 rangli bet");
    await expect(applyPricingAction(A(), pricingAction.parse({ action: "setPrice", itemId: id, price: "1", validFrom: todayTashkent() }))).rejects.toBeInstanceOf(PricingError);
    await expectPgError(withContext(A(), (db) => db.query("insert into price_item_prices(item_id, price_tiyin, valid_from) values ($1, 1, $2)", [id, day(1)])), PG.rls);
    const r = await withContext(A(), (db) => db.query("update price_items set is_active = false where id = $1", [id]));
    expect(r.rowCount).toBe(0);
    await expect(getAdminTariff(A())).rejects.toBeInstanceOf(PricingError);
  });
});

describe("041: a page price's format (PO 29.11.2026)", () => {
  it("is set per page price (A4 / A5 / any), read back with the tariff; covers have none", async () => {
    await act({ action: "addItem", kind: "PAGE", name: `Sinov bet ${Date.now()}`, price: "100" });
    const item = (await getAdminTariff(I())).items.filter((i) => i.kind === "PAGE").at(-1)!;
    await act({ action: "setItemFormat", itemId: item.id, formatCode: "A5" });
    expect((await getTariff(I())).items.find((i) => i.id === item.id)?.formatCode).toBe("A5");
    await act({ action: "setItemFormat", itemId: item.id, formatCode: "" });
    expect((await getTariff(I())).items.find((i) => i.id === item.id)?.formatCode).toBeNull();
    expect(() => pricingAction.parse({ action: "setItemFormat", itemId: item.id, formatCode: "B5" })).toThrow();
    await act({ action: "addItem", kind: "COVER", name: `Sinov muqova ${Date.now()}`, price: "100" });
    const cover = (await getAdminTariff(I())).items.filter((i) => i.kind === "COVER").at(-1)!;
    await expect(act({ action: "setItemFormat", itemId: cover.id, formatCode: "A4" })).rejects.toBeInstanceOf(PricingError);
  });
});
