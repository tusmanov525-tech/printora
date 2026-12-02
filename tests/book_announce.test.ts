/** 062_book_announcements (PO 02.12.2026): tell the customers about a new book — subject first, own price, once. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { orderInput, placeOrder } from "@/lib/services/orders";
import { announceBook, announceInput, bookAudience } from "@/lib/services/bookAnnounce";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: string | number; text: string }[];
let newBook: string;
let oldBook: string;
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
  await asMigrator("insert into telegram_links(user_id, org_id, chat_id) values ($1, $2, 501), ($3, $4, 502)", [f.userA, f.orgA, f.userB, f.orgB]);
  // one orderable format (A4 + a paper), so the message carries the price
  await asMigrator("delete from paper_types");
  await asMigrator("insert into book_formats(code, price_pct, sheet_share, is_default, is_active, sort) values ('A4', 100, 1, true, true, 1) on conflict (code) do nothing");
  await asMigrator("update book_formats set price_pct = 100, cover_item_id = null, is_active = (code = 'A4')");
  await asMigrator("insert into paper_types(name, surcharge_per_page_tiyin, is_default, is_active, format_id) select 'Ofset', 0, true, true, id from book_formats where code = 'A4'");
  // a subject only orgA has ordered from
  oldBook = (await asMigrator("insert into books(title, subject, price_tiyin, is_active, is_test) values ('Eski daftar', 'Kimyo sinov', 2000000, true, true) returning id")).rows[0].id;
  newBook = (await asMigrator("insert into books(title, subject, level, pages, price_tiyin, is_active, is_test) values ('Yangi daftar', 'Kimyo sinov', '6-sinf', 96, 3800000, true, true) returning id")).rows[0].id;
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });

describe("new book announcement", () => {
  it("customers of the same subject first (with their own price and link); never twice; then everyone else", async () => {
    await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: oldBook, quantity: 1 }] })); // orgA takes this subject
    expect(await bookAudience(I(), newBook)).toMatchObject({ similar: 1, all: 2, sent: 0 });
    expect(await announceBook(I(), announceInput.parse({ bookId: newBook, scope: "similar" }))).toEqual({ customers: 1, failed: 0 });
    const msg = sent.find((m) => String(m.chat_id) === "501")!;
    expect(msg.text).toContain("Yangi kitob: Yangi daftar");
    expect(msg.text).toContain("sizning narxingiz");
    expect(msg.text).toContain("A4 — 38");
    expect(msg.text).toContain(`https://demo.example/workspace/catalog/${newBook}`);
    expect(sent.some((m) => String(m.chat_id) === "502")).toBe(false);
    expect(await bookAudience(I(), newBook)).toMatchObject({ similar: 0, all: 1, sent: 1 });
    expect(await announceBook(I(), announceInput.parse({ bookId: newBook, scope: "all" }))).toEqual({ customers: 1, failed: 0 }); // only orgB now
    expect(sent.filter((m) => String(m.chat_id) === "501")).toHaveLength(1);
  });

  it("review 02.12.2026: two clicks at the same time — each customer gets it once", async () => {
    const r = await Promise.all([1, 2].map(() => announceBook(I(), announceInput.parse({ bookId: newBook, scope: "all" }))));
    expect(r.map((x) => x.customers).sort()).toEqual([0, 2]);
    expect(sent.filter((m) => String(m.chat_id) === "501")).toHaveLength(1);
    expect(sent.filter((m) => String(m.chat_id) === "502")).toHaveLength(1);
  });

  it("staff only", async () => {
    expect(await bookAudience(A(), newBook)).toBeNull();
    await expect(announceBook(A() as never, announceInput.parse({ bookId: newBook, scope: "all" }))).rejects.toThrow();
  });
});
