/**
 * D-60 / 013_telegram (PO 13.11.2026): link a Telegram chat with a one-time code, send order notifications.
 * Telegram itself is never called: fetch is replaced by a recorder.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { createLinkCode, handleUpdate, isLinked, notifyOrder, telegramConfigured, unlink } from "@/lib/services/telegram";
import { POST as webhook } from "@/app/api/v1/telegram/webhook/route";
import { verifyOtp } from "@/lib/auth/otp";
import { expectPgError, fixtures, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: number | string; text: string }[];
beforeEach(async () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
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
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const start = (chatId: number, text: string) => handleUpdate({ message: { chat: { id: chatId, type: "private" }, text } });
const codeOf = (url: string) => new URL(url).searchParams.get("start")!;

describe("linking a chat", () => {
  it("customer: code → /start → linked for its organisation; the bot answers", async () => {
    const { url } = await createLinkCode(A());
    expect(url).toMatch(/^https:\/\/t\.me\/printora_uz_bot\?start=[A-Za-z0-9_-]{24}$/);
    expect(await isLinked(A())).toBe(false);
    await start(555, `/start ${codeOf(url)}`);
    expect(await isLinked(A())).toBe(true);
    expect(sent.at(-1)).toMatchObject({ chat_id: 555 });
    expect(sent.at(-1)!.text).toContain("Org A");
  });

  it("a code works once; an unknown or used code links nothing", async () => {
    const { url } = await createLinkCode(A());
    await start(555, `/start ${codeOf(url)}`);
    await start(666, `/start ${codeOf(url)}`);
    await start(777, "/start AAAAAAAAAAAAAAAAAAAAAAAA");
    const chats = await withContext(I(), async (db) => (await db.query("select chat_id from telegram_links")).rows.map((r) => Number(r.chat_id)));
    expect(chats).toEqual([555]);
    expect(sent.at(-1)!.text).toMatch(/eskirgan/);
  });

  it("customers cannot create codes for another organisation or see other links", async () => {
    await expectPgError(withContext(A(), (db) => db.query(
      "insert into telegram_link_codes(code, user_id, org_id, expires_at) values ('BBBBBBBBBBBBBBBBBBBBBBBB', $1, $2, now() + interval '1 hour')", [f.userA, f.orgB])), PG.rls);
    const { url } = await createLinkCode(B());
    await start(888, `/start ${codeOf(url)}`);
    const seen = await withContext(A(), async (db) => (await db.query("select * from telegram_links")).rowCount);
    expect(seen).toBe(0);
  });

  it("group chats are ignored; unlink removes the link", async () => {
    const { url } = await createLinkCode(A());
    await handleUpdate({ message: { chat: { id: -100123, type: "group" }, text: `/start ${codeOf(url)}` } });
    expect(await isLinked(A())).toBe(false);
    await start(555, `/start ${codeOf(url)}`);
    expect(await isLinked(A())).toBe(true);
    await unlink(A());
    expect(await isLinked(A())).toBe(false);
  });
});

describe("notifications", () => {
  it("customer gets status messages; staff get new-order messages; nothing for others", async () => {
    await start(101, `/start ${codeOf((await createLinkCode(A())).url)}`); // customer A
    await start(202, `/start ${codeOf((await createLinkCode(B())).url)}`); // customer B
    await start(303, `/start ${codeOf((await createLinkCode(I())).url)}`); // staff
    sent = [];
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    await notifyOrder(A(), id, { type: "created" });
    expect(sent.map((m) => Number(m.chat_id))).toEqual([303]);
    expect(sent[0].text).toContain("https://demo.example/internal/orders/");
    sent = [];
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    await notifyOrder(I(), id, { type: "status", status: "CONFIRMED" });
    sent = [];
    await notifyOrder(B(), id, { type: "status", status: "CONFIRMED" }); // another customer may not trigger notices
    expect(sent).toEqual([]);
    await notifyOrder(I(), id, { type: "status", status: "CONFIRMED" });
    expect(sent.map((m) => Number(m.chat_id))).toEqual([101]);
    expect(sent[0].text).toContain("Tasdiqlandi");
  });

  it("is silent when the bot is not configured, and a Telegram failure never throws", async () => {
    vi.stubEnv("TELEGRAM_BOT_USERNAME", "");
    expect(telegramConfigured()).toBe(false);
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    await notifyOrder(A(), id, { type: "created" });
    expect(sent).toEqual([]);
    vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    await expect(notifyOrder(A(), id, { type: "created" })).resolves.toBeUndefined();
  });
});

describe("webhook", () => {
  const call = (secret?: string) => webhook(new NextRequest("https://demo.example/api/v1/telegram/webhook", {
    method: "POST", headers: { "content-type": "application/json", ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}) },
    body: JSON.stringify({ message: { chat: { id: 1, type: "private" }, text: "/start" } }),
  }));
  it("does not exist without a secret; refuses a wrong secret; accepts the right one", async () => {
    expect((await call("x")).status).toBe(404);
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "s3cret-value-for-tests");
    expect((await call()).status).toBe(401);
    expect((await call("wrong-value-for-tests!")).status).toBe(401);
    expect((await call("s3cret-value-for-tests")).status).toBe(200);
    expect(sent.at(-1)!.text).toMatch(/PRINTORA/);
  });
});

describe("login code through Telegram (PO 13.11.2026, instead of SMS)", () => {
  const contact = (chatId: number, fromId: number, ownerId: number, phone: string) =>
    handleUpdate({ message: { chat: { id: chatId, type: "private" }, from: { id: fromId }, contact: { phone_number: phone, user_id: ownerId } } });
  const codeIn = (text: string) => /(\d{6})/.exec(text)?.[1];

  it("/start login asks for the phone with a contact button", async () => {
    await start(900, "/start login");
    expect(sent.at(-1)!.text).toMatch(/Raqamni yuborish/);
    expect(JSON.stringify((sent.at(-1) as { reply_markup?: unknown }).reply_markup)).toContain("request_contact");
  });

  it("own contact of a registered user → a code in Telegram that logs in", async () => {
    await contact(900, 42, 42, "998900000011"); // Owner A (fixtures)
    const code = sent.map((m) => codeIn(m.text)).find(Boolean)!; // 020: the code comes with the "confirmed" message
    expect(code).toMatch(/^\d{6}$/);
    expect(await verifyOtp("+998900000011", code)).toMatchObject({ ok: true, userId: f.userA });
  });

  it("someone else's contact gets no code; an unknown number gets no code", async () => {
    await contact(900, 42, 77, "998900000011");
    expect(codeIn(sent.at(-1)!.text)).toBeUndefined();
    await contact(900, 42, 42, "+998909999999");
    expect(sent.at(-1)!.text).toMatch(/ro‘yxatdan o‘tmagan/);
    expect(codeIn(sent.at(-1)!.text)).toBeUndefined();
  });

  it("the same limits as SMS codes apply", async () => {
    for (let i = 0; i < 3; i++) await contact(900, 42, 42, "998900000011");
    await contact(900, 42, 42, "998900000011");
    expect(sent.at(-1)!.text).toMatch(/Juda ko‘p/);
  });
});
