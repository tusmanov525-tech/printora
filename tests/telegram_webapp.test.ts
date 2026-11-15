/**
 * 020_telegram_webapp (PO 15.11.2026): the customer store inside Telegram without a login code, and the bot's
 * quick buttons. Telegram itself is never called: fetch is replaced by a recorder.
 */
import { createHmac } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { handleUpdate, unlink } from "@/lib/services/telegram";
import { safeNext, verifyInitData } from "@/lib/auth/telegramWebApp";
import { loadSession, SESSION_COOKIE } from "@/lib/auth/session";
import { POST as tgLogin } from "@/app/api/v1/auth/telegram/route";
import pg from "pg";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

const TOKEN = "123:test-token-not-real";
let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: number | string; text: string; reply_markup?: unknown }[];
beforeEach(async () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", TOKEN);
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  vi.stubEnv("APP_BASE_URL", "https://demo.example");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: { body?: string }) => {
    sent.push(JSON.parse(init?.body ?? "{}"));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }));
  await resetDb(); f = await fixtures();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const say = (chatId: number, text: string) => handleUpdate({ message: { chat: { id: chatId, type: "private" }, from: { id: chatId }, text } });
const contact = (chatId: number, ownerId: number, phone: string) =>
  handleUpdate({ message: { chat: { id: chatId, type: "private" }, from: { id: chatId }, contact: { phone_number: phone, user_id: ownerId } } });
const markup = (m: { reply_markup?: unknown } | undefined) => JSON.stringify(m?.reply_markup ?? null);

/** initData exactly as Telegram signs it */
function initData(userId: number, opts: { token?: string; ageS?: number } = {}): string {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000) - (opts.ageS ?? 0)), query_id: "AAE", user: JSON.stringify({ id: userId, first_name: "T" }) });
  const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update(opts.token ?? TOKEN).digest();
  p.set("hash", createHmac("sha256", secret).update(check).digest("hex"));
  return p.toString();
}
const login = (body: unknown, origin = "https://demo.example") => tgLogin(new NextRequest("https://demo.example/api/v1/auth/telegram", {
  method: "POST", headers: { "content-type": "application/json", origin, host: "demo.example" }, body: JSON.stringify(body) }));

describe("Telegram signature", () => {
  it("accepts Telegram's own signature; refuses a wrong token, a changed user, old data and junk", () => {
    expect(verifyInitData(initData(42), TOKEN)).toEqual({ telegramUserId: 42 });
    expect(verifyInitData(initData(42, { token: "999:other" }), TOKEN)).toBeNull();
    expect(verifyInitData(initData(42).replace("%22id%22%3A42", "%22id%22%3A43"), TOKEN)).toBeNull();
    expect(verifyInitData(initData(42, { ageS: 3600 }), TOKEN)).toBeNull();
    expect(verifyInitData("", TOKEN)).toBeNull();
    expect(verifyInitData("hash=zz", TOKEN)).toBeNull();
    expect(verifyInitData(initData(42), undefined)).toBeNull();
  });

  it("after sign-in only customer cabinet pages may be opened", () => {
    expect(safeNext("/workspace/orders/50d85134-2422-4274-bfa3-5bf322d68db1")).toBe("/workspace/orders/50d85134-2422-4274-bfa3-5bf322d68db1");
    expect(safeNext("/workspace/balance")).toBe("/workspace/balance");
    for (const bad of ["/internal", "https://evil.example", "//evil.example", "/workspace/../internal", "/workspace?x=1", undefined, 5]) {
      expect(safeNext(bad)).toBe("/workspace");
    }
  });
});

