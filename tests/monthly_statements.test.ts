/** 061_monthly_statements (PO 02.12.2026): on the 1st each customer gets its month in short, once; nothing when nothing happened. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { getStatementSettings, prevMonthOf, runMonthlyStatements, saveStatementSettings } from "@/lib/services/monthlyStatements";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: string | number; text: string }[];
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  const r = await c.query(sql, args);
  await c.query("commit"); await c.end();
  return r;
}
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  vi.stubEnv("APP_BASE_URL", "https://demo.example");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  await asMigrator("insert into monthly_statement_settings(id) values (1) on conflict (id) do update set is_enabled = false");
  // an Owner to read as, and the customers' chats
  const owner = (await asMigrator("insert into users(phone, full_name, is_test) values ('+998900000070','Tolib',true) returning id")).rows[0].id;
  const pos = (await asMigrator("select id from staff_positions where is_owner limit 1")).rows[0].id;
  await asMigrator("insert into internal_roles(user_id, role, position_id) values ($1,'PLATFORM_OWNER',$2)", [owner, pos]);
  await asMigrator("insert into telegram_links(user_id, org_id, chat_id) values ($1, $2, 501), ($3, $4, 502)", [f.userA, f.orgA, f.userB, f.orgB]);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });

describe("monthly customer summary", () => {
  it("off by default; on: the customer with a November order gets it on 1 December from 09:00, once; no activity — nothing", async () => {
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 3 }] }));
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    await asMigrator("update orders set created_at = '2026-11-15 10:00+05' where id = $1", [id]);
    expect(await runMonthlyStatements({ date: "2026-12-01", time: "10:00" })).toBeNull(); // switched off
    await saveStatementSettings(I(), true);
    expect(await runMonthlyStatements({ date: "2026-12-01", time: "08:30" })).toBeNull(); // too early
    expect(await runMonthlyStatements({ date: "2026-12-02", time: "10:00" })).toBeNull(); // not the 1st
    expect(await runMonthlyStatements({ date: "2026-12-01", time: "09:05" })).toEqual({ customers: 1, failed: 0 });
    const msg = sent.find((m) => String(m.chat_id) === "501")!;
    expect(msg.text).toContain("Noyabr 2026 hisob-kitobi");
    expect(msg.text).toContain("Olingan kitoblar: 1 ta buyurtma");
    expect(msg.text).toContain(`https://demo.example/statement/${f.orgA}?from=2026-11-01&to=2026-11-30`);
    expect(sent.some((m) => String(m.chat_id) === "502")).toBe(false); // orgB: nothing confirmed, nothing owed
    expect(await runMonthlyStatements({ date: "2026-12-01", time: "12:00" })).toBeNull(); // never twice
    expect((await getStatementSettings(I())).runs[0]).toMatchObject({ month: "2026-11", recipients: 1, failed: 0 });
    expect(prevMonthOf("2027-01-01")).toBe("2026-12");
  });
});
