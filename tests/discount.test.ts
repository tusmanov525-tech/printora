/** 044_customer_discount (PO 30.11.2026): a customer's own discount, applied by itself to their new orders. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closePool, withContext } from "@/lib/db";
import { discountInput, getOrder, getOrgDiscount, OrderError, orderInput, placeOrder, setOrgDiscount } from "@/lib/services/orders";
import { fixtures, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });

describe("customer discount", () => {
  it("7%: every line is cheaper (whole so‘m), the order keeps 7% and what was saved; a placed order never changes", async () => {
    const { id: before } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 3 }] }));
    const list = (await getOrder(A(), before))!.items[0].unitTiyin;
    await setOrgDiscount(I(), f.orgA, 7);
    expect(await getOrgDiscount(A(), f.orgA)).toBe(7);
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 3 }] }));
    const o = (await getOrder(A(), id))!;
    const unit = Math.round((list * 93) / 100 / 100) * 100;
    expect(o.items[0]).toMatchObject({ unitTiyin: unit, listUnitTiyin: list, totalTiyin: unit * 3 });
    expect(o).toMatchObject({ discountPct: 7, savedTiyin: (list - unit) * 3, totalTiyin: unit * 3 });
    expect((await getOrder(A(), before))!).toMatchObject({ discountPct: 0, savedTiyin: 0, totalTiyin: list * 3 }); // unchanged
    await setOrgDiscount(I(), f.orgA, 0);
    const { id: after } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    expect((await getOrder(A(), after))!.items[0]).toMatchObject({ unitTiyin: list, listUnitTiyin: null });
  });

  it("only PRINTORA sets it; 0 … 50%; customers cannot change it even in the database", async () => {
    await expect(setOrgDiscount(A() as never, f.orgA, 20)).rejects.toBeInstanceOf(OrderError);
    expect(() => discountInput.parse({ discountPct: 60 })).toThrow();
    expect(discountInput.parse({ discountPct: "7.5" }).discountPct).toBe(7.5);
    const r = await withContext(A(), (db) => db.query("update organizations set discount_pct = 30 where id = $1", [f.orgA]));
    expect(r.rowCount).toBe(0);
    expect(await getOrgDiscount(I(), f.orgA)).toBe(0);
  });
});
