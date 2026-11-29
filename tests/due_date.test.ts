/** 042_order_due_date (PO 29.11.2026): «Qachongacha kerak?» on an order; the queue puts the nearest first. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, getOrder, orderInput, OrderError, placeOrder, setDueDate, statusInput } from "@/lib/services/orders";
import { getProductionQueue } from "@/lib/services/production";
import { buildOwnerReport } from "@/lib/services/ownerReport";
import { daysLeft, dueLevel } from "@/lib/due";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
const plus = (d: number) => new Date(Date.parse(today + "T00:00:00Z") + d * 86400000).toISOString().slice(0, 10);

describe("due date", () => {
  it("the customer gives it when ordering (optional; never in the past); PRINTORA changes or clears it; the customer cannot", async () => {
    expect(() => orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }], dueDate: plus(-1) })).toThrow(/O‘tgan/);
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }], dueDate: plus(5) }));
    expect((await getOrder(A(), id))!.dueDate).toBe(plus(5));
    const { id: noDue } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }], dueDate: "" }));
    expect((await getOrder(I(), noDue))!.dueDate).toBeNull();
    await setDueDate(I(), id, plus(2));
    expect((await getOrder(I(), id))!.dueDate).toBe(plus(2));
    await setDueDate(I(), id, null);
    expect((await getOrder(I(), id))!.dueDate).toBeNull();
    await expect(setDueDate(A() as never, id, plus(3))).rejects.toBeInstanceOf(OrderError);
    // the database refuses a date before the order day
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    await expect(m.query("update orders set due_date = $2::date where id = $1", [id, plus(-3)])).rejects.toThrow(/orders_due_date_not_past/);
    await m.end();
  });

  it("the queue puts the nearest due first; the daily report counts due soon and late; colours by days left", async () => {
    const mk = async (due: string | null) => {
      const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }], dueDate: due ?? "" }));
      await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
      return id;
    };
    const later = await mk(plus(10)), none = await mk(null), soon = await mk(plus(1));
    const q = await getProductionQueue(I());
    const order = q.waiting.map((o) => o.id).filter((x) => [later, none, soon].includes(x));
    expect(order).toEqual([soon, later, none]);
    // one becomes late (moved back in the database, as if days passed)
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    await m.query("update orders set created_at = created_at - interval '5 days', due_date = $2::date where id = $1", [later, plus(-1)]);
    await m.end();
    const r = await buildOwnerReport(I(), today);
    expect(r).toMatchObject({ dueSoon: 1, dueLate: 1 });
    expect([dueLevel(daysLeft(plus(-1), today)), dueLevel(daysLeft(plus(2), today)), dueLevel(daysLeft(plus(3), today))]).toEqual(["late", "soon", "ok"]);
  });
});
