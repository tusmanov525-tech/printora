/** 043_order_feedback (PO 30.11.2026): after delivery the customer rates the order (Telegram or site). */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { feedbackInput, feedbackReport, getFeedback, saveFeedback } from "@/lib/services/feedback";
import { handleUpdate, notifyOrder } from "@/lib/services/telegram";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: string | number; text: string; reply_markup?: { inline_keyboard?: { callback_data?: string }[][] } }[];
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
  const owner = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000070','Tolib',true) returning id")).rows[0].id;
  await c.query("insert into internal_roles(user_id, role) values ($1,'PLATFORM_OWNER')", [owner]);
  await c.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, null, 700), ($2, $3, 501)", [owner, f.userA, f.orgA]);
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
async function delivered() {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }));
  for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]]) await changeOrderStatus(I(), id, statusInput.parse({ from, to }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "READY", to: "DELIVERED", note: "mijozga topshirildi" }));
  return id;
}
const tap = (chatId: number, data: string) => handleUpdate({ callback_query: { id: "cb1", data, from: { id: chatId }, message: { chat: { id: chatId, type: "private" } } } });

describe("order feedback", () => {
  it("after delivery the customer's Telegram gets ★ buttons; a tap saves the rating; a low one reaches the Owner", async () => {
    const id = await delivered();
    await notifyOrder(I(), id, { type: "status", status: "DELIVERED" });
    const ask = sent.find((s) => s.reply_markup?.inline_keyboard)!;
    expect(String(ask.chat_id)).toBe("501");
    expect(ask.reply_markup!.inline_keyboard![0].map((b) => b.callback_data)).toEqual([1, 2, 3, 4, 5].map((n) => `rate:${id}:${n}`));
    sent.length = 0;
    await tap(501, `rate:${id}:2`);
    expect((await getFeedback(I(), id))).toMatchObject({ rating: 2, via: "TELEGRAM" });
    expect(sent.some((s) => String(s.chat_id) === "700" && /Past baho: ★★☆☆☆/.test(s.text))).toBe(true);
    // a stranger's chat cannot rate it
    await tap(999, `rate:${id}:5`);
    expect((await getFeedback(I(), id))!.rating).toBe(2);
  });

  it("on the site: only for a delivered order of one's own organisation; the rating can be changed with a comment; the report counts", async () => {
    const id = await delivered();
    await expect(saveFeedback(B(), id, feedbackInput.parse({ rating: 5 }))).rejects.toThrow();
    const { id: open } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    await expect(saveFeedback(A(), open, feedbackInput.parse({ rating: 5 }))).rejects.toThrow(/delivered/);
    await saveFeedback(A(), id, feedbackInput.parse({ rating: 4 }));
    await saveFeedback(A(), id, feedbackInput.parse({ rating: 5, comment: "Muqovasi zo‘r" }));
    expect(await getFeedback(A(), id)).toMatchObject({ rating: 5, comment: "Muqovasi zo‘r", via: "SITE" });
    expect(await getFeedback(B(), id)).toBeNull(); // another customer sees nothing
    const r = await feedbackReport(I(), { from: today, to: today });
    expect(r).toMatchObject({ count: 1, average: 5, byRating: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 } });
    expect(r.rows[0]).toMatchObject({ orderId: id, rating: 5, comment: "Muqovasi zo‘r" });
    expect(() => feedbackInput.parse({ rating: 6 })).toThrow();
  });
});
