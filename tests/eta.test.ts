/** 060_order_eta (PO 1.12.2026): when an order will be ready — pace, queue, size; told on confirming; late ones; the speed report. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, getOrder, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { addWorkdays, estimateReady, etaDays } from "@/lib/services/eta";
import { productionSpeed } from "@/lib/services/productionSpeed";
import { todayActions } from "@/lib/services/todayActions";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const today = todayYmd();
async function order(qty: number) { return (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }))).id; }
const step = (id: string, from: string, to: string) => changeOrderStatus(I(), id, statusInput.parse({ from, to }));

describe("ready-day estimate", () => {
  it("working days skip Sunday; the math: (queue + copies) ÷ pace, plus confirming; no history → 3 days", () => {
    expect(addWorkdays("2026-12-05", 1)).toBe("2026-12-07"); // Saturday + 1 → Monday
    expect(addWorkdays("2026-12-01", 3)).toBe("2026-12-04");
    expect(etaDays({ queueCopies: 0, perDay: 0, confirmHours: null }, 50, true)).toBe(3);
    expect(etaDays({ queueCopies: 300, perDay: 100, confirmHours: 20 }, 100, false)).toBe(5); // 4 days making + 1 confirming
    expect(etaDays({ queueCopies: 300, perDay: 100, confirmHours: 20 }, 0, true)).toBe(3);
  });

  it("with a pace of 100 copies made ready: a confirmed order gets its day; the customer's cart sees an estimate too", async () => {
    // history: 2 600 copies made ready in the last 30 days → 100 a working day
    const done = await order(2600);
    await step(done, "NEW", "CONFIRMED"); await step(done, "CONFIRMED", "PRINTING"); await step(done, "PRINTING", "READY");
    const q = await order(200);
    await step(q, "NEW", "CONFIRMED"); // queue now 200 → 2 working days
    expect((await getOrder(A(), q))!.etaDate).toBe(addWorkdays(today, 2));
    expect(await estimateReady(A(), 100, today)).toBe(addWorkdays(today, etaDays({ queueCopies: 200, perDay: 100, confirmHours: 0 }, 100, false)));
    const s = await productionSpeed(I());
    expect(s).toMatchObject({ perDay: 100, queueCopies: 200 });
    expect(s.months[0].orders).toBe(1);
  });

  it("an order past the day the customer was told shows in «Bugungi ishlar»", async () => {
    const id = await order(10);
    await step(id, "NEW", "CONFIRMED");
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    await c.query("update orders set eta_date = $2::date where id = $1", [id, addWorkdays("2026-01-01", 1)]);
    await c.end();
    expect((await todayActions(I(), today)).some((a) => a.key === "eta")).toBe(true);
  });
});
