/**
 * 017_telegram_messages (PO 14.11.2026): admin sends a text to all customers; automatic Friday / weekly / debt
 * messages that the admin switches on or off. Telegram itself is never called: fetch is replaced by a recorder.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { NextRequest } from "next/server";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { createLinkCode, handleUpdate } from "@/lib/services/telegram";
import { autoInput, fillMessage, getMessagesAdmin, runDailyMessages, saveAutoMessage, sendManual } from "@/lib/services/messages";
import { GET as cronRoute } from "@/app/api/v1/cron/telegram/route";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: number | string; text: string }[];
beforeEach(async () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  vi.stubEnv("APP_BASE_URL", "https://demo.example");
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { sent.push(JSON.parse(init?.body ?? "{}")); return new Response("{}"); }));
  await resetDb(); f = await fixtures();
  // every test starts with the automatic messages as the migration creates them: switched off
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  // (resetDb truncates users with CASCADE, which also empties this table in the test database — so put the rows back)
  await c.query(`insert into telegram_auto_messages(kind, is_enabled, body, weekdays) values
      ('FRIDAY', false, 'Juma muborak', array[5]), ('WEEKLY', false, 'Haftalik eslatma', array[3]), ('DEBT', false, 'Qarz eslatmasi', array[1,4])
    on conflict (kind) do update set is_enabled = false, body = excluded.body, weekdays = excluded.weekdays, send_time = '09:00'`);
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const I = () => ({ zone: "internal" as const, userId: f.admin });
async function link(ctx: ReturnType<typeof A> | ReturnType<typeof I>, chatId: number) {
  const { url } = await createLinkCode(ctx);
  await handleUpdate({ message: { chat: { id: chatId, type: "private" }, text: `/start ${new URL(url).searchParams.get("start")}` } });
  sent = [];
}
const enable = (kind: "FRIDAY" | "WEEKLY" | "DEBT", body: string, weekdays: number[]) => saveAutoMessage(I(), autoInput.parse({ kind, isEnabled: true, body, weekdays }));
// 2026-11-13 is a Friday, 2026-11-16 a Monday, 2026-11-18 a Wednesday
const FRI = "2026-11-13", MON = "2026-11-16", WED = "2026-11-18";
const at = (date: string, time = "10:00") => ({ date, time }); // 021: the default sending time is 09:00

describe("manual message to all customers", () => {
  it("goes once to every linked customer chat, not to staff; it is kept in the history", async () => {
    await link(A(), 101); await link(B(), 202); await link(I(), 303);
    const r = await sendManual(I(), "Mustaqillik bayrami muborak! {havola}");
    expect(r).toEqual({ recipients: 2, failed: 0 });
    expect(sent.map((m) => Number(m.chat_id)).sort()).toEqual([101, 202]);
    expect(sent[0].text).toBe("Mustaqillik bayrami muborak! https://demo.example");
    const { history, customers } = await getMessagesAdmin(I());
    expect(customers).toBe(2);
    expect(history[0]).toMatchObject({ kind: "MANUAL", recipients: 2, failed: 0, by: "Admin" });
  });
  it("customers cannot send or read messages settings", async () => {
    await expect(sendManual(A(), "salom hammaga")).rejects.toThrow(/staff only/);
    await expect(getMessagesAdmin(A())).rejects.toThrow(/staff only/);
    await expectPgError(withContext(A(), (db) => db.query("insert into telegram_broadcasts(kind, body, run_date) values ('MANUAL', 'salom hammaga', current_date)")), PG.rls);
    const r = await withContext(A(), (db) => db.query("update telegram_auto_messages set is_enabled = true"));
    expect(r.rowCount).toBe(0);
  });
});

describe("automatic messages", () => {
  it("are switched off after installation: the daily job sends nothing", async () => {
    await link(A(), 101);
    expect(await runDailyMessages(at(FRI))).toEqual([]);
    expect(sent).toEqual([]);
    expect((await getMessagesAdmin(I())).auto.map((a) => [a.kind, a.isEnabled])).toEqual([["FRIDAY", false], ["WEEKLY", false], ["DEBT", false]]);
  });

  it("Friday greeting: only on Friday, once a day, and it can be switched off again", async () => {
    await link(A(), 101); await link(B(), 202);
    await enable("FRIDAY", "Juma ayyomingiz muborak!", [1, 2]); // weekdays are ignored: always Friday
    expect(await runDailyMessages(at(MON))).toEqual([]);
    expect(await runDailyMessages(at(FRI))).toEqual([{ kind: "FRIDAY", recipients: 2, failed: 0 }]);
    expect(sent).toHaveLength(2);
    expect(await runDailyMessages(at(FRI))).toEqual([]); // the same day again: nothing
    expect(sent).toHaveLength(2);
    await saveAutoMessage(I(), autoInput.parse({ kind: "FRIDAY", isEnabled: false, body: "Juma ayyomingiz muborak!", weekdays: [5] }));
    expect(await runDailyMessages(at("2026-11-20"))).toEqual([]); // next Friday, switched off
  });

  it("033 fix: a message set to 21:00 or 22:00 is sent (the time window no longer wraps past midnight)", async () => {
    await link(A(), 101);
    await saveAutoMessage(I(), autoInput.parse({ kind: "FRIDAY", isEnabled: true, body: "Juma ayyomingiz muborak!", weekdays: [5], sendTime: "22:00" }));
    expect(await runDailyMessages({ date: FRI, time: "21:45" })).toEqual([]);
    expect(await runDailyMessages({ date: FRI, time: "22:00" })).toEqual([{ kind: "FRIDAY", recipients: 1, failed: 0 }]);
  });

  it("weekly reminder on the chosen weekday; a person linked to two organisations gets it once", async () => {
    await link(A(), 101); await link(B(), 101); // the same chat for both organisations
    await enable("WEEKLY", "PRINTORA: {havola}", [3]);
    expect(await runDailyMessages(at(WED))).toEqual([{ kind: "WEEKLY", recipients: 1, failed: 0 }]);
    expect(sent.map((m) => m.text)).toEqual(["PRINTORA: https://demo.example"]);
  });

  it("debt reminder: only customers who owe, with their own amount", async () => {
    await link(A(), 101); await link(B(), 202);
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] })); // 70 000 so'm
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    await enable("DEBT", "{tashkilot}: qarzingiz {qarz}", [1, 4]);
    expect(await runDailyMessages(at(MON))).toEqual([{ kind: "DEBT", recipients: 1, failed: 0 }]);
    expect(sent).toHaveLength(1);
    expect(Number(sent[0].chat_id)).toBe(101); // org B has only a NEW order: no debt, no message
    expect(sent[0].text).toMatch(/^Org A: qarzingiz 70\s000\sso‘m$/);
  });

  it("the cron functions answer only to the daily job", async () => {
    await expectPgError(withContext(I(), (db) => db.query("select * from telegram_cron_recipients('WEEKLY', true)")), PG.raised);
    await expectPgError(withContext(A(), (db) => db.query("select * from telegram_cron_start('FRIDAY', current_date, '10:00')")), PG.raised);
  });

  it("text and weekdays are validated", () => {
    expect(autoInput.safeParse({ kind: "WEEKLY", isEnabled: true, body: "abc", weekdays: [1] }).success).toBe(false);
    expect(autoInput.safeParse({ kind: "WEEKLY", isEnabled: true, body: "Salom hammaga", weekdays: [] }).success).toBe(false);
    expect(autoInput.safeParse({ kind: "WEEKLY", isEnabled: true, body: "Salom hammaga", weekdays: [8] }).success).toBe(false);
    expect(autoInput.parse({ kind: "DEBT", isEnabled: true, body: "Salom hammaga", weekdays: [4, 1, 4] }).weekdays).toEqual([1, 4]);
    expect(fillMessage("{tashkilot} {qarz} {havola}", { org: "X", debtTiyin: 150000 })).toMatch(/^X 1\s500\sso‘m https:\/\/demo\.example$/);
  });
});

describe("scheduler endpoint", () => {
  const call = (auth?: string) => cronRoute(new NextRequest("https://demo.example/api/v1/cron/telegram", { headers: auth ? { authorization: auth } : {} }));
  it("does not exist without a secret; refuses a wrong one; runs with the right one", async () => {
    expect((await call("Bearer x")).status).toBe(404);
    vi.stubEnv("CRON_SECRET", "cron-secret-for-tests-only");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong-secret-for-tests!!")).status).toBe(401);
    const ok = await call("Bearer cron-secret-for-tests-only");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, sent: [], ownerReport: null }); // everything is switched off
  });
});

describe("021: the admin chooses the time (PO 18.11.2026)", () => {
  it("goes out at the chosen time, not before, and not more than 3 hours late; once a day", async () => {
    await link(A(), 101);
    await saveAutoMessage(I(), autoInput.parse({ kind: "WEEKLY", isEnabled: true, body: "Haftalik eslatma", weekdays: [3], sendTime: "14:30" }));
    expect((await getMessagesAdmin(I())).auto.find((a) => a.kind === "WEEKLY")?.sendTime).toBe("14:30");
    expect(await runDailyMessages(at(WED, "09:00"))).toEqual([]);
    expect(await runDailyMessages(at(WED, "14:15"))).toEqual([]);
    expect(await runDailyMessages(at(WED, "14:30"))).toEqual([{ kind: "WEEKLY", recipients: 1, failed: 0 }]);
    expect(await runDailyMessages(at(WED, "14:45"))).toEqual([]); // already sent today
    // next Wednesday the scheduler was down until the evening: a stale message is not sent
    expect(await runDailyMessages(at("2026-11-25", "17:30"))).toEqual([]);
    expect(await runDailyMessages(at("2026-11-25", "17:29"))).toEqual([{ kind: "WEEKLY", recipients: 1, failed: 0 }]);
  });

  it("only 06:00 … 22:00 in 15-minute steps; the database refuses anything else too", async () => {
    const base = { kind: "WEEKLY" as const, isEnabled: true, body: "Haftalik eslatma", weekdays: [3] };
    for (const bad of ["05:45", "22:15", "09:10", "9:00", "23:00", "abc"]) expect(autoInput.safeParse({ ...base, sendTime: bad }).success).toBe(false);
    for (const ok of ["06:00", "09:15", "22:00"]) expect(autoInput.parse({ ...base, sendTime: ok }).sendTime).toBe(ok);
    expect(autoInput.parse(base).sendTime).toBe("09:00");
    await expectPgError(withContext(I(), (db) => db.query("update telegram_auto_messages set send_time = '03:00' where kind = 'WEEKLY'")), { code: "23514" });
  });
});
