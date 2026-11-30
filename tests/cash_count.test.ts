/** 046_cash_counts (PO 30.11.2026): «Kassani yopish» — counted cash vs the «Naqd pul» balance; a difference needs a reason and tells the Owner. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { applyFinanceAction, financeAction, todayYmd } from "@/lib/services/finance";
import { cashCountInput, CashCountError, dayCashCount, expectedCash, listCashCounts, recordCashCount } from "@/lib/services/cashCount";
import { buildOwnerReport, ownerReportText } from "@/lib/services/ownerReport";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let owner: string;
let sent: { chat_id: string | number; text: string }[];
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  owner = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000070','Tolib',true) returning id")).rows[0].id;
  const pos = (await c.query("select id from staff_positions where is_owner limit 1")).rows[0].id;
  await c.query("insert into internal_roles(user_id, role, position_id) values ($1,'PLATFORM_OWNER',$2)", [owner, pos]);
  await c.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, null, 700)", [owner]);
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });

describe("cash count", () => {
  it("the box matches → saved as correct, nobody is bothered; the evening report says so", async () => {
    await applyFinanceAction(I(), financeAction.parse({ action: "opening", account: "CASH", amount: "1000000", date: todayYmd() }));
    expect(await expectedCash(I())).toBe(1_000_000_00);
    const r = await recordCashCount(I(), cashCountInput.parse({ counted: "1 000 000" }));
    expect(r).toMatchObject({ countedTiyin: 1_000_000_00, expectedTiyin: 1_000_000_00, diffTiyin: 0 });
    expect(sent.some((m) => String(m.chat_id) === "700")).toBe(false);
    expect(ownerReportText(await buildOwnerReport({ zone: "internal", userId: owner }, todayYmd()))).toContain("Naqd kassa sanaldi — to‘g‘ri");
  });

  it("short → a reason is required; saved with the difference and the Owner gets a Telegram message", async () => {
    await applyFinanceAction(I(), financeAction.parse({ action: "opening", account: "CASH", amount: "500000", date: todayYmd() }));
    await expect(recordCashCount(I(), cashCountInput.parse({ counted: "450000" }))).rejects.toBeInstanceOf(CashCountError);
    const r = await recordCashCount(I(), cashCountInput.parse({ counted: "450000", note: "qaytim berildi" }));
    expect(r.diffTiyin).toBe(-50_000_00);
    const msg = sent.find((m) => String(m.chat_id) === "700");
    expect(msg?.text).toMatch(/50\s000\sso‘m KAM/);
    expect(msg?.text).toContain("qaytim berildi");
    expect((await listCashCounts(I()))[0]).toMatchObject({ diffTiyin: -50_000_00, note: "qaytim berildi", by: "Admin" });
    expect(await dayCashCount(I(), todayYmd())).toEqual({ diffTiyin: -50_000_00 });
    // a re-count is a new row; the last one is the day's result
    await recordCashCount(I(), cashCountInput.parse({ counted: "500000" }));
    expect(await dayCashCount(I(), todayYmd())).toEqual({ diffTiyin: 0 });
  });

  it("not counted → the evening report says so; zero is a valid count; rows cannot be changed; customers see nothing", async () => {
    expect(ownerReportText(await buildOwnerReport({ zone: "internal", userId: owner }, todayYmd()))).toContain("naqd kassa sanalmadi");
    expect(cashCountInput.parse({ counted: "0" }).counted).toBe(0);
    expect(cashCountInput.safeParse({ counted: "abc" }).success).toBe(false);
    await recordCashCount(I(), cashCountInput.parse({ counted: "0" }));
    await expect(withContext(I(), (db) => db.query("update cash_counts set counted_tiyin = 1"))).rejects.toThrow();
    await expect(withContext(I(), (db) => db.query("delete from cash_counts"))).rejects.toThrow();
    const A = { zone: "workspace" as const, orgId: f.orgA, userId: f.userA };
    expect((await withContext(A, (db) => db.query("select * from cash_counts"))).rowCount).toBe(0);
    await expect(withContext(I(), (db) => db.query(
      "insert into cash_counts(count_date, counted_tiyin, expected_tiyin, is_test, created_by) values (current_date, 5, 0, true, $1)", [f.admin]))).rejects.toThrow(/cash_counts_reason/);
  });
});