describe("opening the store inside Telegram", () => {
  it("unknown Telegram account: no session; the bot asks for the phone number", async () => {
    const r = await login({ initData: initData(42) });
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe("need_contact");
    expect(r.cookies.get(SESSION_COOKIE)).toBeUndefined();
    expect(sent.at(-1)).toMatchObject({ chat_id: 42 });
    expect(markup(sent.at(-1))).toContain("request_contact");
  });

  it("own contact of a customer → entry without a code, as that customer, in the cabinet", async () => {
    await contact(42, 42, "998900000011"); // Owner A
    expect(sent[0].text).toMatch(/tasdiqlandi/);
    expect(markup(sent[0])).toContain("Buyurtmalarim");
    expect(markup(sent[1])).toContain("https://demo.example/tg");
    const r = await login({ initData: initData(42), next: "/workspace/orders" });
    expect(r.status).toBe(200);
    expect((await r.json()).redirect).toBe("/workspace/orders");
    const s = await loadSession(r.cookies.get(SESSION_COOKIE)!.value);
    expect(s).toMatchObject({ userId: f.userA, activeOrgId: f.orgA, internalRole: null });
    // another Telegram account gets nothing
    expect((await login({ initData: initData(43) })).status).toBe(403);
  });

  it("a notification link alone is not enough; someone else's contact is not enough", async () => {
    await withContext(I(), (db) => db.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, $2, 42)", [f.userA, f.orgA]));
    expect((await login({ initData: initData(42) })).status).toBe(403);
    await contact(42, 77, "998900000011"); // a forwarded contact of another person
    expect((await login({ initData: initData(42) })).status).toBe(403);
  });

  it("PRINTORA staff never enter this way (code login only)", async () => {
    await contact(50, 50, "998900000001"); // Admin
    expect(sent.at(-1)!.text).toMatch(/kirish kodi/i);
    expect(markup(sent.at(-1))).not.toContain("Buyurtmalarim");
    expect((await login({ initData: initData(50) })).status).toBe(403);
    // even if a customer becomes staff later, the old record stops working
    await contact(42, 42, "998900000011");
    const db = new pg.Client({ connectionString: migratorUrl() }); await db.connect();
    try {
      await db.query("begin"); await db.query("select set_config('app.zone','internal',true)");
      await db.query("insert into internal_roles(user_id, role) values ($1, 'PRINTORA_ADMIN')", [f.userA]);
      await db.query("commit");
    } finally { await db.end(); }
    expect((await login({ initData: initData(42) })).status).toBe(403);
  });

  it("a bad signature, another site and a blocked customer are refused", async () => {
    await contact(42, 42, "998900000011");
    expect((await login({ initData: initData(42, { token: "999:other" }) })).status).toBe(401);
    expect((await login({ initData: initData(42) }, "https://evil.example")).status).toBe(403);
    expect((await login({ initData: initData(42) })).status).toBe(200);
    await unlink(A()); // "Uzish" in the cabinet ends code-less entry too
    expect((await login({ initData: initData(42) })).status).toBe(403);
  });

  it("the record cannot be written or read by others through the runtime role", async () => {
    await contact(42, 42, "998900000011");
    await expectPgError(withContext(A(), (db) => db.query("insert into telegram_logins(chat_id, user_id, phone) values (99, $1, '+998900000011')", [f.userA])), { code: "42501" });
    const B = { zone: "workspace" as const, orgId: f.orgB, userId: f.userB };
    expect((await withContext(B, (db) => db.query("select * from telegram_logins"))).rowCount).toBe(0);
    expect((await withContext(A(), (db) => db.query("select * from telegram_logins"))).rowCount).toBe(1);
  });
});

describe("quick buttons in the bot", () => {
  it("my orders, my debt and repeat — only this customer's organisation", async () => {
    await contact(42, 42, "998900000011");
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }));
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    sent = [];
    await say(42, "📦 Buyurtmalarim");
    expect(sent[0].text).toContain("OA-000001");
    expect(sent[0].text).toContain("Tasdiqlandi");
    expect(sent[0].text).not.toContain("OB-"); // Org B's order is not shown
    expect(markup(sent[0])).toContain("/tg?next=%2Fworkspace%2Forders");
    sent = [];
    await say(42, "💰 Qarzim");
    expect(sent[0].text).toMatch(/Org A: qarz 70.000/);
    sent = [];
    await say(42, "🔁 Qayta buyurtma");
    expect(markup(sent[0])).toContain(encodeURIComponent(`/workspace/orders/${id}`));
  });

  it("a chat that is not known gets no data — only the request to confirm the phone", async () => {
    for (const text of ["📦 Buyurtmalarim", "💰 Qarzim", "🔁 Qayta buyurtma", "/qarz"]) {
      sent = [];
      await say(77, text);
      expect(sent).toHaveLength(1);
      expect(markup(sent[0])).toContain("request_contact");
      expect(sent[0].text).not.toMatch(/OA-|OB-|so‘m/);
    }
  });

  it("/start: a new person is asked for the phone; a known customer gets the buttons", async () => {
    await say(42, "/start");
    expect(markup(sent.at(-1))).toContain("request_contact");
    await contact(42, 42, "998900000011");
    sent = [];
    await say(42, "/start");
    expect(markup(sent[0])).toContain("Qarzim");
    expect(markup(sent[1])).toContain("web_app");
  });
});
