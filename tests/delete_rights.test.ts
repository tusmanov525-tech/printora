/**
 * 036_delete_rights (PO 27.11.2026): «faqat ko'rish, tahrirlash, o'chira olish huquqlari bo'lishi kerak» — cancelling and
 * voiding are their own right («O‘chirish»). Positions that could do it keep it; without it the server refuses.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { NextRequest } from "next/server";
import { closePool } from "@/lib/db";
import { createSession } from "@/lib/auth/session";
import { orderInput, placeOrder } from "@/lib/services/orders";
import { applyPayrollAction, payrollAction, PayrollError } from "@/lib/services/payroll";
import { POST as statusRoute } from "@/app/api/v1/internal/orders/[id]/status/route";
import { POST as financeRoute } from "@/app/api/v1/internal/finance/route";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let clerk: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  // a position that may enter and edit orders and money, but not cancel or void anything
  const pos = (await c.query(`insert into staff_positions(name, permissions) values ('Kiritish ' || floor(random()*1e9)::text,
     array['orders.view','orders.manage','finance.view','finance.manage']) returning id`)).rows[0].id;
  clerk = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000055','Kiritgan',true) returning id")).rows[0].id;
  await c.query("insert into internal_roles(user_id, role, position_id) values ($1,'STAFF',$2)", [clerk, pos]);
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const post = (url: string, token: string, body: unknown) => new NextRequest(url, {
  method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", host: "localhost:3000", cookie: `printora_session=${token}` }, body: JSON.stringify(body) });

describe("«O‘chirish» rights", () => {
  it("the built-in positions that could cancel keep it (nobody loses anything)", async () => {
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    const rahbar = (await m.query("select permissions from staff_positions where code = 'MANAGER'")).rows[0].permissions as string[];
    await m.end();
    for (const [manage, del] of [["orders.manage", "orders.delete"], ["payments.manage", "payments.delete"], ["production.assign", "production.unassign"]]) {
      if (rahbar.includes(manage)) expect(rahbar).toContain(del);
    }
  });

  it("edit without «O‘chirish»: an order can be moved but not cancelled; a «Moliya» entry is written but not voided", async () => {
    const token = (await createSession(clerk)).token;
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    const st = (body: unknown) => statusRoute(post(`http://localhost:3000/api/v1/internal/orders/${id}/status`, token, body), { params: Promise.resolve({ id }) });
    expect((await st({ from: "NEW", to: "CANCELLED", note: "mijoz voz kechdi" })).status).toBe(403);
    expect((await st({ from: "NEW", to: "CONFIRMED" })).status).toBe(200);
    const fin = (body: unknown) => financeRoute(post("http://localhost:3000/api/v1/internal/finance", token, body));
    expect((await fin({ action: "transfer", account: "CASH", toAccount: "BANK", amount: "1000", date: new Date().toISOString().slice(0, 10) })).status).toBe(200);
    expect((await fin({ action: "void", id: "1", reason: "xato yozildi" })).status).toBe(403);
  });

  it("payroll: giving work without the undo right cannot take it back; paying without it cannot void", async () => {
    const can = { production: true, payroll: true, finance: true, unassign: false, payrollDelete: false };
    const err = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof PayrollError ? e.code : (e as Error).message; } };
    const I = { zone: "internal" as const, userId: f.admin };
    expect(await err(applyPayrollAction(I, payrollAction.parse({ action: "cancelTask", taskId: "1" }), can))).toBe("forbidden");
    expect(await err(applyPayrollAction(I, payrollAction.parse({ action: "unmarkStage", workId: "1", reason: "xato" }), can))).toBe("forbidden");
    expect(await err(applyPayrollAction(I, payrollAction.parse({ action: "voidPayment", id: "1", reason: "xato" }), can))).toBe("forbidden");
    expect(await err(applyPayrollAction(I, payrollAction.parse({ action: "voidAccrual", id: "m1", reason: "xato" }), can))).toBe("forbidden");
  });
});
