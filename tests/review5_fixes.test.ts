/** ChatGPT review of step 3 (K-23, K-24) and PO decision K-24 (2026-11-09). */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { NextRequest } from "next/server";
import { closePool, withContext } from "@/lib/db";
import { createSession } from "@/lib/auth/session";
import { hasPermission, type InternalRole } from "@/lib/auth/permissions";
import { changeOrderStatus, getOrder, orderInput, OrderError, placeOrder, statusInput, unverifiedDeliveryAllowed, type OrderStatus } from "@/lib/services/orders";
import { POST as statusRoute } from "@/app/api/v1/internal/orders/[id]/status/route";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const myOrder = async () => (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }))).id;
const move = (id: string, from: OrderStatus, to: OrderStatus, note?: string) => changeOrderStatus(I(), id, statusInput.parse({ from, to, note }));
const errCode = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof OrderError ? e.code : String(e)));
async function readyOrder() {
  const id = await myOrder();
  for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]] as const) await move(id, from, to);
  return id;
}
async function owner<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
/** Calls the real API route as a browser would (same-origin, session cookie). */
async function callStatus(id: string, body: unknown, opts: { token?: string; origin?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", host: "localhost:3000", origin: opts.origin ?? "http://localhost:3000" };
  if (opts.token) headers.cookie = `printora_session=${opts.token}`;
  const req = new NextRequest(`http://localhost:3000/api/v1/internal/orders/${id}/status`, { method: "POST", headers, body: JSON.stringify(body) });
  const res = await statusRoute(req, { params: Promise.resolve({ id }) });
  return { status: res.status, body: await res.json() };
}

describe("K-23: DELIVERED without D-55 evidence only in local testing", () => {
  it("the switch: ALLOW_UNVERIFIED_DELIVERY=1 AND NODE_ENV not production", () => {
    expect(unverifiedDeliveryAllowed({ ALLOW_UNVERIFIED_DELIVERY: "1", NODE_ENV: "development" })).toBe(true);
    expect(unverifiedDeliveryAllowed({ ALLOW_UNVERIFIED_DELIVERY: "1", NODE_ENV: "test" })).toBe(true);
    expect(unverifiedDeliveryAllowed({ ALLOW_UNVERIFIED_DELIVERY: "1", NODE_ENV: "production" })).toBe(false);
    expect(unverifiedDeliveryAllowed({ NODE_ENV: "development" })).toBe(false);
    for (const v of ["0", "true", "yes", ""]) expect(unverifiedDeliveryAllowed({ ALLOW_UNVERIFIED_DELIVERY: v, NODE_ENV: "development" })).toBe(false);
  });

  it("switch off: the server refuses DELIVERED; the order stays READY and no history row is written", async () => {
    vi.stubEnv("ALLOW_UNVERIFIED_DELIVERY", "");
    const id = await readyOrder();
    expect(await errCode(move(id, "READY", "DELIVERED"))).toBe("delivery_evidence_required");
    const o = (await getOrder(I(), id))!;
    expect([o.status, o.history.length]).toEqual(["READY", 3]);
  });

  it("switch on but NODE_ENV=production: refused", async () => {
    const id = await readyOrder();
    vi.stubEnv("ALLOW_UNVERIFIED_DELIVERY", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect(await errCode(move(id, "READY", "DELIVERED"))).toBe("delivery_evidence_required");
    expect((await getOrder(I(), id))!.status).toBe("READY");
  });

  it("switch on in local testing: allowed", async () => {
    vi.stubEnv("ALLOW_UNVERIFIED_DELIVERY", "1");
    const id = await readyOrder();
    expect(await move(id, "READY", "DELIVERED")).toEqual({ status: "DELIVERED" });
  });

  it("the API answers 422 delivery_evidence_required when the switch is off", async () => {
    vi.stubEnv("ALLOW_UNVERIFIED_DELIVERY", "");
    const id = await readyOrder();
    const { token } = await createSession(f.admin);
    const r = await callStatus(id, { from: "READY", to: "DELIVERED" }, { token });
    expect([r.status, r.body.error.code]).toEqual([422, "delivery_evidence_required"]);
    expect((await getOrder(I(), id))!.status).toBe("READY");
  });

  it("other transitions do not depend on the switch", async () => {
    vi.stubEnv("ALLOW_UNVERIFIED_DELIVERY", "");
    const id = await myOrder();
    expect(await move(id, "NEW", "CONFIRMED")).toEqual({ status: "CONFIRMED" });
  });
});

describe("K-24 (PO decision): orders.manage only for PLATFORM_OWNER and PRINTORA_ADMIN", () => {
  it("permission table: only the two internal roles have orders.manage", () => {
    expect(hasPermission("PLATFORM_OWNER", "orders.manage")).toBe(true);
    expect(hasPermission("PRINTORA_ADMIN", "orders.manage")).toBe(true);
    expect(hasPermission(null, "orders.manage")).toBe(false);
    expect(hasPermission(undefined, "orders.manage")).toBe(false);
    for (const other of ["PRINTORA_STAFF", "OWNER", "ADMIN", "SUPER_ADMIN", "", "constructor", "toString", "__proto__"]) {
      expect(hasPermission(other as InternalRole, "orders.manage")).toBe(false);
    }
  });

  it("the database accepts no other internal role", async () => {
    await owner(async (c) => {
      const u = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000099','Other',true) returning id")).rows[0].id;
      for (const role of ["PRINTORA_STAFF", "SUPER_ADMIN", "OWNER"]) {
        await expectPgError(c.query("insert into internal_roles(user_id, role) values ($1,$2)", [u, role]), PG.check("internal_roles_role_check"));
      }
    });
  });

  it("API: PRINTORA_ADMIN and PLATFORM_OWNER may change a status", async () => {
    const platformOwner = await owner(async (c) => {
      await c.query("begin");
      await c.query("select set_config('app.zone','internal',true)");
      const id = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000098','Owner P',true) returning id")).rows[0].id;
      await c.query("insert into internal_roles(user_id, role) values ($1,'PLATFORM_OWNER')", [id]);
      await c.query("commit");
      return id as string;
    });
    const id = await myOrder();
    const admin = await createSession(f.admin);
    expect((await callStatus(id, { from: "NEW", to: "CONFIRMED" }, { token: admin.token })).status).toBe(200);
    const po = await createSession(platformOwner);
    expect((await callStatus(id, { from: "CONFIRMED", to: "PRINTING" }, { token: po.token })).status).toBe(200);
    expect((await getOrder(I(), id))!.history.map((h) => h.by)).toEqual(["Admin", "Owner P"]);
  });

  it("API: a customer OWNER is refused (403 forbidden), status unchanged", async () => {
    const id = await myOrder();
    const { token } = await createSession(f.userA);
    const r = await callStatus(id, { from: "NEW", to: "CONFIRMED" }, { token });
    expect([r.status, r.body.error.code]).toEqual([403, "forbidden"]);
    expect((await getOrder(I(), id))!.status).toBe("NEW");
  });

  it("API: a customer ADMIN (membership role ADMIN) is refused (403 forbidden)", async () => {
    const custAdmin = await owner(async (c) => {
      const id = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000021','Admin A',true) returning id")).rows[0].id;
      await c.query("insert into memberships(user_id, org_id, role) values ($1,$2,'ADMIN')", [id, f.orgA]);
      return id as string;
    });
    const id = await myOrder();
    const { token } = await createSession(custAdmin);
    const r = await callStatus(id, { from: "NEW", to: "CANCELLED", note: "x" }, { token });
    expect([r.status, r.body.error.code]).toEqual([403, "forbidden"]);
    expect((await getOrder(I(), id))!.status).toBe("NEW");
  });

  it("API: no session → 401; foreign origin → 403 even for an admin", async () => {
    const id = await myOrder();
    expect((await callStatus(id, { from: "NEW", to: "CONFIRMED" })).status).toBe(401);
    const { token } = await createSession(f.admin);
    const r = await callStatus(id, { from: "NEW", to: "CONFIRMED" }, { token, origin: "https://evil.example" });
    expect([r.status, r.body.error.code]).toEqual([403, "bad_origin"]);
    expect((await getOrder(I(), id))!.status).toBe("NEW");
  });

  it("database: a user without an internal role cannot change a status even in the internal zone", async () => {
    const id = await myOrder();
    const r = await withContext({ zone: "internal", userId: f.userA }, (db) => db.query("update orders set status = 'CONFIRMED' where id = $1", [id]));
    expect(r.rowCount).toBe(0);
    expect((await getOrder(I(), id))!.history).toEqual([]);
  });
});
