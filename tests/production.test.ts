/** Production queue (PO 14.11.2026): CONFIRMED = waiting, PRINTING = being printed; oldest first; totals per book. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput, type OrderStatus } from "@/lib/services/orders";
import { getProductionQueue } from "@/lib/services/production";
import { fixtures, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const move = (id: string, from: OrderStatus, to: OrderStatus, note?: string) => changeOrderStatus(I(), id, statusInput.parse({ from, to, note }));
const order = async (ctx: ReturnType<typeof A>, qty: number) => (await placeOrder(ctx, ctx.orgId, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }))).id;

describe("production queue", () => {
  it("shows only CONFIRMED (waiting) and PRINTING orders, oldest first, with books and totals", async () => {
    const a1 = await order(A(), 10); // stays NEW → not in the queue (the fixture order of org B is NEW too)
    const a2 = await order(A(), 20);
    const b1 = await order(B(), 30);
    const a3 = await order(A(), 5);
    await move(a2, "NEW", "CONFIRMED");
    await move(b1, "NEW", "CONFIRMED");
    await move(a3, "NEW", "CONFIRMED");
    await move(b1, "CONFIRMED", "PRINTING");
    await move(a3, "CONFIRMED", "PRINTING");
    const q = await getProductionQueue(I());
    expect(q.waiting.map((o) => o.id)).toEqual([a2]);
    expect(q.printing.map((o) => o.id)).toEqual([b1, a3]); // b1 went to printing first
    expect(q.printing[0]).toMatchObject({ orgName: "Org B", copies: 30, items: [{ title: "Book 1", quantity: 30 }] });
    expect(q.printingTotals).toEqual([{ title: "Book 1", copies: 35, orders: 2 }]);
    expect(q.waitingTotals).toEqual([{ title: "Book 1", copies: 20, orders: 1 }]);
    expect([...q.waiting, ...q.printing].some((o) => o.id === a1)).toBe(false);
  });

  it("an order leaves the queue when it becomes READY or is cancelled", async () => {
    const a = await order(A(), 3);
    const b = await order(B(), 4);
    await move(a, "NEW", "CONFIRMED"); await move(a, "CONFIRMED", "PRINTING"); await move(a, "PRINTING", "READY");
    await move(b, "NEW", "CONFIRMED"); await move(b, "CONFIRMED", "CANCELLED", "mijoz voz kechdi");
    const q = await getProductionQueue(I());
    expect([q.waiting.length, q.printing.length]).toEqual([0, 0]);
  });

  it("is for PRINTORA staff only", async () => {
    await expect(getProductionQueue(A())).rejects.toThrow(/staff only/);
  });
});
