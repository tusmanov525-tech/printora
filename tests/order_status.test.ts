/** Step 3: order statuses (PO decision 2026-11-09 item 5). Rules: db/migrations/006_order_status.sql. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, getOrder, listOrders, orderInput, OrderError, placeOrder, STATUS_FLOW, statusInput, type OrderStatus } from "@/lib/services/orders";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
// K-23: DELIVERED needs the local-test switch; these tests run the full path in local-test mode.
beforeEach(async () => { vi.stubEnv("ALLOW_UNVERIFIED_DELIVERY", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const myOrder = async () => (await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }))).id;
// PO 13.11.2026 (012): staff confirm DELIVERED with a note how they know the books arrived
const move = (id: string, from: OrderStatus, to: OrderStatus, note?: string) =>
  changeOrderStatus(I(), id, statusInput.parse({ from, to, note: note ?? (to === "DELIVERED" ? "Mijoz telefonda tasdiqladi" : undefined) }));
const errCode = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof OrderError ? e.code : String(e)));
const rawStatus = (ctx: Parameters<typeof withContext>[0], id: string, to: string) =>
  withContext(ctx, (db) => db.query("update orders set status = $2 where id = $1", [id, to]));

describe("step 3: the normal path, recorded in history and audit", () => {
  it("NEW → CONFIRMED → PRINTING → READY → DELIVERED by PRINTORA staff", async () => {
    const id = await myOrder();
    const path: OrderStatus[] = ["NEW", "CONFIRMED", "PRINTING", "READY", "DELIVERED"];
    for (let k = 1; k < path.length; k++) expect(await move(id, path[k - 1], path[k])).toMatchObject({ status: path[k] });
    const o = (await getOrder(I(), id))!;
    expect(o.status).toBe("DELIVERED");
    expect(o.history.map((h) => [h.from, h.to, h.by])).toEqual([
      ["NEW", "CONFIRMED", "Admin"], ["CONFIRMED", "PRINTING", "Admin"], ["PRINTING", "READY", "Admin"], ["READY", "DELIVERED", "Admin"],
    ]);
    const a = await withContext(I(), (db) => db.query("select details->>'from' f, details->>'to' t, actor_user_id from audit_log where action = 'order.status' and entity_id = $1 order by id", [id]));
    expect(a.rows).toEqual([
      { f: "NEW", t: "CONFIRMED", actor_user_id: f.admin }, { f: "CONFIRMED", t: "PRINTING", actor_user_id: f.admin },
      { f: "PRINTING", t: "READY", actor_user_id: f.admin }, { f: "READY", t: "DELIVERED", actor_user_id: f.admin },
    ]);
  });

  it("the service flow table matches the database rule for every pair of statuses", async () => {
    const all = Object.keys(STATUS_FLOW) as OrderStatus[];
    const r = await withContext(I(), (db) => db.query(
      "select a, b, order_status_allowed(a, b) ok from unnest($1::text[]) a cross join unnest($1::text[]) b", [all]));
    for (const row of r.rows) expect([row.a, row.b, row.ok]).toEqual([row.a, row.b, STATUS_FLOW[row.a as OrderStatus].includes(row.b)]);
  });
});

describe("step 3: transitions that are refused", () => {
  it("skipping a step is refused by the service and by the database", async () => {
    const id = await myOrder();
    expect(await errCode(move(id, "NEW", "READY"))).toBe("status_not_allowed");
    await expectPgError(rawStatus(I(), id, "READY"), { ...PG.raised, message: /NEW -> READY is not allowed/ });
    expect((await getOrder(I(), id))!.status).toBe("NEW");
  });

  it("going back is refused (CONFIRMED → NEW)", async () => {
    const id = await myOrder();
    await move(id, "NEW", "CONFIRMED");
    expect(await errCode(move(id, "CONFIRMED", "NEW"))).toBe("status_not_allowed");
    await expectPgError(rawStatus(I(), id, "NEW"), { ...PG.raised, message: /CONFIRMED -> NEW is not allowed/ });
  });

  it("DELIVERED and CANCELLED are final", async () => {
    const d = await myOrder();
    for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"], ["READY", "DELIVERED"]] as const) await move(d, from, to);
    const c = await myOrder();
    await move(c, "NEW", "CANCELLED", "Mijoz voz kechdi");
    for (const to of ["NEW", "CONFIRMED", "PRINTING", "READY", "CANCELLED"]) {
      await expectPgError(rawStatus(I(), d, to), PG.raised);
    }
    for (const to of ["NEW", "CONFIRMED", "PRINTING", "READY", "DELIVERED"]) {
      await expectPgError(rawStatus(I(), c, to), PG.raised);
    }
  });

  it("cancelling after printing has started is not offered in v0.1 (D-57 PROPOSED DEFAULT)", async () => {
    const id = await myOrder();
    await move(id, "NEW", "CONFIRMED");
    await move(id, "CONFIRMED", "PRINTING");
    expect(await errCode(move(id, "PRINTING", "CANCELLED", "kech"))).toBe("status_not_allowed");
    await expectPgError(rawStatus(I(), id, "CANCELLED"), PG.raised);
  });
});

describe("step 3: cancellation needs a reason", () => {
  it("validation requires a reason; the database refuses a cancel without one", async () => {
    expect(statusInput.safeParse({ from: "NEW", to: "CANCELLED" }).success).toBe(false);
    expect(statusInput.safeParse({ from: "NEW", to: "CANCELLED", note: "   " }).success).toBe(false);
    expect(statusInput.safeParse({ from: "NEW", to: "CANCELLED", note: "x".repeat(501) }).success).toBe(false);
    const id = await myOrder();
    await expectPgError(rawStatus(I(), id, "CANCELLED"), PG.check("order_status_events_cancel_note"));
    expect((await getOrder(I(), id))!.status).toBe("NEW");
  });

  it("the reason is stored and shown to the customer, without the staff member's name", async () => {
    const id = await myOrder();
    await move(id, "NEW", "CANCELLED", "Kitob tirajdan chiqarildi");
    const mine = (await getOrder(A(), id))!;
    expect(mine.status).toBe("CANCELLED");
    expect(mine.history).toMatchObject([{ from: "NEW", to: "CANCELLED", note: "Kitob tirajdan chiqarildi", by: null }]);
    expect((await getOrder(I(), id))!.history[0].by).toBe("Admin");
  });
});

describe("step 3: only PRINTORA staff change statuses", () => {
  it("the customer cannot: service refuses, raw UPDATE changes 0 rows, history stays empty", async () => {
    const id = await myOrder();
    expect(await errCode(changeOrderStatus(A(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" })))).toBe("status_not_allowed");
    expect((await rawStatus(A(), id, "CONFIRMED")).rowCount).toBe(0);
    const o = (await getOrder(A(), id))!;
    expect([o.status, o.history]).toEqual(["NEW", []]);
  });

  it("a customer user id in the internal zone (no PRINTORA role) cannot either (K-02)", async () => {
    const id = await myOrder();
    expect(await errCode(changeOrderStatus({ zone: "internal", userId: f.userA }, id, statusInput.parse({ from: "NEW", to: "CONFIRMED" })))).toBe("not_found");
    expect((await getOrder(I(), id))!.status).toBe("NEW");
  });

  it("unknown order: not_found", async () => {
    expect(await errCode(move("00000000-0000-0000-0000-000000000000", "NEW", "CONFIRMED"))).toBe("not_found");
  });
});

describe("step 3: concurrent changes do not overwrite each other", () => {
  it("a change based on an old status is refused with status_conflict and the current status", async () => {
    const id = await myOrder();
    await move(id, "NEW", "CONFIRMED");
    const e = await move(id, "NEW", "CANCELLED", "eski sahifa").then(() => null, (x) => x as OrderError);
    expect([e?.code, e?.current]).toEqual(["status_conflict", "CONFIRMED"]);
    expect((await getOrder(I(), id))!.history).toHaveLength(1);
  });

  it("two staff members pressing at the same time: exactly one wins", async () => {
    const id = await myOrder();
    const r = await Promise.all([errCode(move(id, "NEW", "CONFIRMED")), errCode(move(id, "NEW", "CANCELLED", "parallel"))]);
    expect(r.sort()).toEqual(["ok", "status_conflict"]);
    expect((await getOrder(I(), id))!.history).toHaveLength(1);
  });
});

describe("step 3: status history cannot be forged, changed or deleted", () => {
  it("runtime role cannot write history directly — not even PRINTORA staff", async () => {
    const id = await myOrder();
    const ins = "insert into order_status_events(order_id, org_id, from_status, to_status, changed_by) values ($1,$2,'NEW','DELIVERED',$3)";
    await expectPgError(withContext(I(), (db) => db.query(ins, [id, f.orgA, f.admin])), PG.denied);
    await expectPgError(withContext(A(), (db) => db.query(ins, [id, f.orgA, f.userA])), PG.denied);
  });

  it("history rows cannot be updated or deleted by the runtime role", async () => {
    const id = await myOrder();
    await move(id, "NEW", "CONFIRMED");
    await expectPgError(withContext(I(), (db) => db.query("update order_status_events set to_status = 'DELIVERED' where order_id = $1", [id])), PG.denied);
    await expectPgError(withContext(I(), (db) => db.query("delete from order_status_events where order_id = $1", [id])), PG.denied);
  });

  it("history is written even when the status is changed outside the service", async () => {
    const id = await myOrder();
    await rawStatus(I(), id, "CONFIRMED");
    expect((await getOrder(I(), id))!.history.map((h) => [h.from, h.to, h.by])).toEqual([["NEW", "CONFIRMED", "Admin"]]);
  });

  it("a history row must belong to the same organisation as its order", async () => {
    const id = await myOrder();
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    try {
      await expectPgError(
        c.query("insert into order_status_events(order_id, org_id, from_status, to_status) values ($1,$2,'NEW','CONFIRMED')", [id, f.orgB]),
        PG.foreignKey("order_status_events_order_org_fk"),
      );
    } finally { await c.end(); }
  });
});

describe("step 3: tenant isolation of history", () => {
  it("another customer sees neither the order nor its history", async () => {
    const id = await myOrder();
    await move(id, "NEW", "CONFIRMED");
    expect(await getOrder(B(), id)).toBeNull();
    const r = await withContext(B(), (db) => db.query("select count(*)::int n from order_status_events where order_id = $1", [id]));
    expect(r.rows[0].n).toBe(0);
    const own = await withContext(A(), (db) => db.query("select count(*)::int n from order_status_events where order_id = $1", [id]));
    expect(own.rows[0].n).toBe(1);
  });
});

describe("step 3: PRINTORA order list filter", () => {
  it("filters by status", async () => {
    const a = await myOrder();
    await myOrder();
    await move(a, "NEW", "CONFIRMED");
    expect((await listOrders(I(), { status: "CONFIRMED" })).map((o) => o.id)).toEqual([a]);
    expect((await listOrders(I(), { status: "NEW" })).length).toBe(2); // the other new order + fixture order of org B
    expect(await listOrders(I(), { status: "DELIVERED" })).toEqual([]);
  });
});
