/**
 * 031_production_tasks (PO 25.11.2026): «Yangi buyurtma kelganda rahbar ishlarni xodimlarga bo'lib bera olish kerak va
 * ularning profilida faqat o'zining ishlari ko'rinishi kerak..... Rahbarda esa ularni tahrirlay olish imkoni bo'lishi
 * kerak...» + «Rahbar tasdiqlasin»: the head gives a stage to a worker → the worker says «Bajardim» → the head approves
 * → the pay is written (030).
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { applyPayrollAction, getLineWork, getMyPay, getMyTasks, getReadyUnassigned, getTaskBoard, payrollAction, PayrollError } from "@/lib/services/payroll";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";
import { permissionsOf } from "@/lib/auth/permissions";

let f: Awaited<ReturnType<typeof fixtures>>;
let ali: string, vali: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  ali = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000071','Ali',true) returning id")).rows[0].id;
  vali = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000072','Vali',true) returning id")).rows[0].id;
  await c.query("insert into internal_roles(user_id, role) values ($1,'PRINTORA_ADMIN'), ($2,'PRINTORA_ADMIN')", [ali, vali]);
  await c.query(`insert into pay_rates(stage, format_code, rate_tiyin) select s, fm, 0 from unnest(array['PRINT','COVER','BIND','CUT','HEAD','TYPO']) s, unnest(array['A4','A5']) fm on conflict do nothing`);
  await c.query("update pay_rates set rate_tiyin = 15000 where stage = 'COVER' and format_code = 'A4'"); // 150 so‘m a copy
  await c.query("update books set pages = 156 where id = $1", [f.book1]);
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const W = (id: string) => ({ zone: "internal" as const, userId: id });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const HEAD = { production: true, payroll: false, finance: false };
const OWNER = { production: true, payroll: true, finance: true };
const NONE = { production: false, payroll: false, finance: false };
const act = (ctx: ReturnType<typeof I>, a: Record<string, unknown>, can = HEAD) => applyPayrollAction(ctx, payrollAction.parse(a), can);
const err = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof PayrollError ? e.code : (e as Error).message; } };
const today = todayYmd();
const month = { from: today.slice(0, 8) + "01", to: today };
async function newOrder(qty: number) {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  return { id, item: (await getLineWork(I(), [id])).lines[0].orderItemId };
}
const toPrinting = async (id: string) => {
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "CONFIRMED", to: "PRINTING" }));
};

describe("the head hands out the work", () => {
  it("give on a new order → only that worker sees it; change worker; «Bajardim» only by the worker; approve writes the pay", async () => {
    const o = await newOrder(4);
    expect(await err(act(W(ali), { action: "assignTask", orderItemId: o.item, stage: "COVER", workerId: vali }, NONE))).toBe("forbidden"); // no right to give
    await act(I(), { action: "assignTask", orderItemId: o.item, stage: "COVER", workerId: ali });
    expect((await getMyTasks(W(ali))).open).toMatchObject([{ stage: "COVER", status: "ASSIGNED", copies: 4, assignedBy: "Admin" }]);
    expect((await getMyTasks(W(vali))).open).toHaveLength(0);
    expect((await getLineWork(I(), [o.id])).lines[0].tasks.COVER).toMatchObject({ worker: "Ali", status: "ASSIGNED" });
    // the head changes his mind: Vali does it — Ali no longer sees it
    expect(await err(act(I(), { action: "assignTask", orderItemId: o.item, stage: "COVER", workerId: ali }))).toBe("exists");
    await act(I(), { action: "assignTask", orderItemId: o.item, stage: "COVER", workerId: vali });
    expect((await getMyTasks(W(ali))).open).toHaveLength(0);
    const task = (await getMyTasks(W(vali))).open[0];
    // Ali cannot say «Bajardim» for Vali; Vali can, and can take it back
    expect(await err(act(W(ali), { action: "taskDone", taskId: task.id }, NONE))).toBe("forbidden");
    await act(W(vali), { action: "taskDone", taskId: task.id }, NONE);
    expect((await getLineWork(I(), [o.id])).lines[0].tasks.COVER?.status).toBe("DONE");
    await act(W(vali), { action: "taskUndo", taskId: task.id }, NONE);
    await act(W(vali), { action: "taskDone", taskId: task.id }, NONE);
    // approving needs printing to have started (the pay rule of 030)
    expect(await err(act(I(), { action: "approveTask", taskId: task.id }))).toBe("invalid");
    await toPrinting(o.id);
    // a worker with the production right cannot approve their own work
    expect(await err(act(W(vali), { action: "approveTask", taskId: task.id }))).toBe("forbidden");
    await act(I(), { action: "approveTask", taskId: task.id });
    const l = (await getLineWork(I(), [o.id])).lines[0];
    expect(l.done.COVER).toMatchObject({ worker: "Vali", amountTiyin: 60_000 });   // 150 so‘m × 4
    expect(l.tasks.COVER).toBeUndefined();
    const mine = await getMyTasks(W(vali));
    expect(mine.open).toHaveLength(0);
    expect(mine.approved).toMatchObject([{ stage: "COVER", status: "APPROVED", amountTiyin: 60_000 }]);
    expect((await getMyPay(W(vali), month)).owedTiyin).toBe(60_000);
    // closed: no more changes
    expect(await err(act(I(), { action: "cancelTask", taskId: task.id }))).toBe("invalid");
    expect(await err(act(I(), { action: "assignTask", orderItemId: o.item, stage: "COVER", workerId: ali }))).toBe("exists");
  });

  it("send back, take back; marking a stage directly closes its task; undoing the stage reopens it; customers see nothing", async () => {
    const o = await newOrder(2);
    await toPrinting(o.id);
    await act(I(), { action: "assignTask", orderItemId: o.item, stage: "CUT", workerId: ali });
    const t1 = (await getMyTasks(W(ali))).open[0];
    expect(await err(act(I(), { action: "returnTask", taskId: t1.id }))).toBe("invalid"); // not «Bajardim» yet
    await act(W(ali), { action: "taskDone", taskId: t1.id }, NONE);
    await act(I(), { action: "returnTask", taskId: t1.id });
    expect((await getMyTasks(W(ali))).open[0].status).toBe("ASSIGNED");
    await act(I(), { action: "cancelTask", taskId: t1.id });
    expect((await getMyTasks(W(ali))).open).toHaveLength(0);
    // given to Ali, but the head marks it done right away by Vali (who really did it)
    await act(I(), { action: "assignTask", orderItemId: o.item, stage: "CUT", workerId: ali });
    await act(I(), { action: "markStage", orderItemId: o.item, stage: "CUT", workerId: vali });
    expect((await getMyTasks(W(ali))).open).toHaveLength(0);
    expect((await getMyTasks(W(vali))).approved).toHaveLength(1);
    // the stage is undone → the task goes back to work
    const workId = (await getLineWork(I(), [o.id])).lines[0].done.CUT!.id;
    await act(I(), { action: "unmarkStage", workId, reason: "xato belgilandi" });
    expect((await getMyTasks(W(vali))).open).toMatchObject([{ stage: "CUT", status: "ASSIGNED" }]);
    // customers have no way in
    expect(await err(getMyTasks(A()))).toBe("forbidden");
  });

  it("032: «Ish taqsimlash» — Rahbar and the production head (and the Owner) give and approve work; the worker keeps «Bosmaga berish / Tayyor»", async () => {
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    const rows = (await m.query("select name, permissions from staff_positions where not is_owner")).rows as { name: string; permissions: string[] }[];
    await m.end();
    const of = (n: string) => rows.find((r) => r.name === n)!.permissions;
    expect([...of("Ishchi xodim")].sort()).toEqual(["production.manage", "production.view"]);
    expect(of("Ishlab chiqarish bo‘limi boshlig‘i")).toContain("production.assign");
    expect(of("Rahbar")).toContain("production.assign"); // PO corrected: «Rahbar boshqalarga ish bo'lib beradigan bo'lsin»
    expect(permissionsOf({ isOwner: true, permissions: [] })).toContain("production.assign");
  });

  it("«Ish taqsimoti» board: open work by worker, waiting for approval, late after 2 days, approved today", async () => {
    const o = await newOrder(3);
    await toPrinting(o.id);
    await act(I(), { action: "assignTask", orderItemId: o.item, stage: "COVER", workerId: vali });
    await act(I(), { action: "assignTask", orderItemId: o.item, stage: "BIND", workerId: vali });
    // a task given 3 days ago and still not done
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    await m.query(`insert into production_tasks(order_item_id, order_id, stage, worker_id, assigned_by, assigned_at, is_test)
                   values ($1, $2, 'CUT', $3, $4, now() - interval '3 days', true)`, [o.item, o.id, ali, f.admin]);
    await m.end();
    const cover = (await getMyTasks(W(vali))).open.find((x) => x.stage === "COVER")!;
    await act(W(vali), { action: "taskDone", taskId: cover.id }, NONE);
    let b = await getTaskBoard(I());
    expect(b.tasks.map((x) => [x.stage, x.status, x.late])).toEqual([["COVER", "DONE", false], ["CUT", "ASSIGNED", true], ["BIND", "ASSIGNED", false]]);
    expect(b.people).toEqual([
      { id: ali, name: "Ali", open: 1, waiting: 0, late: 1 },
      { id: vali, name: "Vali", open: 1, waiting: 1, late: 0 },
    ]);
    expect(b.approvedToday).toBe(0);
    await act(I(), { action: "approveTask", taskId: cover.id });
    b = await getTaskBoard(I());
    expect(b.tasks).toHaveLength(2);
    expect(b.approvedToday).toBe(1);
    expect(await err(getTaskBoard(A()))).toBe("forbidden");
  });

  it("PO 27.11.2026: an order made «Tayyor» with stages nobody was given stays on the board until each stage has someone", async () => {
    const o = await newOrder(2);
    await toPrinting(o.id);
    await act(I(), { action: "assignTask", orderItemId: o.item, stage: "COVER", workerId: ali });
    expect((await getReadyUnassigned(I())).orders).toHaveLength(0); // still printing — it is in the queue
    await changeOrderStatus(I(), o.id, statusInput.parse({ from: "PRINTING", to: "READY" }));
    let r = await getReadyUnassigned(I());
    expect(r.orders.map((x) => x.id)).toEqual([o.id]);
    expect(r.lines[0].tasks.COVER?.worker).toBe("Ali");
    // the head marks who did printing and binding, gives cutting after the order was delivered
    await act(I(), { action: "markStage", orderItemId: o.item, stage: "PRINT", workerId: vali }, OWNER);
    await act(I(), { action: "markStage", orderItemId: o.item, stage: "BIND", workerId: vali }, OWNER);
    await changeOrderStatus(I(), o.id, statusInput.parse({ from: "READY", to: "DELIVERED", note: "mijoz oldi" }));
    expect((await getReadyUnassigned(I())).orders).toHaveLength(1);
    await act(I(), { action: "assignTask", orderItemId: o.item, stage: "CUT", workerId: ali });
    r = await getReadyUnassigned(I());
    expect(r.orders).toHaveLength(0);
    expect((await getMyTasks(W(ali))).open.map((x) => x.stage).sort()).toEqual(["COVER", "CUT"]);
  });

  it("the Owner may approve their own work; a cancelled order takes no new work", async () => {
    const o = await newOrder(1);
    await toPrinting(o.id);
    await act(I(), { action: "assignTask", orderItemId: o.item, stage: "COVER", workerId: f.admin });
    const k = (await getMyTasks(I())).open[0];
    await act(I(), { action: "approveTask", taskId: k.id }, OWNER);
    expect((await getMyTasks(I())).approved).toHaveLength(1);
    const o2 = await newOrder(1);
    await changeOrderStatus(I(), o2.id, statusInput.parse({ from: "NEW", to: "CANCELLED", note: "mijoz bekor qildi" }));
    expect(await err(act(I(), { action: "assignTask", orderItemId: o2.item, stage: "PRINT", workerId: ali }))).toBe("invalid");
  });
});
