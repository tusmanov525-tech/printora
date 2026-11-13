/**
 * 014_private_books (PO 13.11.2026): PRINTORA books are visible to everyone; a customer's own books only to that
 * customer (and PRINTORA staff); a PDF sent to the bot becomes a request that staff accept (private book) or reject.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closePool, withContext } from "@/lib/db";
import { bookInput, createBook, getCatalogBook, listAllBooks, listCatalog } from "@/lib/services/books";
import { OrderError, orderInput, placeOrder } from "@/lib/services/orders";
import { acceptInput, acceptRequest, listRequests, rejectRequest, RequestError } from "@/lib/services/bookRequests";
import { createLinkCode, handleUpdate } from "@/lib/services/telegram";
import { expectPgError, fixtures, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: number | string; text: string }[];
let copied: { chat_id: string; from_chat_id: number; message_id: number; caption: string }[];
beforeEach(async () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? "{}");
    if (String(u).endsWith("/copyMessage")) { copied.push(body); return new Response(JSON.stringify({ ok: true, result: { message_id: 77 } })); }
    sent.push(body); return new Response("{}");
  }));
  copied = [];
  await resetDb(); f = await fixtures();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const privateFor = (orgId: string, title = "A markazi ish daftari") =>
  createBook(I(), bookInput.parse({ title, subject: "Ingliz tili", price: "30000", orgId }));
const err = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof OrderError || e instanceof RequestError ? e.code : String(e)));
const start = (chatId: number, text: string) => handleUpdate({ message: { chat: { id: chatId, type: "private" }, text } });
const pdf = (chatId: number, name = "Mening kitobim.pdf", mime = "application/pdf", size = 1000) =>
  handleUpdate({ message: { message_id: 10, chat: { id: chatId, type: "private" }, document: { file_id: "FILE-" + name, file_name: name, mime_type: mime, file_size: size }, caption: "100 dona kerak" } });

describe("private books", () => {
  it("visible to the owner and staff only; PRINTORA books to everyone", async () => {
    const id = await privateFor(f.orgA);
    expect((await listCatalog(A(), {})).books.map((b) => b.title)).toEqual(expect.arrayContaining(["A markazi ish daftari", "Book 1"]));
    expect((await listCatalog(B(), {})).books.map((b) => b.title)).not.toContain("A markazi ish daftari");
    expect(await getCatalogBook(B(), id)).toBeNull();
    expect((await getCatalogBook(A(), id))?.orgId).toBe(f.orgA);
    expect((await listAllBooks(I())).find((b) => b.id === id)?.ownerName).toBe("Org A");
  });

  it("only the owner can order it — the service and the database refuse others", async () => {
    const id = await privateFor(f.orgA);
    expect((await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: id, quantity: 2 }] }))).code).toMatch(/^OA-/);
    expect(await err(placeOrder(B(), f.orgB, orderInput.parse({ items: [{ bookId: id, quantity: 1 }] })))).toBe("book_unavailable");
    expect(await err(placeOrder(I(), f.orgB, orderInput.parse({ items: [{ bookId: id, quantity: 1 }] })))).toBe("book_unavailable");
    // directly in the database, as staff, bypassing the service
    await expectPgError(withContext(I(), async (db) => {
      const o = (await db.query("insert into orders(org_id, total_tiyin, created_by, placed_via) values ($1, 3000000, $2, 'PRINTORA') returning id", [f.orgB, f.admin])).rows[0].id;
      await db.query("insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,'x',3000000,1,3000000)", [o, f.orgB, id]);
    }), PG.check("order_items_book_owner"));
  });

  it("a customer cannot read another customer's private book even directly", async () => {
    const id = await privateFor(f.orgA);
    const r = await withContext(B(), (db) => db.query("select * from books where id = $1", [id]));
    expect(r.rowCount).toBe(0);
  });
});

describe("PDF requests through the bot", () => {
  async function linkA(chatId = 555) {
    const { url } = await createLinkCode(A());
    await start(chatId, `/start ${new URL(url).searchParams.get("start")}`);
    sent = [];
  }

  it("a linked customer's PDF becomes a request for its organisation; staff are told", async () => {
    const { url } = await createLinkCode(I());
    await start(303, `/start ${new URL(url).searchParams.get("start")}`); // staff chat
    await linkA();
    await pdf(555);
    expect(sent.find((m) => Number(m.chat_id) === 555)?.text).toMatch(/qabul qilindi/);
    expect(sent.find((m) => Number(m.chat_id) === 303)?.text).toMatch(/Yangi kitob so‘rovi/);
    const mine = await listRequests(A());
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ orgId: f.orgA, fileName: "Mening kitobim.pdf", comment: "100 dona kerak", status: "NEW" });
    expect(await listRequests(B())).toHaveLength(0);
  });

  it("not linked or not a PDF: no request", async () => {
    await pdf(777);
    expect(sent.at(-1)!.text).toMatch(/Telegramga ulash/);
    await linkA();
    await pdf(555, "rasm.jpg", "image/jpeg");
    expect(sent.at(-1)!.text).toMatch(/Faqat PDF/);
    expect(await listRequests(I())).toHaveLength(0);
  });

  it("015: a big PDF (350 MB) is accepted; the file goes to the PRINTORA files chat, the site keeps only name and link", async () => {
    const { url } = await createLinkCode(I());
    await start(303, `/start ${new URL(url).searchParams.get("start")}`); // staff member's own chat
    // a staff member makes a group the files chat; a stranger cannot
    await handleUpdate({ message: { chat: { id: -1009999, type: "supergroup" }, from: { id: 42 }, text: "/printora_fayllar" } });
    expect(sent.at(-1)!.text).toMatch(/faqat/i);
    await handleUpdate({ message: { chat: { id: -1001234567890, type: "supergroup" }, from: { id: 303 }, text: "/printora_fayllar@printora_uz_bot" } });
    expect(sent.at(-1)!.text).toMatch(/ulandi/);
    await linkA();
    await pdf(555, "Katta kitob.pdf", "application/pdf", 350 * 1024 * 1024);
    expect(copied).toHaveLength(1);
    expect(copied[0]).toMatchObject({ chat_id: "-1001234567890", from_chat_id: 555, message_id: 10 });
    expect(copied[0].caption).toContain("Org A");
    const [rq] = await listRequests(I());
    expect(rq).toMatchObject({ fileName: "Katta kitob.pdf", fileSize: 350 * 1024 * 1024, filesLink: "https://t.me/c/1234567890/77" });
    expect(sent.find((m) => Number(m.chat_id) === 303)?.text).toContain("https://t.me/c/1234567890/77");
  });

  it("015: at most 10 PDFs a day and at most 20 waiting per customer", async () => {
    await linkA();
    for (let i = 0; i < 10; i++) await pdf(555, `k${i}.pdf`);
    expect(await listRequests(A())).toHaveLength(10);
    await pdf(555, "k10.pdf");
    expect(sent.at(-1)!.text).toMatch(/kunlik limit/);
    expect(await listRequests(A())).toHaveLength(10);
    // 20 waiting: move 10 of them to yesterday so the daily limit does not apply, then fill up
    const c = new (await import("pg")).default.Client({ connectionString: (await import("./helpers")).migratorUrl() });
    await c.connect();
    await c.query("update book_requests set created_at = now() - interval '2 days'");
    await c.end();
    for (let i = 0; i < 10; i++) await pdf(555, `m${i}.pdf`);
    expect(await listRequests(A())).toHaveLength(20);
    await pdf(555, "m10.pdf");
    expect(sent.at(-1)!.text).toMatch(/20 ta so‘rov/);
  });

  it("accept → the customer's private book (only theirs); the customer is told; decisions are final", async () => {
    await linkA();
    await pdf(555);
    const [rq] = await listRequests(I());
    const { bookId } = await acceptRequest(I(), rq.id, acceptInput.parse({ title: "Mening kitobim", subject: "Ingliz tili", price: "42000" }));
    expect((await getCatalogBook(A(), bookId))?.title).toBe("Mening kitobim");
    expect(await getCatalogBook(B(), bookId)).toBeNull();
    expect(sent.at(-1)!.text).toMatch(/katalogingizga qo‘shildi/);
    expect((await listRequests(A()))[0]).toMatchObject({ status: "ACCEPTED", bookId });
    expect(await err(rejectRequest(I(), rq.id, "kech"))).toBe("decided");
  });

  it("reject needs a reason, which the customer sees; customers cannot decide", async () => {
    await linkA();
    await pdf(555);
    const [rq] = await listRequests(I());
    expect(await err(rejectRequest(A(), rq.id, "o‘zim"))).toBe("not_allowed");
    await expectPgError(withContext(I(), (db) => db.query("update book_requests set status = 'REJECTED' where id = $1", [rq.id])), PG.check("book_requests_decision"));
    await rejectRequest(I(), rq.id, "Fayl o‘qilmaydi");
    expect((await listRequests(A()))[0]).toMatchObject({ status: "REJECTED", decisionNote: "Fayl o‘qilmaydi" });
    expect(sent.at(-1)!.text).toMatch(/Fayl o‘qilmaydi/);
  });
});
