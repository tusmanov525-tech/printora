/** 067_equipment (PO 02.12.2026): services on time, breakdowns and repairs, a cost into «Chiqim». */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { applyEquipment, equipmentAction, equipmentAlerts, listEquipment } from "@/lib/services/equipment";
import { todayActions } from "@/lib/services/todayActions";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let other: string, salary: string;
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
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const I = () => ({ zone: "internal" as const, userId: f.admin });
const act = (a: unknown, canFinance = true) => applyEquipment(I(), equipmentAction.parse(a), T, { canFinance });
const machine = async (name: string) => (await listEquipment(I(), T)).find((m) => m.name === name)!;

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  await asMigrator("truncate equipment cascade"); // the list outlives resetDb (plain uuid authors)
  other = (await asMigrator("select id from finance_categories where kind = 'EXPENSE' and name = 'Boshqa xarajat'")).rows[0].id;
  salary = (await asMigrator("select id from finance_categories where kind = 'EXPENSE' and name = 'Ish haqi'")).rows[0].id;
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await asMigrator("truncate equipment cascade"); await resetDb(); await closePool(); });

describe("equipment", () => {
  it("the service is due N days after the last one (or after adding); «Bajarildi» starts the count again", async () => {
    await act({ action: "add", name: "Riso printer", everyDays: "30", serviceNote: "tozalash" });
    expect(await machine("Riso printer")).toMatchObject({ everyDays: 30, nextService: addDays(T, 30), serviceState: "OK", daysLeft: 30, broken: null });
    // seen 28 days later — soon; 30 — due today; 33 — 3 days late
    expect((await listEquipment(I(), addDays(T, 28)))[0]).toMatchObject({ serviceState: "SOON", daysLeft: 2 });
    expect((await listEquipment(I(), addDays(T, 30)))[0]).toMatchObject({ serviceState: "DUE", daysLeft: 0 });
    expect((await listEquipment(I(), addDays(T, 33)))[0]).toMatchObject({ serviceState: "DUE", daysLeft: -3 });
    expect(await equipmentAlerts(I(), addDays(T, 33))).toEqual([{ name: "Riso printer", broken: false }]);
    // a service 40 days ago (written straight in) → due now
    const id = (await machine("Riso printer")).id;
    await asMigrator("update equipment set starts_on = $2::date where id = $1", [id, addDays(T, -60)]);
    await asMigrator("insert into equipment_events(equipment_id, kind, event_date, is_test, created_by) values ($1, 'SERVICE', $2::date, true, $3)", [id, addDays(T, -40), f.admin]);
    expect(await machine("Riso printer")).toMatchObject({ serviceState: "DUE", lastService: addDays(T, -40) });
    expect((await todayActions(I(), T)).find((a) => a.key === "equipment")?.text).toContain("Riso printer");
    await act({ action: "service", id, date: T, note: "tozalandi" });
    expect(await machine("Riso printer")).toMatchObject({ serviceState: "OK", lastService: T, nextService: addDays(T, 30) });
    expect(await equipmentAlerts(I(), T)).toEqual([]);
    // no regular service — never due
    await act({ action: "add", name: "Kesish stanogi", everyDays: "", serviceNote: "" });
    expect((await listEquipment(I(), addDays(T, 400))).find((m) => m.name === "Kesish stanogi")).toMatchObject({ serviceState: "NONE", nextService: null });
  });

  it("breakdown → in «Bugungi ishlar»; repaired with a cost into «Chiqim»; the order is kept", async () => {
    await act({ action: "add", name: "Tikish", everyDays: "0" });
    const id = (await machine("Tikish")).id;
    await expect(act({ action: "repaired", id, date: T })).rejects.toThrow("buzilgan deb belgilanmagan");
    await act({ action: "breakdown", id, date: T, note: "ip uziladi" });
    expect((await machine("Tikish")).broken).toEqual({ since: T, note: "ip uziladi" });
    await expect(act({ action: "breakdown", id, date: T, note: "yana" })).rejects.toThrow("allaqachon");
    expect((await todayActions(I(), T)).find((a) => a.key === "equipment")).toMatchObject({ icon: "🔴" });
    // a repair cannot be dated before the breakdown
    await expect(act({ action: "repaired", id, date: addDays(T, -1) })).rejects.toThrow("oldin bo‘lmaydi");
    // without «Moliya» the cost is kept only on the machine
    await expect(act({ action: "repaired", id, date: T, cost: "250 000", toFinance: true, account: "CASH", categoryId: other }, false)).rejects.toThrow("Moliya");
    await act({ action: "repaired", id, date: T, note: "motor almashtirildi", cost: "250 000", toFinance: true, account: "CASH", categoryId: other });
    const m = await machine("Tikish");
    expect(m).toMatchObject({ broken: null, breakdowns: 1, costTiyin: 25_000_000 });
    expect(m.events[0]).toMatchObject({ kind: "REPAIRED", costTiyin: 25_000_000, inFinance: true });
    const e = (await asMigrator("select kind, category_id, amount_tiyin, note, is_test from finance_entries where note like 'Tikish%'")).rows;
    expect(e).toEqual([{ kind: "EXPENSE", category_id: other, amount_tiyin: "25000000", note: "Tikish: ta’mir — motor almashtirildi", is_test: true }]);
    // a cost without «Chiqim» — only on the machine
    await act({ action: "breakdown", id, date: T, note: "yana uzildi" });
    await act({ action: "repaired", id, date: T, cost: "50000" });
    expect(await machine("Tikish")).toMatchObject({ breakdowns: 2, costTiyin: 30_000_000 });
    expect((await asMigrator("select count(*)::int as n from finance_entries where note like 'Tikish%'")).rows[0].n).toBe(1);
  });

  it("a stopped machine is not reminded and takes no events; names once; future dates, salary type and customers refused", async () => {
    await act({ action: "add", name: "Laminator", everyDays: "7" });
    const id = (await machine("Laminator")).id;
    await expect(act({ action: "add", name: " laminator ", everyDays: "7" })).rejects.toThrow("Bunday nom bor");
    await expect(act({ action: "service", id, date: addDays(T, 1) })).rejects.toThrow("Kelajakdagi");
    await expect(act({ action: "service", id, date: T, cost: "1000", toFinance: true, account: "CASH", categoryId: salary })).rejects.toThrow("Chiqim turini");
    expect(equipmentAction.safeParse({ action: "service", id, date: T, toFinance: true }).success).toBe(false);
    expect(equipmentAction.safeParse({ action: "add", name: "X1", everyDays: "400" }).success).toBe(false);
    expect(equipmentAction.safeParse({ action: "breakdown", id, date: T, note: "" }).success).toBe(false);
    await act({ action: "edit", id, name: "Laminator A3", everyDays: "14", serviceNote: "rolik" });
    expect(await machine("Laminator A3")).toMatchObject({ everyDays: 14, serviceNote: "rolik" });
    await act({ action: "toggle", id, isActive: false });
    expect(await equipmentAlerts(I(), addDays(T, 100))).toEqual([]);
    await expect(act({ action: "breakdown", id, date: T, note: "buzildi" })).rejects.toThrow("ro‘yxatdan chiqarilgan");
    await expect(applyEquipment({ zone: "workspace", orgId: f.orgA, userId: f.userA } as never, equipmentAction.parse({ action: "add", name: "Y1" }), T, { canFinance: true })).rejects.toThrow();
    // history is never changed; test and real apart (a real event by a test author is refused)
    await expect(asMigrator("insert into equipment_events(equipment_id, kind, event_date, is_test, created_by) values ($1, 'SERVICE', now()::date, false, $2)", [id, f.admin])).rejects.toThrow();
    const au = (await asMigrator("select count(*)::int as n from audit_log where entity = 'equipment' and entity_id = $1", [id])).rows[0].n;
    expect(au).toBe(3);
  });
});
