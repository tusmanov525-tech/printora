/**
 * 023_warehouse (PO 18.11.2026): «Ombor» — materials and finished books; arrivals, use, counts, voiding.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { applyWarehouseAction, getSupplierDebts, getWarehouse, warehouseAction, WarehouseError } from "@/lib/services/warehouse";
import { getFinance, todayYmd } from "@/lib/services/finance";
import { hasPermission, permissionsOf } from "@/lib/auth/permissions";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let paperCat: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("delete from wh_items"); // wh_moves were emptied with the users (cascade)
  await c.query("delete from wh_suppliers");
  paperCat = (await c.query("select id from finance_categories where kind = 'EXPENSE' and name = 'Qog‘oz'")).rows[0].id;
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = todayYmd();
const act = (a: Record<string, unknown>, canFinance = true) => applyWarehouseAction(I(), warehouseAction.parse(a.action === "void" || String(a.action).startsWith("add") || a.action === "editItem" ? a : { date: today, ...a }), { canFinance });
const err = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof WarehouseError ? e.code : (e as Error).message; } };
const mat = async () => (await getWarehouse(I(), "MATERIAL")).items;
const paper = async () => (await mat()).find((i) => i.name === "A4 qog‘oz")!;

describe("materials", () => {
  it("arrival, use for an order, count; stock never below zero; low stock is marked", async () => {
    await act({ action: "addMaterial", name: "A4 qog‘oz", unit: "pachka", minQty: "7" });
    expect(await err(act({ action: "addMaterial", name: " a4 QOG‘OZ ", unit: "pachka", minQty: "0" }))).toBe("name_taken");
    const id = (await paper()).id;
    await act({ action: "in", itemId: id, qty: "10", supplier: "Qog‘oz savdo", cost: "450 000", toFinance: { account: "CASH", categoryId: paperCat } });
    expect(await paper()).toMatchObject({ stock: 10, low: false });
    // the arrival is also an expense in «Moliya»
    const fin = await getFinance(I(), { from: today, to: today });
    expect(fin.totals.expenseTiyin).toBe(45_000_000);
    expect(fin.accounts.find((a) => a.code === "CASH")!.balanceTiyin).toBe(-45_000_000);

    const { id: orderId } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    await changeOrderStatus(I(), orderId, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    await act({ action: "out", itemId: id, qty: "3", orderCode: "oa-000001", note: "bosmaga" });
    expect(await err(act({ action: "out", itemId: id, qty: "8" }))).toBe("not_enough");
    expect(await err(act({ action: "out", itemId: id, qty: "1", orderCode: "ZZ-000099" }))).toBe("not_found");
    expect((await paper()).stock).toBe(7);
    expect((await paper()).low).toBe(true); // 7 ≤ 7

    // count: 6 found (1 spoiled); a stale expected value is refused
    expect(await err(act({ action: "count", itemId: id, counted: "6", expected: "9", note: "namlangan" }))).toBe("stale");
    expect(await err(act({ action: "count", itemId: id, counted: "7", expected: "7", note: "hammasi joyida" }))).toBe("invalid");
    await act({ action: "count", itemId: id, counted: "6", expected: "7", note: "1 pachka namlanib yaroqsiz" });
    expect((await paper()).stock).toBe(6);

    const { moves } = await getWarehouse(I(), "MATERIAL");
    expect(moves.map((m) => [m.kind, m.qty])).toEqual([["ADJUST", -1], ["OUT", 3], ["IN", 10]]);
    expect(moves.find((m) => m.kind === "OUT")?.orderCode).toBe("OA-000001");
    expect(moves.find((m) => m.kind === "IN")?.financeEntryId).not.toBeNull();
  });

  it("voiding: the arrival cannot be voided while its goods are used; voiding a linked arrival voids the expense too", async () => {
    await act({ action: "addMaterial", name: "A4 qog‘oz", unit: "pachka", minQty: "0" });
    const id = (await paper()).id;
    await act({ action: "in", itemId: id, qty: "5", cost: "100000", toFinance: { account: "BANK", categoryId: paperCat } });
    await act({ action: "out", itemId: id, qty: "2" });
    const mv = () => getWarehouse(I(), "MATERIAL").then((d) => d.moves);
    const inId = (await mv()).find((m) => m.kind === "IN")!.id, outId = (await mv()).find((m) => m.kind === "OUT")!.id;
    expect(await err(act({ action: "void", id: inId, reason: "xato" }))).toBe("not_enough");
    await act({ action: "void", id: outId, reason: "noto‘g‘ri yozildi" });
    expect((await paper()).stock).toBe(5);
    expect(await err(act({ action: "void", id: inId, reason: "xato" }, false))).toBe("forbidden"); // linked to «Moliya»: needs that right
    await act({ action: "void", id: inId, reason: "ikki marta kiritilgan" });
    expect((await paper()).stock).toBe(0);
    const fin = await getFinance(I(), { from: today, to: today });
    expect(fin.totals.expenseTiyin).toBe(0);
    expect(fin.entries[0].voidReason).toMatch(/Ombor kirimi bekor qilindi: ikki marta kiritilgan/);
    expect(await err(act({ action: "void", id: inId, reason: "yana" }))).toBe("not_found");
  });

  it("writing to «Moliya» needs its right and a price", async () => {
    await act({ action: "addMaterial", name: "A4 qog‘oz", unit: "pachka", minQty: "0" });
    const id = (await paper()).id;
    expect(await err(act({ action: "in", itemId: id, qty: "1", cost: "10", toFinance: { account: "CASH", categoryId: paperCat } }, false))).toBe("forbidden");
    expect(warehouseAction.safeParse({ action: "in", itemId: id, qty: "1", date: today, toFinance: { account: "CASH", categoryId: paperCat } }).success).toBe(false);
    // 024: a material always comes with its price; unpaid → on credit, which needs a supplier
    expect(await err(act({ action: "in", itemId: id, qty: "1.5" }))).toBe("invalid");
    expect(await err(act({ action: "in", itemId: id, qty: "1.5", cost: "15000" }))).toBe("invalid");
    await act({ action: "in", itemId: id, qty: "1.5", cost: "15000", newSupplier: { name: "Qog‘oz savdo" } }); // fractions allowed for materials
    expect((await paper()).stock).toBe(1.5);
  });
});

describe("finished books", () => {
  it("a catalogue book is added once; counts are whole numbers", async () => {
    expect((await getWarehouse(I(), "BOOK")).books.map((b) => b.id)).toContain(f.book1);
    await act({ action: "addBook", bookId: f.book1, minQty: "5" });
    expect(await err(act({ action: "addBook", bookId: f.book1, minQty: "0" }))).toBe("name_taken");
    const d = await getWarehouse(I(), "BOOK");
    expect(d.books.map((b) => b.id)).not.toContain(f.book1);
    const book = d.items[0];
    expect(book).toMatchObject({ name: "Book 1", unit: "dona", stock: 0, low: true });
    expect(await err(act({ action: "in", itemId: book.id, qty: "2.5" }))).toBe("invalid");
    await act({ action: "in", itemId: book.id, qty: "20", supplier: "o‘zimiz chop etdik" });
    expect((await getWarehouse(I(), "BOOK")).items[0]).toMatchObject({ stock: 20, low: false });
    expect((await getWarehouse(I(), "BOOK")).lowCount).toEqual({ MATERIAL: 0, BOOK: 0 });
  });
});

describe("rules", () => {
  it("movements are never edited or deleted; customers see nothing; future dates and test/real mixing are refused", async () => {
    await act({ action: "addMaterial", name: "A4 qog‘oz", unit: "pachka", minQty: "0" });
    const id = (await paper()).id;
    await act({ action: "in", itemId: id, qty: "3", cost: "30000", newSupplier: { name: "Qog‘oz savdo" } });
    await expectPgError(withContext(I(), (db) => db.query("update wh_moves set qty = 100")), PG.denied);
    await expectPgError(withContext(I(), (db) => db.query("delete from wh_moves")), PG.denied);
    await expectPgError(withContext(I(), (db) => db.query("delete from wh_items")), PG.denied);
    for (const tbl of ["wh_items", "wh_moves"]) expect((await withContext(A(), (db) => db.query(`select * from ${tbl}`))).rowCount).toBe(0);
    expect(warehouseAction.safeParse({ action: "in", itemId: id, qty: "1", date: "2999-01-01" }).success).toBe(false);
    await expectPgError(withContext(I(), (db) => db.query(
      "insert into wh_moves(item_id, kind, qty, move_date, is_test, created_by) values ($1,'IN',1,current_date + 3,true,$2)", [id, f.admin])), { code: "23514" });
    vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "");
    await expect(act({ action: "in", itemId: id, qty: "1", cost: "1000", toFinance: { account: "CASH", categoryId: paperCat } })).rejects.toThrow(/test and real/);
  });

  it("only the Owner has «Ombor» by default", async () => {
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    const manager = (await c.query("select permissions from staff_positions where code = 'MANAGER'")).rows[0];
    await c.end();
    expect(hasPermission({ permissions: permissionsOf({ isOwner: true, permissions: [] }) }, "warehouse.manage")).toBe(true);
    expect(hasPermission({ permissions: permissionsOf({ isOwner: false, permissions: manager.permissions }) }, "warehouse.view")).toBe(false);
  });
});

describe("024: debts to suppliers («Mahsulotdan qarzlar», PO 18.11.2026)", () => {
  it("unpaid arrival → debt; partial and full payment go to «Moliya»; never more than the debt", async () => {
    await act({ action: "addMaterial", name: "A4 qog‘oz", unit: "pachka", minQty: "0" });
    const id = (await paper()).id;
    await act({ action: "in", itemId: id, qty: "10", cost: "450 000", newSupplier: { name: "Qog‘oz savdo", phone: "901234567" } });
    // the same supplier typed again is not duplicated
    await act({ action: "in", itemId: id, qty: "2", cost: "90 000", newSupplier: { name: " qog‘oz SAVDO " } });
    let d = await getSupplierDebts(I());
    expect(d.suppliers).toHaveLength(1);
    const s = d.suppliers[0];
    expect(s).toMatchObject({ name: "Qog‘oz savdo", creditTiyin: 54_000_000, paidTiyin: 0, debtTiyin: 54_000_000 });
    expect(d.debtTotalTiyin).toBe(54_000_000);
    expect((await getFinance(I(), { from: today, to: today })).totals.expenseTiyin).toBe(0); // nothing paid yet

    const pay = (amount: string, canFinance = true) => act({ action: "paySupplier", supplierId: s.id, amount, date: today, account: "BANK", categoryId: paperCat }, canFinance);
    expect(await err(pay("100000", false))).toBe("forbidden");
    expect(await err(pay("600000"))).toBe("invalid"); // more than the debt
    await pay("200 000");
    d = await getSupplierDebts(I());
    expect(d.suppliers[0]).toMatchObject({ paidTiyin: 20_000_000, debtTiyin: 34_000_000 });
    const fin = await getFinance(I(), { from: today, to: today });
    expect(fin.totals.expenseTiyin).toBe(20_000_000);
    expect(fin.accounts.find((a) => a.code === "BANK")!.balanceTiyin).toBe(-20_000_000);
    await pay("340000");
    expect((await getSupplierDebts(I())).debtTotalTiyin).toBe(0);
    expect((await getSupplierDebts(I())).records.map((r) => r.type).sort()).toEqual(["CREDIT", "CREDIT", "PAYMENT", "PAYMENT"]);
  });

  it("voiding: a paid-for arrival cannot be voided before its payment; voiding a payment voids the «Moliya» expense", async () => {
    await act({ action: "addMaterial", name: "A4 qog‘oz", unit: "pachka", minQty: "0" });
    const id = (await paper()).id;
    await act({ action: "in", itemId: id, qty: "5", cost: "100000", newSupplier: { name: "Bo‘yoq uyi" } });
    const s = (await getSupplierDebts(I())).suppliers[0];
    await act({ action: "paySupplier", supplierId: s.id, amount: "100000", date: today, account: "CASH", categoryId: paperCat });
    const inId = (await getWarehouse(I(), "MATERIAL")).moves[0].id;
    expect(await err(act({ action: "void", id: inId, reason: "xato" }))).toBe("invalid");
    const payId = (await getSupplierDebts(I())).records.find((r) => r.type === "PAYMENT")!.id;
    expect(await err(act({ action: "voidPayment", id: payId, reason: "xato" }, false))).toBe("forbidden");
    await act({ action: "voidPayment", id: payId, reason: "ikki marta kiritilgan" });
    expect((await getFinance(I(), { from: today, to: today })).totals.expenseTiyin).toBe(0);
    expect((await getSupplierDebts(I())).debtTotalTiyin).toBe(10_000_000);
    await act({ action: "void", id: inId, reason: "xato kirim" });
    expect((await getSupplierDebts(I())).debtTotalTiyin).toBe(0);
    expect((await paper()).stock).toBe(0);
  });

  it("the database refuses a payment above the debt and edits; customers see nothing", async () => {
    await act({ action: "addSupplier", name: "Muqova MChJ" });
    const s = (await getSupplierDebts(I())).suppliers[0];
    expect(s.debtTiyin).toBe(0);
    expect(await err(act({ action: "paySupplier", supplierId: s.id, amount: "1", date: today, account: "CASH", categoryId: paperCat }))).toBe("invalid");
    await expectPgError(withContext(I(), (db) => db.query("delete from wh_suppliers")), PG.denied);
    for (const tbl of ["wh_suppliers", "wh_supplier_payments"]) expect((await withContext(A(), (db) => db.query(`select * from ${tbl}`))).rowCount).toBe(0);
  });
});
