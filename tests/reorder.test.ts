/** Repeat order (PO 14.11.2026): an old order's books go into the cart — only what the customer can order today. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "@/lib/db";
import { reorderLines } from "@/lib/reorder";
import { bookInput, createBook, listCatalog } from "@/lib/services/books";
import { getOrder, orderInput, placeOrder } from "@/lib/services/orders";
import { fixtures, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });

describe("reorderLines", () => {
  it("keeps available books with the same quantities; skips the rest", () => {
    const r = reorderLines([{ bookId: "a", quantity: 40 }, { bookId: "b", quantity: 5 }, { bookId: "gone", quantity: 9 }], ["a", "b", "c"]);
    expect(r).toEqual({ lines: [{ bookId: "a", quantity: 40 }, { bookId: "b", quantity: 5 }], skipped: 1 });
  });
  it("adds up a book listed twice and caps the quantity like the cart", () => {
    expect(reorderLines([{ bookId: "a", quantity: 6000 }, { bookId: "a", quantity: 6000 }], ["a"]).lines).toEqual([{ bookId: "a", quantity: 10000 }]);
    expect(reorderLines([{ bookId: "a", quantity: 0 }], ["a"])).toEqual({ lines: [], skipped: 1 });
  });
});

describe("repeat order from a real order", () => {
  it("the order gives book ids; a book hidden since then is skipped; the repeated order uses today's price", async () => {
    const own = await createBook(I(), bookInput.parse({ title: "A markazi daftari", subject: "Ingliz tili", price: "30000", orgId: f.orgA }));
    const first = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 40 }, { bookId: own, quantity: 7 }] }));
    const o = (await getOrder(A(), first.id))!;
    expect(o.items.map((i) => [i.bookId, i.quantity]).sort()).toEqual([[f.book1, 40], [own, 7]].sort());
    // the private book is hidden afterwards
    const { updateBook } = await import("@/lib/services/books");
    await updateBook(I(), own, bookInput.parse({ title: "A markazi daftari", subject: "Ingliz tili", price: "30000", orgId: f.orgA, isActive: false }));
    const available = (await listCatalog(A(), {})).books.map((b) => b.id);
    const { lines, skipped } = reorderLines(o.items, available);
    expect([lines, skipped]).toEqual([[{ bookId: f.book1, quantity: 40 }], 1]);
    const again = await placeOrder(A(), f.orgA, orderInput.parse({ items: lines }));
    expect(again.totalTiyin).toBe(40 * 3_500_000);
    expect(again.code).not.toBe(first.code);
  });
});
