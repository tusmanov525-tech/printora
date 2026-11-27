/**
 * Review 27.11.2026: lists showed only the newest 200 orders; search looked only inside those. Now: pages of 50,
 * search in the database, «only unpaid» counts every order (customer debt page, customer card).
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { listOrders, pageOrders } from "@/lib/services/orders";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  // 230 orders of customer A, oldest first; the oldest one is confirmed and unpaid
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  const start = Number((await c.query("select coalesce(max(org_number), 0) as n from orders where org_id = $1", [f.orgA])).rows[0].n);
  await c.query(
    `insert into orders(org_id, org_number, status, total_tiyin, created_by, placed_via, created_at)
     select $1, $2 + g, case when g = 1 then 'CONFIRMED' else 'NEW' end, 100000, $3, 'WORKSPACE', now() - make_interval(days => 300 - g)
       from generate_series(1, 230) g`, [f.orgA, start, f.userA]);
  await c.query(
    `insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin)
     select o.id, o.org_id, $2, 'Kitob', 100000, 1, 100000 from orders o where o.org_id = $1 and o.org_number > $3`, [f.orgA, f.book1, start]);
  await c.query("insert into order_number_counters(org_id, last_number) values ($1, $2) on conflict (org_id) do update set last_number = excluded.last_number", [f.orgA, start + 230]);
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

describe("order lists", () => {
  it("pages of 50: the total counts all, the last page holds the oldest; a page out of range shows the last", async () => {
    const p1 = await pageOrders(I(), { orgId: f.orgA });
    expect(p1.total).toBeGreaterThanOrEqual(230);
    expect(p1.rows).toHaveLength(50);
    expect(p1.pages).toBe(Math.ceil(p1.total / 50));
    const last = await pageOrders(I(), { orgId: f.orgA, page: 999 });
    expect(last.page).toBe(p1.pages);
    const all = [];
    for (let p = 1; p <= p1.pages; p++) all.push(...(await pageOrders(I(), { orgId: f.orgA, page: p })).rows.map((o) => o.id));
    expect(new Set(all).size).toBe(p1.total); // every order exactly once
  });

  it("search finds an order older than the newest 200; «only unpaid» finds the old debt; customers see only their own", async () => {
    const oldest = (await pageOrders(I(), { orgId: f.orgA, page: 999 })).rows.at(-1)!;
    const found = await pageOrders(I(), { q: oldest.code.slice(-6) });
    expect(found.rows.map((o) => o.id)).toContain(oldest.id);
    expect((await pageOrders(I(), { q: "%" })).total).toBe(0); // a typed % is a character, not «anything»
    const open = await listOrders(A(), { orgId: f.orgA, onlyOpen: true, limit: 5000 });
    expect(open.map((o) => o.id)).toContain(oldest.id);
    expect(open.every((o) => o.remainingTiyin > 0)).toBe(true);
    expect((await pageOrders(A(), { orgId: f.orgA })).total).toBe((await pageOrders(I(), { orgId: f.orgA })).total);
    const b = await pageOrders({ zone: "workspace", orgId: f.orgB, userId: f.userB }, { orgId: f.orgA });
    expect(b.total).toBe(0);
  });
});
