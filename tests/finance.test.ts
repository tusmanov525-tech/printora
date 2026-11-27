/**
 * 022_finance (PO 18.11.2026): «Moliya» — cash boxes, income, expenses, transfers, starting balances.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { paymentInput, recordPayment, voidPayment } from "@/lib/services/payments";
import { applyFinanceAction, financeAction, FinanceError, financeRange, financeReport, getFinance, todayYmd } from "@/lib/services/finance";
import { hasPermission, permissionsOf } from "@/lib/auth/permissions";
import { NextRequest } from "next/server";
import { normalizeRange } from "@/lib/services/salesReport";
import { financeSheets } from "@/lib/services/exports";
import { createSession } from "@/lib/auth/session";
import { GET as exportRoute } from "@/app/api/v1/internal/export/[kind]/route";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let expenseCat: string, incomeCat: string, hiddenCat: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); // fixtures are test users: entries are test data too
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  expenseCat = (await c.query("select id from finance_categories where kind = 'EXPENSE' and name = 'Ijara'")).rows[0].id;
  incomeCat = (await c.query("select id from finance_categories where kind = 'INCOME' limit 1")).rows[0].id;
  await c.query("update finance_categories set is_active = true");
  hiddenCat = (await c.query("insert into finance_categories(kind, name, is_active) values ('EXPENSE', 'Eski tur ' || floor(random()*1e9)::text, false) returning id")).rows[0].id;
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = todayYmd();
const act = (a: Record<string, unknown>) => applyFinanceAction(I(), financeAction.parse({ date: today, ...a }));
const err = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof FinanceError ? e.code : (e as Error).message; } };
const data = () => getFinance(I(), financeRange({ from: "2026-01-01", to: today }));
const bal = async () => Object.fromEntries((await data()).accounts.map((a) => [a.code, a.balanceTiyin / 100]));

describe("cash boxes", () => {
  it("balance = starting balance + customer payments (by method) + other income − expenses ± transfers", async () => {
    expect(await bal()).toEqual({ CASH: 0, BANK: 0, CARD: 0 });
    await act({ action: "opening", account: "CASH", amount: "1 000 000" });
    // a customer pays 30 000 cash and 40 000 by bank transfer for an order
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }));
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    await recordPayment(I(), id, paymentInput.parse({ amount: "30000", method: "CASH", paidOn: today }));
    const p2 = await recordPayment(I(), id, paymentInput.parse({ amount: "40000", method: "BANK_TRANSFER", paidOn: today }));
    await act({ action: "expense", account: "CASH", categoryId: expenseCat, amount: "250000", note: "Noyabr ijarasi" });
    await act({ action: "income", account: "CARD", categoryId: incomeCat, amount: "5000" });
    await act({ action: "transfer", account: "CASH", toAccount: "BANK", amount: "500000" });
    expect(await bal()).toEqual({ CASH: 1_000_000 + 30_000 - 250_000 - 500_000, BANK: 40_000 + 500_000, CARD: 5_000 });
    const d = await data();
    expect(d.totals).toMatchObject({ paymentsTiyin: 7_000_000, otherIncomeTiyin: 500_000, incomeTiyin: 7_500_000, expenseTiyin: 25_000_000 });
    expect(d.totals.byCategory).toEqual([{ name: "Ijara", tiyin: 25_000_000 }]);
    expect(d.payments.map((p) => p.account).sort()).toEqual(["BANK", "CASH"]);
    // a voided customer payment leaves the box too
    await voidPayment(I(), p2.id, "xato kiritildi");
    expect((await bal()).BANK).toBe(500_000);
  });

  it("one starting balance per box; a voided one can be entered again", async () => {
    await act({ action: "opening", account: "BANK", amount: "100" });
    expect(await err(act({ action: "opening", account: "BANK", amount: "200" }))).toBe("opening_exists");
    const id = (await data()).entries.find((e) => e.kind === "OPENING")!.id;
    await applyFinanceAction(I(), financeAction.parse({ action: "void", id, reason: "noto‘g‘ri sanaldi" }));
    await act({ action: "opening", account: "BANK", amount: "200" });
    expect((await bal()).BANK).toBe(200);
    expect((await data()).accounts.find((a) => a.code === "BANK")).toMatchObject({ hasOpening: true, openingTiyin: 20_000 });
  });
});

describe("rules", () => {
  it("PO 27.11.2026: «Ish haqi» cannot be written by hand without the person — it goes through «Ish haqi» (salary payment)", async () => {
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    const salary = (await m.query("insert into finance_categories(kind, name) values ('EXPENSE', 'Ish haqi') on conflict do nothing returning id")).rows[0]?.id
      ?? (await m.query("select id from finance_categories where kind = 'EXPENSE' and name = 'Ish haqi'")).rows[0].id;
    await m.query("update finance_categories set is_active = true where id = $1", [salary]);
    await m.end();
    expect(await err(act({ action: "expense", account: "CASH", categoryId: salary, amount: "1000" }))).toBe("invalid");
    expect((await getFinance(I(), { from: today, to: today })).entries).toHaveLength(0);
  });

  it("a wrong entry is voided with a reason, never edited or deleted; voiding twice is refused", async () => {
    await act({ action: "expense", account: "CASH", categoryId: expenseCat, amount: "1000" });
    const e = (await data()).entries[0];
    await expectPgError(withContext(I(), (db) => db.query("update finance_entries set amount_tiyin = 1 where id = $1", [e.id])), PG.denied);
    await expectPgError(withContext(I(), (db) => db.query("delete from finance_entries")), PG.denied);
    await applyFinanceAction(I(), financeAction.parse({ action: "void", id: e.id, reason: "ikki marta yozilgan" }));
    expect(await err(applyFinanceAction(I(), financeAction.parse({ action: "void", id: e.id, reason: "yana" })))).toBe("not_found");
    const v = (await data()).entries[0];
    expect(v).toMatchObject({ voidReason: "ikki marta yozilgan", voidedBy: "Admin" });
    expect((await bal()).CASH).toBe(0);
    expect((await data()).totals.expenseTiyin).toBe(0);
  });

  it("checks: amount, date, category kind, hidden category, same box transfer", async () => {
    expect(financeAction.safeParse({ action: "expense", account: "CASH", categoryId: expenseCat, amount: "0", date: today }).success).toBe(false);
    expect(financeAction.safeParse({ action: "expense", account: "CASH", categoryId: expenseCat, amount: "abc", date: today }).success).toBe(false);
    expect(financeAction.safeParse({ action: "expense", account: "CASH", categoryId: expenseCat, amount: "10", date: "2999-01-01" }).success).toBe(false);
    expect(financeAction.safeParse({ action: "transfer", account: "CASH", toAccount: "CASH", amount: "10", date: today }).success).toBe(false);
    expect(await err(act({ action: "expense", account: "CASH", categoryId: incomeCat, amount: "10" }))).toBe("invalid");
    expect(await err(act({ action: "expense", account: "CASH", categoryId: hiddenCat, amount: "10" }))).toBe("invalid");
    // the database refuses a wrong category kind and a future date too
    await expectPgError(withContext(I(), (db) => db.query(
      "insert into finance_entries(kind, account, category_id, amount_tiyin, entry_date, is_test, created_by) values ('INCOME','CASH',$1,100,current_date,true,$2)", [expenseCat, f.admin])), { code: "23514" });
    await expectPgError(withContext(I(), (db) => db.query(
      "insert into finance_entries(kind, account, amount_tiyin, entry_date, is_test, created_by) values ('OPENING','CASH',100,current_date + 5,true,$1)", [f.admin])), { code: "23514" });
  });

  it("test and real data never mix", async () => {
    vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "");
    await expect(act({ action: "expense", account: "CASH", categoryId: expenseCat, amount: "10" })).rejects.toThrow(/test and real/);
  });

  it("customers see nothing; categories are added and hidden, never deleted; names are unique", async () => {
    await act({ action: "expense", account: "CASH", categoryId: expenseCat, amount: "10" });
    for (const tbl of ["finance_entries", "finance_categories", "finance_accounts"]) {
      expect((await withContext(A(), (db) => db.query(`select * from ${tbl}`))).rowCount).toBe(0);
    }
    await expectPgError(withContext(A(), (db) => db.query("insert into finance_categories(kind, name) values ('EXPENSE','Hack')")), PG.rls);
    // categories are never deleted, so the name is new on every run (the test can run again on the same database)
    const nm = `Reklama ${Date.now()}`;
    await applyFinanceAction(I(), financeAction.parse({ action: "addCategory", kind: "EXPENSE", name: nm }));
    expect(await err(applyFinanceAction(I(), financeAction.parse({ action: "addCategory", kind: "EXPENSE", name: ` ${nm.toLowerCase()} ` })))).toBe("name_taken");
    const id = (await data()).categories.find((c) => c.name === nm)!.id;
    await applyFinanceAction(I(), financeAction.parse({ action: "toggleCategory", id, isActive: false }));
    expect((await data()).categories.find((c) => c.id === id)?.isActive).toBe(false);
    await expectPgError(withContext(I(), (db) => db.query("delete from finance_categories where id = $1", [id])), PG.denied);
  });
});

describe("rights", () => {
  it("only the Owner has «Moliya» by default; the Owner can give it to a position", async () => {
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    const rows = (await c.query("select code, is_owner, permissions from staff_positions")).rows;
    await c.end();
    const owner = rows.find((r) => r.is_owner)!, manager = rows.find((r) => r.code === "MANAGER")!;
    expect(hasPermission({ permissions: permissionsOf({ isOwner: true, permissions: owner.permissions }) }, "finance.manage")).toBe(true);
    expect(hasPermission({ permissions: permissionsOf({ isOwner: false, permissions: manager.permissions }) }, "finance.view")).toBe(false);
    expect(hasPermission({ permissions: permissionsOf({ isOwner: false, permissions: ["finance.view"] }) }, "finance.view")).toBe(true);
    // the database accepts the new rights in a position
    const m = new pg.Client({ connectionString: migratorUrl() });
    await m.connect();
    await m.query("update staff_positions set permissions = array['finance.view'] where code = 'MANAGER'");
    await m.query("update staff_positions set permissions = $1 where code = 'MANAGER'", [manager.permissions]);
    await m.end();
  });
});

describe("report (PO 18.11.2026, 2nd step)", () => {
  it("income, expenses and profit by periods; transfers, starting balances and voided records do not count", async () => {
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }));
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    await recordPayment(I(), id, paymentInput.parse({ amount: "70000", method: "CARD", paidOn: today }));
    await act({ action: "opening", account: "CASH", amount: "1000000" });
    await act({ action: "transfer", account: "CASH", toAccount: "BANK", amount: "300000" });
    await act({ action: "income", account: "CASH", categoryId: incomeCat, amount: "5000" });
    await act({ action: "expense", account: "CASH", categoryId: expenseCat, amount: "25000" });
    await act({ action: "expense", account: "BANK", categoryId: expenseCat, amount: "99999" });
    const wrong = (await data()).entries.find((e) => e.kind === "EXPENSE" && e.amountTiyin === 9_999_900)!;
    await applyFinanceAction(I(), financeAction.parse({ action: "void", id: wrong.id, reason: "xato summa" }));

    const r = await financeReport(I(), normalizeRange({ from: today.slice(0, 8) + "01", to: today, group: "day" }));
    expect(r.totals).toEqual({ paymentsTiyin: 7_000_000, otherIncomeTiyin: 500_000, incomeTiyin: 7_500_000, expenseTiyin: 2_500_000, profitTiyin: 5_000_000 });
    expect(r.periods.at(-1)).toMatchObject({ key: today, incomeTiyin: 7_500_000, expenseTiyin: 2_500_000, profitTiyin: 5_000_000 });
    expect(r.periods.slice(0, -1).every((p) => p.incomeTiyin === 0 && p.expenseTiyin === 0)).toBe(true);
    expect(r.expenseByCategory).toEqual([{ name: "Ijara", tiyin: 2_500_000 }]);
    const y = await financeReport(I(), normalizeRange({ from: today.slice(0, 4) + "-01-01", to: today, group: "year" }));
    expect(y.periods).toHaveLength(1);
    expect(y.totals.profitTiyin).toBe(5_000_000);
    // a period with no money: zeros, not an error
    expect((await financeReport(I(), normalizeRange({ from: "2026-01-01", to: "2026-01-31", group: "day" }))).totals.profitTiyin).toBe(0);
    // a customer cannot build it
    await expect(financeReport(A(), normalizeRange({}))).rejects.toThrow();

    // Excel: periods, expense types, every record (voided marked), boxes
    const sheets = await financeSheets(I(), normalizeRange({ from: today.slice(0, 8) + "01", to: today, group: "day" }));
    expect(sheets.map((s) => s.name)).toEqual(["Davrlar", "Chiqim turlari", "Yozuvlar", "Kassalar"]);
    expect(sheets[0].rows.at(-1)).toEqual(["JAMI", 70000, 5000, 75000, 25000, 50000]);
    const rec = sheets[2].rows;
    expect(rec).toHaveLength(6); // 1 customer payment + opening, transfer, income, 2 expenses
    expect(rec.some((x) => String(x[7]).startsWith("Bekor qilingan: xato summa"))).toBe(true);
    expect(sheets[3].rows.at(-1)).toEqual(["Hammasi bo‘lib", 1_000_000 + 5_000 - 25_000 + 70_000]);
  });

  it("the Excel link needs the «Moliya» right (Rahbar has none by default)", async () => {
    const call = (token?: string) => exportRoute(
      new NextRequest("http://localhost:3000/api/v1/internal/export/finance", { headers: token ? { cookie: `printora_session=${token}` } : {} }),
      { params: Promise.resolve({ kind: "finance" }) });
    expect((await call()).status).toBe(403);
    expect((await call((await createSession(f.userA)).token)).status).toBe(403);
    expect((await call((await createSession(f.admin)).token)).status).toBe(403);
  });
});
