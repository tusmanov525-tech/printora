/**
 * 018_staff_positions (PO 14.11.2026): staff members with positions; the Owner sets what each position may see and
 * do, adds, moves and removes staff. Only an Owner can — the database checks it itself.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { NextRequest } from "next/server";
import { closePool, withContext } from "@/lib/db";
import { createSession, homeFor, loadSession } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { applyStaffAction, getStaffAdmin, staffAction, StaffError } from "@/lib/services/staff";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { POST as statusRoute } from "@/app/api/v1/internal/orders/[id]/status/route";
import { POST as staffRoute } from "@/app/api/v1/internal/staff/route";
import { GET as exportRoute } from "@/app/api/v1/internal/export/[kind]/route";
import { expectPgError, fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let ownerId: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  // an Owner (the fixture "Admin" is a Rahbar: role PRINTORA_ADMIN)
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  ownerId = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000090','Egasi',true) returning id")).rows[0].id;
  await c.query("insert into internal_roles(user_id, role) values ($1,'PLATFORM_OWNER')", [ownerId]);
  // custom positions of earlier tests are removed; the four built-in / default ones stay
  await c.query("delete from staff_positions where code is null and name not in ('Ishlab chiqarish bo‘limi boshlig‘i', 'Ishchi xodim')");
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });
const O = () => ({ zone: "internal" as const, userId: ownerId });
const M = () => ({ zone: "internal" as const, userId: f.admin }); // Rahbar
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const act = (ctx: ReturnType<typeof O>, a: Record<string, unknown>) => applyStaffAction(ctx, staffAction.parse(a));
const err = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof StaffError ? e.code : String(e)));
const pos = async (name: string) => (await getStaffAdmin(O())).positions.find((p) => p.name === name)!;
const sessionOf = async (userId: string) => (await loadSession((await createSession(userId)).token))!;
const userByPhone = async (phone: string) => (await getStaffAdmin(O())).staff.find((s) => s.phone === phone)!.userId;

describe("positions and their rights", () => {
  it("existing staff keep working: PLATFORM_OWNER is an Owner (everything), PRINTORA_ADMIN a Rahbar (all but staff)", async () => {
    const o = await sessionOf(ownerId); const m = await sessionOf(f.admin);
    expect([o.positionName, o.isOwner, hasPermission(o, "staff.manage"), hasPermission(o, "payments.manage")]).toEqual(["Owner", true, true, true]);
    expect([m.positionName, m.isOwner, hasPermission(m, "staff.manage"), hasPermission(m, "payments.manage"), hasPermission(m, "orders.manage")]).toEqual(["Rahbar", false, false, true, true]);
    expect((await sessionOf(f.userA)).permissions).toEqual([]); // a customer has no staff rights
    expect((await getStaffAdmin(O())).positions.map((p) => p.name).sort()).toEqual(["Ishchi xodim", "Ishlab chiqarish bo‘limi boshlig‘i", "Owner", "Rahbar"]);
  });

  it("the Owner adds a position, sets its rights, and they apply to its staff", async () => {
    await act(O(), { action: "savePosition", name: "Hisobchi", permissions: ["debts.view", "reports.view", "payments.manage"] });
    const p = await pos("Hisobchi");
    await act(O(), { action: "addStaff", name: "Hisobchi Xodim", phone: "90 000 00 91", positionId: p.id });
    const uid = await userByPhone("+998900000091");
    let s = await sessionOf(uid);
    expect([s.positionName, s.internalRole, s.permissions]).toEqual(["Hisobchi", "STAFF", ["payments.manage", "debts.view", "reports.view"]]);
    expect(homeFor(s)).toBe("/internal/debts"); // lands on the first page the position may open
    await act(O(), { action: "savePosition", id: p.id, name: "Hisobchi", permissions: ["reports.view"] });
    s = await sessionOf(uid);
    expect(s.permissions).toEqual(["reports.view"]);
    expect(staffAction.safeParse({ action: "savePosition", name: "X1", permissions: ["staff.manage"] }).success).toBe(false); // not grantable
  });

  it("a position with no rights lands on the explanation page", async () => {
    await act(O(), { action: "savePosition", name: "Yangi", permissions: [] });
    await act(O(), { action: "addStaff", name: "Yangi Xodim", phone: "900000092", positionId: (await pos("Yangi")).id });
    expect(homeFor(await sessionOf(await userByPhone("+998900000092")))).toBe("/internal/noaccess");
  });

  it("the Owner position cannot be changed; a position in use or built-in cannot be deleted; names are unique", async () => {
    const owner = await pos("Owner"); const worker = await pos("Ishchi xodim"); const rahbar = await pos("Rahbar");
    expect(await err(act(O(), { action: "savePosition", id: owner.id, name: "Boshqa", permissions: [] }))).toBe("not_found");
    await act(O(), { action: "addStaff", name: "Ishchi Bir", phone: "900000093", positionId: worker.id });
    expect(await err(act(O(), { action: "deletePosition", id: worker.id }))).toBe("in_use");
    expect(await err(act(O(), { action: "deletePosition", id: rahbar.id }))).toBe("in_use"); // the fixture Admin holds it
    expect(await err(act(O(), { action: "savePosition", name: "ishchi XODIM", permissions: [] }))).toBe("name_taken");
    await act(O(), { action: "savePosition", name: "Vaqtinchalik", permissions: [] });
    await act(O(), { action: "deletePosition", id: (await pos("Vaqtinchalik")).id });
    expect(await pos("Vaqtinchalik")).toBeUndefined();
  });
});

describe("only the Owner manages staff", () => {
  it("a Rahbar, a customer, and direct SQL are refused", async () => {
    const worker = await pos("Ishchi xodim");
    expect(await err(act(M(), { action: "addStaff", name: "Kimdir", phone: "900000094", positionId: worker.id }))).toBe("forbidden");
    expect(await err(act(M(), { action: "savePosition", name: "Soxta", permissions: ["orders.manage"] }))).toBe("forbidden");
    expect(await err(act(M(), { action: "removeStaff", userId: ownerId }))).toBe("forbidden");
    await expect(getStaffAdmin(M())).rejects.toBeInstanceOf(StaffError);
    await expect(applyStaffAction(A() as never, staffAction.parse({ action: "removeStaff", userId: ownerId }))).rejects.toBeInstanceOf(StaffError);
    // the runtime role still cannot write staff tables directly (002), whoever asks
    await expectPgError(withContext(M(), (db) => db.query("insert into internal_roles(user_id, role) values ($1,'PLATFORM_OWNER')", [f.userA])), { code: "42501" });
    await expectPgError(withContext(O(), (db) => db.query("update staff_positions set permissions = '{}'")), { code: "42501" });
    // the API route too
    const call = async (userId: string) => staffRoute(new NextRequest("http://localhost:3000/api/v1/internal/staff", {
      method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", host: "localhost:3000", cookie: `printora_session=${(await createSession(userId)).token}` },
      body: JSON.stringify({ action: "savePosition", name: "API lavozim", permissions: [] }) }));
    expect((await call(f.admin)).status).toBe(403);
    expect((await call(ownerId)).status).toBe(200);
  });

  it("moving and removing: sessions end at once; the last Owner stays; a customer's phone is refused", async () => {
    const worker = await pos("Ishchi xodim"); const rahbar = await pos("Rahbar"); const owner = await pos("Owner");
    await act(O(), { action: "addStaff", name: "Ishchi Bir", phone: "900000095", positionId: worker.id });
    const uid = await userByPhone("+998900000095");
    const token = (await createSession(uid)).token;
    expect((await loadSession(token))!.positionName).toBe("Ishchi xodim");
    await act(O(), { action: "moveStaff", userId: uid, positionId: rahbar.id });
    expect(await loadSession(token)).toBeNull(); // signed out — signs in again with the new rights
    expect((await sessionOf(uid)).positionName).toBe("Rahbar");
    await act(O(), { action: "removeStaff", userId: uid });
    const after = await sessionOf(uid);
    expect([after.internalRole, after.permissions]).toEqual([null, []]);
    // the last Owner cannot be removed or demoted; with a second Owner it works
    expect(await err(act(O(), { action: "removeStaff", userId: ownerId }))).toBe("last_owner");
    expect(await err(act(O(), { action: "moveStaff", userId: ownerId, positionId: rahbar.id }))).toBe("last_owner");
    await act(O(), { action: "moveStaff", userId: f.admin, positionId: owner.id }); // "Owner replaces the Rahbar": promote / move people
    await act(O(), { action: "moveStaff", userId: ownerId, positionId: rahbar.id });
    expect((await sessionOf(f.admin)).isOwner).toBe(true);
    // a customer's phone cannot become staff
    expect(await err(act({ zone: "internal", userId: f.admin }, { action: "addStaff", name: "Mijoz", phone: "+998900000011", positionId: worker.id }))).toBe("customer");
  });
});

describe("rights are enforced on the routes", () => {
  it("a production-only worker moves orders through printing only, and cannot export or change other statuses", async () => {
    await act(O(), { action: "addStaff", name: "Ishchi Bir", phone: "900000096", positionId: (await pos("Ishchi xodim")).id });
    const uid = await userByPhone("+998900000096");
    const token = (await createSession(uid)).token;
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    const status = (body: unknown) => statusRoute(new NextRequest(`http://localhost:3000/api/v1/internal/orders/${id}/status`, {
      method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", host: "localhost:3000", cookie: `printora_session=${token}` }, body: JSON.stringify(body) }),
      { params: Promise.resolve({ id }) });
    expect((await status({ from: "NEW", to: "CONFIRMED" })).status).toBe(403);            // confirming is not production work
    await changeOrderStatus(M(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    expect((await status({ from: "CONFIRMED", to: "CANCELLED", note: "x" })).status).toBe(403);
    expect((await status({ from: "CONFIRMED", to: "PRINTING" })).status).toBe(200);
    expect((await status({ from: "PRINTING", to: "READY" })).status).toBe(200);
    expect((await status({ from: "READY", to: "DELIVERED", note: "mijoz oldi" })).status).toBe(403);
    const exp = await exportRoute(new NextRequest("http://localhost:3000/api/v1/internal/export/orders", { headers: { cookie: `printora_session=${token}` } }), { params: Promise.resolve({ kind: "orders" }) });
    expect(exp.status).toBe(403);
  });
});

describe("019: archive of staff who left", () => {
  it("removing a staff member keeps a record: who, position, period, removed by; the Owner can take them back", async () => {
    const worker = await pos("Ishchi xodim"); const rahbar = await pos("Rahbar");
    await act(O(), { action: "addStaff", name: "Ishchi Bir", phone: "900000097", positionId: worker.id });
    const uid = await userByPhone("+998900000097");
    expect((await getStaffAdmin(O())).archive).toEqual([]);
    await act(O(), { action: "removeStaff", userId: uid });
    let { archive, staff } = await getStaffAdmin(O());
    expect(staff.some((s) => s.userId === uid)).toBe(false);
    expect(archive).toHaveLength(1);
    expect(archive[0]).toMatchObject({ userId: uid, name: "Ishchi Bir", phone: "+998900000097", positionName: "Ishchi xodim", positionId: worker.id, removedBy: "Egasi", activeNow: false });
    expect(archive[0].hiredAt).toBeInstanceOf(Date);
    // back to work, in another position; the old record stays and shows they work again
    await act(O(), { action: "restoreStaff", userId: uid, positionId: rahbar.id });
    ({ archive, staff } = await getStaffAdmin(O()));
    expect(staff.find((s) => s.userId === uid)?.positionName).toBe("Rahbar");
    expect(archive).toMatchObject([{ userId: uid, positionName: "Ishchi xodim", activeNow: true }]);
    expect((await sessionOf(uid)).positionName).toBe("Rahbar");
    // leaving twice gives two records
    await act(O(), { action: "removeStaff", userId: uid });
    expect((await getStaffAdmin(O())).archive.map((a) => a.positionName)).toEqual(["Rahbar", "Ishchi xodim"]);
  });

  it("only the Owner sees or restores; someone who was never staff cannot be 'restored'; records cannot be changed", async () => {
    const worker = await pos("Ishchi xodim");
    await act(O(), { action: "addStaff", name: "Ishchi Ikki", phone: "900000098", positionId: worker.id });
    const uid = await userByPhone("+998900000098");
    await act(O(), { action: "removeStaff", userId: uid });
    expect((await withContext(M(), (db) => db.query("select * from staff_archive"))).rowCount).toBe(0); // a Rahbar sees nothing (RLS)
    expect(await err(act(M(), { action: "restoreStaff", userId: uid, positionId: worker.id }))).toBe("not_found");
    expect(await err(act(O(), { action: "restoreStaff", userId: f.userA, positionId: worker.id }))).toBe("not_found"); // a customer, never staff
    await expectPgError(withContext(O(), (db) => db.query("delete from staff_archive")), { code: "42501" });
    await expectPgError(withContext(O(), (db) => db.query("update staff_archive set position_name = 'x'")), { code: "42501" });
  });
});
