/** 047_credit_limit (PO 30.11.2026): a regular customer's debt limit — confirming stops at it; the reminder tells it. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, OrderError, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { paymentInput, recordPayment } from "@/lib/services/payments";
import { creditInfo, creditInput, setCreditLimit } from "@/lib/services/creditLimit";
import { runDailyMessages } from "@/lib/services/messages";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: string | number; text: string }[];
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const confirm = (id: string, extra: Record<string, unknown> = {}) => changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED", ...extra }));
async function newOrder(qty: number) {
  const r = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  return r;
}

describe("credit limit", () => {
  it("debt + the order must stay within the limit; a payment frees room; no limit = as before", async () => {
    const o1 = await newOrder(2);
    const unit = o1.totalTiyin / 2;
    await confirm(o1.id); // no limit yet
    await setCreditLimit(I(), f.orgA, unit * 3);
    await expect(creditInfo(A(), f.orgA)).rejects.toThrow();
    expect(await creditInfo(I(), f.orgA)).toMatchObject({ limitTiyin: unit * 3, debtTiyin: unit * 2, freeTiyin: unit });
    const o2 = await newOrder(2);
    const err = await confirm(o2.id).catch((e) => e);
    expect(err).toBeInstanceOf(OrderError);
    expect(err.code).toBe("credit_limit");
    expect(err.message).toContain("Qarz limitidan oshadi");
    await recordPayment(I(), o1.id, paymentInput.parse({ amount: String(unit / 100), method: "CASH", paidOn: todayYmd() }));
    await confirm(o2.id); // debt 1 unit + 2 units = 3 units = the limit
    expect((await creditInfo(I(), f.orgA)).freeTiyin).toBe(0);
    await setCreditLimit(I(), f.orgA, null);
    const o3 = await newOrder(5);
    await confirm(o3.id);
  });

  it("nobody can confirm above it; customers cannot change their limit", async () => {
    await setCreditLimit(I(), f.orgA, 0);
    const o = await newOrder(1);
    // PO: «limitdan o'tib ketmasligini ta'minlashimiz shart» — no way around it, even directly in the database
    await expect(confirm(o.id, { note: "ertaga naqd to‘laydi" })).rejects.toThrow("Qarz limitidan oshadi");
    await expect(withContext(I(), (db) => db.query("select set_config('app.credit_override', 'on', true); update orders set status = 'CONFIRMED' where id = $1", [o.id]))).rejects.toThrow();
    await expect(withContext(I(), (db) => db.query("update orders set status = 'CONFIRMED' where id = $1", [o.id]))).rejects.toThrow(/credit limit/);
    const r = await withContext(A(), (db) => db.query("update organizations set credit_limit_tiyin = null where id = $1", [f.orgA]).catch(() => ({ rowCount: 0 })));
    expect(r.rowCount).toBe(0);
    expect((await creditInfo(I(), f.orgA)).limitTiyin).toBe(0);
    expect(creditInput.parse({ limit: "5 000 000" }).limit).toBe(5_000_000_00);
    expect(creditInput.parse({ limit: "" }).limit).toBeNull();
    expect(creditInput.safeParse({ limit: "abc" }).success).toBe(false);
  });

  it("the limit is for PRINTORA only: the debt reminder does not mention it", async () => {
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
    await c.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, $2, 501), ($3, $4, 502)", [f.userA, f.orgA, f.userB, f.orgB]);
    await c.query(`insert into telegram_auto_messages(kind, is_enabled, body, weekdays, send_time) values ('DEBT', true, '{tashkilot}: qarzingiz {qarz}', array[1,2,3,4,5,6,7], '06:00')
      on conflict (kind) do update set is_enabled = true, body = excluded.body, weekdays = excluded.weekdays, send_time = excluded.send_time`);
    await c.query("update telegram_auto_messages set is_enabled = false where kind <> 'DEBT'");
    await c.query("commit"); await c.end();
    const o = await newOrder(1);
    await confirm(o.id);
    await setCreditLimit(I(), f.orgA, 10_000_000_00);
    await setCreditLimit(I(), f.orgB, 2_000_000_00);
    await runDailyMessages({ date: todayYmd(), time: "06:30" });
    const a = sent.find((m) => String(m.chat_id) === "501")!;
    expect(a.text).toContain("qarzingiz");
    expect(sent.some((m) => /limit/i.test(m.text))).toBe(false);
  });
});
