/** 049_customer_followups (PO 30.11.2026): regular customers who went quiet, and the calls to them. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { orderInput, placeOrder } from "@/lib/services/orders";
import { addFollowup, followupInput, quietCustomers } from "@/lib/services/quietCustomers";
import { buildOwnerReport, ownerReportText } from "@/lib/services/ownerReport";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const TODAY = "2026-11-30";
/** orders of orgA placed on these days */
async function ordersOn(days: string[]) {
  for (const d of days) {
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    await c.query("update orders set created_at = ($2::date + time '10:00') at time zone 'Asia/Tashkent' where id = $1", [id, d]);
    await c.end();
  }
}

describe("quiet customers", () => {
  it("every 10 days, last one 40 days ago → quiet; once called it moves down; the evening report counts it", async () => {
    await ordersOn(["2026-09-01", "2026-09-11", "2026-09-21", "2026-10-01", "2026-10-21"]);
    const [c] = (await quietCustomers(I(), TODAY)).filter((x) => x.orgId === f.orgA);
    expect(c).toMatchObject({ orders: 5, lastOrder: "2026-10-21", daysSince: 40, usualGap: 13, calledRecently: false });
    expect(ownerReportText(await buildOwnerReport(I(), TODAY))).toContain("doimiy mijoz jim qoldi");
    await addFollowup(I(), followupInput.parse({ orgId: f.orgA, note: "yangi chorakda buyurtma beradi" }));
    const [d] = (await quietCustomers(I(), TODAY)).filter((x) => x.orgId === f.orgA);
    expect(d.lastCall).toMatchObject({ note: "yangi chorakda buyurtma beradi", by: "Admin" });
    expect(d.calledRecently).toBe(true);
  });

  it("not quiet: still in rhythm, too few orders, or a slow customer within twice their gap", async () => {
    await ordersOn(["2026-11-01", "2026-11-11", "2026-11-21"]);
    expect((await quietCustomers(I(), TODAY)).some((x) => x.orgId === f.orgA)).toBe(false);
    expect((await quietCustomers(I(), "2026-12-15")).some((x) => x.orgId === f.orgA)).toBe(false); // 24 days < 30
    expect((await quietCustomers(I(), "2026-12-25")).some((x) => x.orgId === f.orgA)).toBe(true); // 34 days ≥ max(30, 20)
  });

  it("staff only: customers see nothing and cannot write calls", async () => {
    await ordersOn(["2026-08-01", "2026-08-11", "2026-08-21"]);
    expect(await quietCustomers(A(), TODAY)).toEqual([]);
    await expect(addFollowup(A(), followupInput.parse({ orgId: f.orgA, note: "salom salom" }))).rejects.toThrow();
    await expect(withContext(A(), (db) => db.query("insert into customer_followups(org_id, note, is_test, created_by) values ($1, 'xxx', true, $2)", [f.orgA, f.userA]))).rejects.toThrow();
    expect(followupInput.safeParse({ orgId: f.orgA, note: "a" }).success).toBe(false);
  });
});
