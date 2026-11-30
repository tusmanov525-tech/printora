/** 056_complaints (PO 30.11.2026): a customer reports a problem; PRINTORA reprints, pays back into the advance, or refuses. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { complaintInput, ComplaintError, createComplaint, decideComplaint, decisionInput, listComplaints } from "@/lib/services/complaints";
import { advanceLeft } from "@/lib/services/advances";
import { orderDefects } from "@/lib/services/defects";
import { getFinance, todayYmd } from "@/lib/services/finance";
import { customerStatement } from "@/lib/services/statement";
import { todayActions } from "@/lib/services/todayActions";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: string | number; text: string }[];
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  await c.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, null, 900), ($2, $3, 501)", [f.admin, f.userA, f.orgA]);
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
async function delivered(qty = 5) {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]]) await changeOrderStatus(I(), id, statusInput.parse({ from, to }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "READY", to: "DELIVERED", note: "mijozga topshirildi" }));
  return id;
}
const complain = (orderId: string, qty = 2, ctx = A()) => createComplaint(ctx, complaintInput.parse({ orderId, bookId: f.book1, qty: String(qty), body: "45–60 betlar xira" }));

describe("complaints", () => {
  it("the customer writes it on a delivered order; staff get a Telegram; it is in «Bugungi ishlar»", async () => {
    const id = await delivered();
    const { id: cid } = await complain(id);
    expect(sent.find((m) => String(m.chat_id) === "900")?.text).toContain("Shikoyat");
    const [c] = await listComplaints(A(), { orderId: id });
    expect(c).toMatchObject({ id: cid, status: "OPEN", qty: 2, via: "SITE" });
    expect((await todayActions(I(), todayYmd())).some((a) => a.key === "complaint")).toBe(true);
    // not on an undelivered order, not more copies than ordered, not another customer's order
    const { id: fresh } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    await expect(complain(fresh)).rejects.toBeInstanceOf(ComplaintError);
    await expect(complain(id, 9)).rejects.toThrow("ko‘p dona");
    await expect(complain(id, 1, B())).rejects.toBeInstanceOf(ComplaintError);
    expect(await listComplaints(B(), { orderId: id })).toEqual([]);
  });

  it("reprint: written as brak of the order, waits in the queue until marked done; the customer is told", async () => {
    const id = await delivered();
    const { id: cid } = await complain(id, 3);
    await decideComplaint(I(), decisionInput.parse({ action: "reprint", id: cid }));
    expect((await orderDefects(I(), id))[0]).toMatchObject({ qty: 3, stage: "PRINT" });
    expect(sent.find((m) => String(m.chat_id) === "501")?.text).toContain("qayta chop etiladi");
    expect((await listComplaints(I(), { openOnly: true })).find((c) => c.id === cid)).toMatchObject({ status: "REPRINT", reprintDone: false });
    await decideComplaint(I(), decisionInput.parse({ action: "reprinted", id: cid }));
    expect((await listComplaints(I(), { openOnly: true })).some((c) => c.id === cid)).toBe(false);
    await expect(decideComplaint(I(), decisionInput.parse({ action: "reject", id: cid, note: "kech" }))).rejects.toThrow("qaror");
  });

  it("pay back: the amount goes into the advance (no cash), pays the next order; refuse needs a reason", async () => {
    const id = await delivered();
    const cash = async () => (await getFinance(I(), { from: todayYmd(), to: todayYmd() }, 1)).accounts.reduce((s, a) => s + a.balanceTiyin, 0);
    const before = await cash();
    const { id: c1 } = await complain(id);
    await decideComplaint(I(), decisionInput.parse({ action: "compensate", id: c1, amount: "20000" }));
    expect(await advanceLeft(A(), f.orgA)).toBe(2_000_000);
    expect(await cash()).toBe(before); // a compensation is no money in the boxes
    expect(sent.find((m) => String(m.chat_id) === "501")?.text).toContain("avansingizga qo‘shildi");
    const st = (await customerStatement(I(), f.orgA, { from: todayYmd(), to: todayYmd() }))!;
    expect(st.lines.some((l) => l.kind === "CREDIT" && l.creditTiyin === 2_000_000)).toBe(true);
    const { id: c2 } = await complain(id, 1);
    expect(decisionInput.safeParse({ action: "reject", id: c2, note: "" }).success).toBe(false);
    await decideComplaint(I(), decisionInput.parse({ action: "reject", id: c2, note: "rasmda muammo ko‘rinmadi" }));
    expect((await listComplaints(A(), { orderId: id })).find((c) => c.id === c2)).toMatchObject({ status: "REJECTED", decisionNote: "rasmda muammo ko‘rinmadi" });
    await expect(decideComplaint(A() as never, decisionInput.parse({ action: "reject", id: c2, note: "abc" }))).rejects.toBeInstanceOf(ComplaintError);
    const r = await withContext(A(), (db) => db.query("update complaints set status = 'REJECTED'").catch(() => ({ rowCount: 0 })));
    expect(r.rowCount).toBe(0);
  });
});

describe("review 30.11.2026", () => {
  it("a compensation of a complaint cannot be voided through the advance", async () => {
    const { advanceAction, applyAdvanceAction, listAdvances } = await import("@/lib/services/advances");
    const id = await delivered();
    const { id: c } = await complain(id);
    await decideComplaint(I(), decisionInput.parse({ action: "compensate", id: c, amount: "10000" }));
    const credit = (await listAdvances(I(), f.orgA)).find((r) => r.kind === "CREDIT")!;
    await expect(applyAdvanceAction(I(), f.orgA, advanceAction.parse({ action: "void", id: credit.id, reason: "xato" }))).rejects.toThrow("shikoyat");
    await expect(withContext(I(), (db) => db.query("update customer_advances set voided_at = now(), voided_by = $2, void_reason = 'xato' where id = $1", [credit.id, f.admin]))).rejects.toThrow(/compensation/);
  });
});
