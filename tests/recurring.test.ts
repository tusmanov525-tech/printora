/** 066_recurring_expenses (PO 02.12.2026): monthly expenses written once; reminded on their day; «To‘landi» writes the expense. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { applyRecurring, dueIn, firstMonth, listRecurring, recurringAction, recurringDue } from "@/lib/services/recurring";
import { todayActions } from "@/lib/services/todayActions";
import { todayYmd } from "@/lib/services/finance";
import { monthEnd } from "@/lib/services/salesReport";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let rent: string, salary: string, income: string;
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try {
    await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
    const r = await c.query(sql, args);
    await c.query("commit");
    return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { await c.end(); }
}
const T = todayYmd();
const first = T.slice(0, 8) + "01";
const last = monthEnd(Number(T.slice(0, 4)), Number(T.slice(5, 7)));
const I = () => ({ zone: "internal" as const, userId: f.admin });
const act = (a: unknown, today = T) => applyRecurring(I(), recurringAction.parse(a), today);
const idOf = async (name: string) => (await asMigrator("select id from recurring_expenses where name = $1", [name])).rows[0].id as string;

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  await asMigrator("truncate recurring_expenses cascade"); // the list outlives resetDb (plain uuid authors)
  const cat = async (kind: string, name?: string) => (await asMigrator(`select id from finance_categories where kind = $1 ${name ? "and name = $2" : ""} limit 1`, name ? [kind, name] : [kind])).rows[0].id;
  rent = await cat("EXPENSE", "Ijara"); salary = await cat("EXPENSE", "Ish haqi"); income = await cat("INCOME");
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => {
  await asMigrator("truncate recurring_expenses cascade"); // the list outlives resetDb (plain uuid authors)
  await resetDb(); await closePool();
});

describe("recurring expenses", () => {
  it("the due day: a short month takes its last day; a new item starts next month when its day has gone", () => {
    expect(dueIn("2026-02-10", 31)).toBe("2026-02-28");
    expect(dueIn("2028-02-01", 30)).toBe("2028-02-29");
    expect(dueIn("2026-12-02", 5)).toBe("2026-12-05");
    expect(firstMonth("2026-12-02", 2)).toBe("2026-12-01");
    expect(firstMonth("2026-12-02", 1)).toBe("2027-01-01");
    expect(firstMonth("2026-12-31", 5)).toBe("2027-01-01");
  });

  it("reminds on its day and after it; «To‘landi» writes the expense once a month; a voided payment can be made again", async () => {
    await act({ action: "add", name: "Ijara", categoryId: rent, amount: "5 000 000", account: "CASH", day: 31 });
    const id = await idOf("Ijara");
    const at = async (d: string) => (await listRecurring(I(), d)).find((r) => r.id === id)!;
    if (first < last) expect(await at(first)).toMatchObject({ status: "UPCOMING", dueDate: last, amountTiyin: 500_000_000, account: "CASH" });
    expect(await at(last)).toMatchObject({ status: "TODAY" });

    // an item already due on the 1st of this month (written straight into the database to start this month)
    const late = (await asMigrator(
      "insert into recurring_expenses(name, category_id, amount_tiyin, account, day_of_month, starts_on) values ('Internet', $1, 30000000, 'CARD', 1, $2::date) returning id",
      [rent, first])).rows[0].id;
    const due = await recurringDue(I(), T);
    expect(due.map((r) => r.name)).toContain("Internet");
    if (T > first) expect(due.find((r) => r.id === late)).toMatchObject({ status: "LATE", lateDays: Number(T.slice(8, 10)) - 1 });
    expect((await todayActions(I(), T)).find((a) => a.key === "recurring")?.text).toContain("Internet");

    // pay with another sum and box
    await act({ action: "pay", id: late, amount: "320 000", account: "BANK", date: T });
    const paid = (await listRecurring(I(), T)).find((r) => r.id === late)!;
    expect(paid).toMatchObject({ status: "PAID", paid: { amountTiyin: 32_000_000, date: T, account: "BANK" } });
    const e = (await asMigrator("select kind, category_id, amount_tiyin, note, is_test, recurring_month::text as m from finance_entries where recurring_id = $1", [late])).rows;
    expect(e).toEqual([{ kind: "EXPENSE", category_id: rent, amount_tiyin: "32000000", note: "Internet", is_test: true, m: first }]);
    expect((await recurringDue(I(), T)).map((r) => r.id)).not.toContain(late);
    // twice in a month — refused
    await expect(act({ action: "pay", id: late, amount: "320000", account: "BANK", date: T })).rejects.toThrow("allaqachon");
    // voided in «Chiqim» → can be paid again
    await asMigrator("update finance_entries set voided_at = now(), voided_by = $2, void_reason = 'xato summa' where recurring_id = $1", [late, f.admin]);
    expect((await listRecurring(I(), T)).find((r) => r.id === late)!.status).not.toBe("PAID");
    await act({ action: "pay", id: late, amount: "300000", account: "CARD", date: T });
    // a payment's link cannot be changed
    await expect(asMigrator("update finance_entries set recurring_id = null, recurring_month = null where recurring_id = $1 and voided_at is null", [late])).rejects.toThrow("cannot be edited");
  });

  it("a future date, another month, a stopped item are refused; a stopped item is not reminded", async () => {
    await act({ action: "add", name: "Kommunal", categoryId: rent, amount: "800000", account: "CASH", day: 31 });
    const id = await idOf("Kommunal");
    const next = new Date(Date.parse(T + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
    await expect(act({ action: "pay", id, amount: "800000", account: "CASH", date: next })).rejects.toThrow("Kelajakdagi");
    const prev = new Date(Date.parse(first + "T00:00:00Z") - 86_400_000).toISOString().slice(0, 10);
    await expect(act({ action: "pay", id, amount: "800000", account: "CASH", date: prev })).rejects.toThrow("Shu oy");
    await act({ action: "toggle", id, isActive: false });
    expect((await listRecurring(I(), last)).find((r) => r.id === id)!.status).toBe("STOPPED");
    expect(await recurringDue(I(), last)).toEqual([]);
    await expect(act({ action: "pay", id, amount: "800000", account: "CASH", date: T })).rejects.toThrow("to‘xtatilgan");
    // change: sum and day; the audit has old and new
    await act({ action: "toggle", id, isActive: true });
    await act({ action: "edit", id, name: "Kommunal to‘lov", categoryId: rent, amount: "900000", account: "BANK", day: 10 });
    expect((await listRecurring(I(), T)).find((r) => r.id === id)).toMatchObject({ name: "Kommunal to‘lov", amountTiyin: 90_000_000, day: 10, account: "BANK" });
    const au = (await asMigrator("select count(*)::int as n from audit_log where entity = 'recurring_expenses' and entity_id = $1", [id])).rows[0].n;
    expect(au).toBe(4);
  });

  it("only expense types, not salary; a name once; staff only; wrong input refused", async () => {
    await expect(act({ action: "add", name: "Oylik", categoryId: salary, amount: "100", account: "CASH", day: 1 })).rejects.toThrow("Ish haqi");
    await expect(act({ action: "add", name: "Tushum", categoryId: income, amount: "100", account: "CASH", day: 1 })).rejects.toThrow("Chiqim turini");
    await act({ action: "add", name: "Ijara", categoryId: rent, amount: "100", account: "CASH", day: 1 });
    await expect(act({ action: "add", name: " ijara ", categoryId: rent, amount: "100", account: "CASH", day: 1 })).rejects.toThrow("Bunday nom bor");
    await expect(applyRecurring({ zone: "workspace", orgId: f.orgA, userId: f.userA } as never, recurringAction.parse({ action: "add", name: "X1", categoryId: rent, amount: "1", account: "CASH", day: 1 }), T)).rejects.toThrow();
    expect(recurringAction.safeParse({ action: "add", name: "X1", categoryId: rent, amount: "abc", account: "CASH", day: 1 }).success).toBe(false);
    expect(recurringAction.safeParse({ action: "add", name: "X1", categoryId: rent, amount: "1", account: "CASH", day: 32 }).success).toBe(false);
    // the database refuses an income or salary type too
    await expect(asMigrator("insert into recurring_expenses(name, category_id, amount_tiyin, account, day_of_month, starts_on) values ('Y', $1, 1, 'CASH', 1, now()::date)", [salary])).rejects.toThrow();
    await expect(asMigrator("insert into recurring_expenses(name, category_id, amount_tiyin, account, day_of_month, starts_on) values ('Z', $1, 1, 'CASH', 1, now()::date)", [income])).rejects.toThrow();
  });
it("review 4: last month left unpaid stays reminded and can be paid «for last month»", async () => {
    const prev = new Date(Date.UTC(Number(T.slice(0, 4)), Number(T.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10);
    const id = (await asMigrator(
      "insert into recurring_expenses(name, category_id, amount_tiyin, account, day_of_month, starts_on) values ('Ijara', $1, 500000000, 'CASH', 5, $2::date) returning id",
      [rent, prev])).rows[0].id;
    const it0 = (await listRecurring(I(), T)).find((r) => r.id === id)!;
    expect(it0.prevUnpaid).toEqual({ month: prev, dueDate: prev.slice(0, 8) + "05" });
    expect((await recurringDue(I(), T)).map((r) => r.id)).toContain(id);
    expect((await todayActions(I(), T)).find((a) => a.key === "recurring")).toMatchObject({ icon: "🔴" });
    // paid today for last month
    await act({ action: "pay", id, amount: "5 000 000", account: "CASH", date: T, forPrev: true });
    expect((await asMigrator("select recurring_month::text as m from finance_entries where recurring_id = $1", [id])).rows).toEqual([{ m: prev }]);
    const it1 = (await listRecurring(I(), T)).find((r) => r.id === id)!;
    expect(it1.prevUnpaid).toBeNull();
    expect(it1.paid).toBeNull();                                    // this month is still its own
    await expect(act({ action: "pay", id, amount: "1", account: "CASH", date: T, forPrev: true })).rejects.toThrow("allaqachon");
    // an item that starts this month has no «last month»
    const fresh = (await asMigrator(
      "insert into recurring_expenses(name, category_id, amount_tiyin, account, day_of_month, starts_on) values ('Internet', $1, 100, 'CASH', 5, $2::date) returning id",
      [rent, first])).rows[0].id;
    expect((await listRecurring(I(), T)).find((r) => r.id === fresh)!.prevUnpaid).toBeNull();
    await expect(act({ action: "pay", id: fresh, amount: "1", account: "CASH", date: T, forPrev: true })).rejects.toThrow("hali yo‘q edi");
  });
});

