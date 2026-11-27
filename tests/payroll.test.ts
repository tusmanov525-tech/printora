/**
 * 030_production_pay (PO 25.11.2026): pay per production stage, each stage may be a different worker; the owner sets the
 * rates for A4 and A5; the production head and typography head earn a per-page share with printing.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { applyPayrollAction, getLineWork, getMyPay, getPayroll, getPayrollSheet, payrollAction, PayrollError } from "@/lib/services/payroll";
import { payrollSheets } from "@/lib/services/exports";
import { getFinance, todayYmd } from "@/lib/services/finance";
import { expectPgError, fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let worker: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  worker = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000077','Ravshanboy',true) returning id")).rows[0].id;
  await c.query("insert into internal_roles(user_id, role) values ($1,'PRINTORA_ADMIN')", [worker]);
  // resetDb's cascade empties the rates in the test database — put them back as the migration creates them
  await c.query(`insert into pay_rates(stage, format_code, rate_tiyin) select s, fm, 0 from unnest(array['PRINT','COVER','BIND','CUT','HEAD','TYPO']) s, unnest(array['A4','A5']) fm on conflict do nothing`);
  await c.query("update books set pages = 156 where id = $1", [f.book1]);
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const ALL = { production: true, payroll: true, finance: true };
const act = (a: Record<string, unknown>, can = ALL) => applyPayrollAction(I(), payrollAction.parse(a), can);
const err = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof PayrollError ? e.code : (e as Error).message; } };
const today = todayYmd();
const month = { from: today.slice(0, 8) + "01", to: today };
async function printingOrder(qty: number) {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: qty }] }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  await changeOrderStatus(I(), id, statusInput.parse({ from: "CONFIRMED", to: "PRINTING" }));
  return { id, item: (await getLineWork(I(), [id])).lines[0].orderItemId };
}
// the rates of the PO's sheet: printing 13 so‘m a page; head 2 and typography 5 so‘m a page; per-copy stages
const setRates = () => act({ action: "setRates", rates: [
  { stage: "PRINT", format: "A4", rate: "13" }, { stage: "COVER", format: "A4", rate: "150" }, { stage: "BIND", format: "A4", rate: "150" }, { stage: "CUT", format: "A4", rate: "100" },
  { stage: "HEAD", format: "A4", rate: "2", recipientId: f.admin }, { stage: "TYPO", format: "A4", rate: "5", recipientId: worker },
  { stage: "PRINT", format: "A5", rate: "10" },
] });

describe("stages and pay", () => {
  it("each stage by its own worker; printing also writes the head and typography shares (the PO's numbers)", async () => {
    await setRates();
    const { id, item } = await printingOrder(4);
    await act({ action: "markStage", orderItemId: item, stage: "PRINT", workerId: worker });
    await act({ action: "markStage", orderItemId: item, stage: "COVER", workerId: f.admin }); // another worker
    expect(await err(act({ action: "markStage", orderItemId: item, stage: "COVER", workerId: worker }))).toBe("exists");
    const l = (await getLineWork(I(), [id])).lines[0];
    expect(l.done.PRINT).toMatchObject({ worker: "Ravshanboy", amountTiyin: 13 * 156 * 4 * 100 });   // 8 112 so‘m
    expect(l.done.COVER).toMatchObject({ worker: "Admin", amountTiyin: 150 * 4 * 100 });           // 600 so‘m
    const p = await getPayroll(I(), month);
    const rav = p.people.find((x) => x.name === "Ravshanboy")!, adm = p.people.find((x) => x.name === "Admin")!;
    expect(rav.byStage).toEqual({ PRINT: 811_200, TYPO: 312_000 });  // typography 5 × 156 × 4 = 3 120 so‘m (as in the sheet)
    expect(adm.byStage).toEqual({ HEAD: 124_800, COVER: 60_000 });   // head 2 × 156 × 4 = 1 248 so‘m (as in the sheet)
    expect(rav.owedTiyin).toBe(1_123_200);
    // a later rate change does not touch what is written
    await act({ action: "setRates", rates: [{ stage: "PRINT", format: "A4", rate: "20" }] });
    expect((await getLineWork(I(), [id])).lines[0].done.PRINT?.amountTiyin).toBe(811_200);
  });

  it("A5 has its own rate; stages only after printing started; no page count — no printing pay; workers are staff", async () => {
    await setRates();
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }));
    const item = (await getLineWork(I(), [id])).lines[0].orderItemId;
    expect(await err(act({ action: "markStage", orderItemId: item, stage: "PRINT", workerId: worker }))).toBe("invalid"); // still NEW
    const o = await printingOrder(2);
    expect(await err(act({ action: "markStage", orderItemId: o.item, stage: "CUT", workerId: f.userA }))).toBe("invalid"); // a customer
    // a real A5 order: A5 switched on, with its own paper type
    const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
    await m.query("insert into book_formats(code, price_pct, sheet_share, is_default, is_active, sort) values ('A4', 100, 1, true, true, 1), ('A5', 70, 0.5, false, true, 2) on conflict (code) do update set is_active = true, price_pct = excluded.price_pct");
    await m.query("delete from paper_types");
    await m.query("insert into paper_types(name, format_id, is_default, is_active) select 'Ofset A5', id, true, true from book_formats where code = 'A5'");
    const a5 = (await m.query("select id from paper_types where name = 'Ofset A5'")).rows[0].id;
    await m.end();
    const { id: a5order } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2, paperTypeId: a5 }] }));
    await changeOrderStatus(I(), a5order, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    await changeOrderStatus(I(), a5order, statusInput.parse({ from: "CONFIRMED", to: "PRINTING" }));
    o.item = (await getLineWork(I(), [a5order])).lines[0].orderItemId; o.id = a5order;
    await act({ action: "markStage", orderItemId: o.item, stage: "PRINT", workerId: worker });
    expect((await getLineWork(I(), [o.id])).lines[0].done.PRINT?.amountTiyin).toBe(10 * 156 * 2 * 100); // A5: 10 so‘m a page
  });
});

describe("my pay (PO 25.11.2026)", () => {
  it("each staff member sees only their own work, payments and what is owed; customers see nothing", async () => {
    await setRates();
    const { item } = await printingOrder(4);
    await act({ action: "markStage", orderItemId: item, stage: "PRINT", workerId: worker }); // worker: print + typography
    await act({ action: "markStage", orderItemId: item, stage: "COVER", workerId: f.admin }); // admin: cover + head share
    await act({ action: "pay", userId: worker, amount: "10000", date: today, account: "CASH", note: "noyabr" });
    const mine = await getMyPay({ zone: "internal", userId: worker }, month);
    expect(mine.work.map((w) => w.stage).sort()).toEqual(["PRINT", "TYPO"]);
    expect(mine.work.every((w) => w.workerId === worker)).toBe(true);
    expect(mine).toMatchObject({ earnedTiyin: 1_123_200, paidTiyin: 1_000_000, owedTiyin: 123_200, byStage: { PRINT: 811_200, TYPO: 312_000 } });
    expect(mine.payments).toHaveLength(1);
    const adm = await getMyPay(I(), month);
    expect(adm.work.map((w) => w.stage).sort()).toEqual(["COVER", "HEAD"]);
    expect(adm.payments).toHaveLength(0);
    expect(await err(getMyPay(A(), month))).toBe("forbidden");
  });
});

describe("Telegram to the worker (PO 25.11.2026)", () => {
  it("work written, payment and undo reach the person's own Telegram with what is owed; nobody else hears", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
    vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
    vi.stubEnv("APP_BASE_URL", "https://demo.example");
    const sp = (x: string) => x.replace(/ /g, " ");
    const sent: { chat_id: string; text: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { sent.push(JSON.parse(init?.body ?? "{}")); return new Response("{}", { status: 200 }); }));
    try {
      const m = new pg.Client({ connectionString: migratorUrl() }); await m.connect();
      await m.query("begin"); await m.query("select set_config('app.zone','internal',true)");
      await m.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, null, 555)", [worker]);
      await m.query("commit"); await m.end();
      await setRates();
      const { item } = await printingOrder(4);
      await act({ action: "markStage", orderItemId: item, stage: "PRINT", workerId: worker }); // print + typography → worker; head → admin (no Telegram)
      expect(sent.map((s) => s.chat_id)).toEqual(["555", "555"]);
      expect(sp(sent[0].text)).toMatch(/Sizga ish haqi yozildi: 8 112 so‘m\nAsosiy betlar — .+\nHozir sizga to‘lanishi kerak: 11 232 so‘m\nhttps:\/\/demo\.example\/internal\/my-pay/);
      expect(sp(sent[1].text)).toMatch(/3 120 so‘m\nTipografiya rahbari/);
      sent.length = 0;
      await act({ action: "pay", userId: worker, amount: "10000", date: today, account: "CASH" });
      expect(sent).toHaveLength(1);
      expect(sp(sent[0].text)).toMatch(/Sizga ish haqi to‘landi: 10 000 so‘m .*\nHozir sizga to‘lanishi kerak: 1 232 so‘m/);
      sent.length = 0;
      const p = await getPayroll(I(), month);
      await act({ action: "voidPayment", id: p.payments[0].id, reason: "xato summa" });
      expect(sp(sent[0].text)).toMatch(/to‘lovi bekor qilindi: 10 000 so‘m\nSabab: xato summa\nHozir sizga to‘lanishi kerak: 11 232 so‘m/);
      // Telegram down: the change is still saved
      vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
      await act({ action: "pay", userId: worker, amount: "1000", date: today, account: "CASH" });
      expect((await getMyPay({ zone: "internal", userId: worker }, month)).paidTiyin).toBe(100_000);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe("salary sheet (PO 27.11.2026)", () => {
  it("one row per person: earned by stage, paid in the period, owed now; totals; the same in Excel", async () => {
    await setRates();
    const { item } = await printingOrder(4);
    await act({ action: "markStage", orderItemId: item, stage: "PRINT", workerId: worker });  // worker 8 112 + 3 120; admin head 1 248
    await act({ action: "markStage", orderItemId: item, stage: "COVER", workerId: f.admin }); // admin 600
    await act({ action: "pay", userId: worker, amount: "10000", date: today, account: "CASH" });
    const d = await getPayrollSheet(I(), month);
    expect(d.rows.map((r) => [r.name, r.earnedTiyin, r.paidTiyin, r.owedTiyin])).toEqual([
      ["Admin", 184_800, 0, 184_800],
      ["Ravshanboy", 1_123_200, 1_000_000, 123_200],
    ]);
    expect(d.totals).toMatchObject({ earnedTiyin: 1_308_000, paidTiyin: 1_000_000, owedTiyin: 308_000, byStage: { PRINT: 811_200, TYPO: 312_000, HEAD: 124_800, COVER: 60_000 } });
    const x = await payrollSheets(I(), month);
    expect(x[0].header.at(-1)).toBe("Imzo");
    expect(x[0].rows.at(-1)!.slice(-4)).toEqual([13_080, 10_000, 3_080, ""]);
    expect(x[1].rows).toHaveLength(4);
    // a period with nothing: no rows
    expect((await getPayrollSheet(I(), { from: "2026-01-01", to: "2026-01-31" })).rows.filter((r) => r.earnedTiyin || r.paidTiyin)).toHaveLength(0);
  });
});

describe("paying", () => {
  it("pay in part or in full → «Moliya» expense «Ish haqi»; never more than owed; work already paid cannot be undone", async () => {
    await setRates();
    const { item } = await printingOrder(4);
    await act({ action: "markStage", orderItemId: item, stage: "PRINT", workerId: worker }); // 8 112 + 3 120 (typography) = 11 232 so‘m
    expect(await err(act({ action: "pay", userId: worker, amount: "20000", date: today, account: "CASH" }))).toBe("too_much");
    await act({ action: "pay", userId: worker, amount: "10000", date: today, account: "CASH", note: "noyabr" });
    const fin = await getFinance(I(), { from: today, to: today });
    expect(fin.totals.expenseTiyin).toBe(1_000_000);
    expect(fin.totals.byCategory).toEqual([{ name: "Ish haqi", tiyin: 1_000_000 }]);
    expect((await getPayroll(I(), month)).people.find((x) => x.name === "Ravshanboy")?.owedTiyin).toBe(123_200);
    // undoing the printing would make paid > earned
    const p = await getPayroll(I(), month);
    const printRow = p.work.find((w) => w.stage === "PRINT")!;
    expect(await err(act({ action: "unmarkStage", workId: printRow.id, reason: "xato" }))).toBe("invalid");
    // void the payment (its «Moliya» expense goes too), then the stage can be undone — with its shares
    await act({ action: "voidPayment", id: p.payments[0].id, reason: "xato summa" });
    expect((await getFinance(I(), { from: today, to: today })).totals.expenseTiyin).toBe(0);
    await act({ action: "unmarkStage", workId: printRow.id, reason: "boshqa ishchi bajargan" });
    const after = await getPayroll(I(), month);
    expect(after.work.filter((w) => !w.voided)).toHaveLength(0);
    expect(after.people.find((x) => x.name === "Ravshanboy")?.owedTiyin).toBe(0);
  });

  it("rights: rates need the payroll right; paying needs payroll and Moliya; records cannot be edited; customers see nothing", async () => {
    expect(await err(act({ action: "setRates", rates: [{ stage: "PRINT", format: "A4", rate: "1" }] }, { production: true, payroll: false, finance: true }))).toBe("forbidden");
    expect(await err(act({ action: "pay", userId: worker, amount: "1", date: today, account: "CASH" }, { production: true, payroll: true, finance: false }))).toBe("forbidden");
    await setRates();
    const { item } = await printingOrder(1);
    await act({ action: "markStage", orderItemId: item, stage: "CUT", workerId: worker }, { production: true, payroll: false, finance: false }); // a production worker may mark
    await expectPgError(withContext(I(), (db) => db.query("update production_work set amount_tiyin = 1")), { code: "42501" });
    for (const tbl of ["production_work", "salary_payments", "pay_rates"]) expect((await withContext(A(), (db) => db.query(`select * from ${tbl}`))).rowCount).toBe(0);
  });
});
