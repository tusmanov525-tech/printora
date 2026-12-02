/** 058_purchase_orders (PO 30.11.2026): order to a supplier from the plan; «Keldi» writes the arrival; partial arrivals wait. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { applyWarehouseAction, getSupplierDebts, getWarehouse, warehouseAction } from "@/lib/services/warehouse";
import { applyPurchaseAction, listPurchaseOrders, purchaseAction, purchaseText } from "@/lib/services/purchaseOrders";
import { purchasePlan } from "@/lib/services/purchasePlan";
import { todayActions } from "@/lib/services/todayActions";
import { getFinance, todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let cat: string;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("update books set paper_type_id = null"); await c.query("delete from paper_types"); await c.query("delete from book_recipe"); await c.query("delete from wh_items");
  await c.query("update wh_suppliers set tg_chat_id = null, tg_link_code = null, tg_linked_at = null"); // suppliers outlive resetDb — no link left from an earlier run
  cat = (await c.query("select id from finance_categories where kind = 'EXPENSE' and is_active limit 1")).rows[0].id;
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const today = todayYmd();
const po = (a: Record<string, unknown>, canFinance = true) => applyPurchaseAction(I(), purchaseAction.parse(a), { canFinance });
async function material() {
  await applyWarehouseAction(I(), warehouseAction.parse({ action: "addMaterial", name: "Ofset qog‘oz", unit: "pachka", minQty: "0" }));
  return (await getWarehouse(I(), "MATERIAL")).items[0].id;
}

describe("purchase orders", () => {
  it("order 18 → the plan counts it; 10 come on credit (stock, supplier debt), 8 still wait; then all came → closed", async () => {
    const item = await material();
    const { id } = await po({ action: "create", newSupplier: "Qog‘oz Savdo", expectedOn: today, lines: [{ itemId: item, qty: "18", price: "45000" }] });
    expect(id).toBeTruthy();
    expect((await purchasePlan(I(), today))[0].ordered).toBe(18);
    const [o] = await listPurchaseOrders(I());
    expect(o).toMatchObject({ supplierName: "Qog‘oz Savdo", status: "OPEN", totalTiyin: 81_000_000 });
    expect(purchaseText(o, "PRINTORA")).toContain("Ofset qog‘oz — 18 pachka");
    await po({ action: "receive", lineId: o.lines[0].id, qty: "10", date: today, pay: { how: "credit" } });
    expect((await getWarehouse(I(), "MATERIAL")).items[0].stock).toBe(10);
    expect((await getSupplierDebts(I())).debtTotalTiyin).toBe(45_000_000);
    const [o2] = await listPurchaseOrders(I());
    expect(o2.lines[0]).toMatchObject({ received: 10 });
    expect((await purchasePlan(I(), today))[0].ordered).toBe(8);
    await po({ action: "receive", lineId: o.lines[0].id, qty: "8", date: today, pay: { how: "paid", account: "CASH", categoryId: cat } });
    expect(await listPurchaseOrders(I())).toEqual([]); // closed
    expect((await listPurchaseOrders(I(), false))[0].status).toBe("CLOSED");
    expect((await getFinance(I(), { from: today, to: today }, 50)).totals.expenseTiyin).toBe(36_000_000); // 8 × 45 000 paid from the box
    await expect(po({ action: "receive", lineId: o.lines[0].id, qty: "1", date: today, pay: { how: "credit" } })).rejects.toThrow("ochiq emas");
    // review 02.12.2026: the 8 written by mistake are voided → the order opens again and 8 wait
    const move = (await withContext(I(), (db) => db.query("select id from wh_moves where po_line_id = $1 and qty = 8", [o.lines[0].id]))).rows[0].id;
    await applyWarehouseAction(I(), warehouseAction.parse({ action: "void", id: String(move), reason: "Xato yozildi" }), { canFinance: true });
    const [o3] = await listPurchaseOrders(I());
    expect(o3).toMatchObject({ status: "OPEN" });
    expect(o3.lines[0]).toMatchObject({ received: 10 });
    expect((await purchasePlan(I(), today))[0].ordered).toBe(8);
  });

  it("a late order shows in «Bugungi ishlar»; cancel needs a reason; paying from a box needs the finance right", async () => {
    const item = await material();
    const y = new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
    await po({ action: "create", newSupplier: "Bo‘yoq Market", expectedOn: y, lines: [{ itemId: item, qty: "2", price: "300000" }] });
    expect((await todayActions(I(), today)).some((a) => a.key === "po")).toBe(true);
    const [o] = await listPurchaseOrders(I());
    await expect(po({ action: "receive", lineId: o.lines[0].id, qty: "1", date: today, pay: { how: "paid", account: "CASH", categoryId: cat } }, false)).rejects.toThrow();
    expect(purchaseAction.safeParse({ action: "cancel", id: o.id, reason: "" }).success).toBe(false);
    await po({ action: "cancel", id: o.id, reason: "boshqa joydan oldik" });
    expect(await listPurchaseOrders(I())).toEqual([]);
    const A = { zone: "workspace" as const, orgId: f.orgA, userId: f.userA };
    expect((await withContext(A, (db) => db.query("select * from purchase_orders"))).rowCount).toBe(0);
  });
});

describe("059: sending the order to the supplier by Telegram", () => {
  it("the supplier opens its one-time link once; then the order goes to it with one button and keeps the time", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
    vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
    const sent: { chat_id: string | number; text: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
    const { handleUpdate } = await import("@/lib/services/telegram");
    const item = await material();
    await po({ action: "create", newSupplier: "Qog‘oz Savdo", expectedOn: today, lines: [{ itemId: item, qty: "5", price: "45000" }] });
    const [o] = await listPurchaseOrders(I());
    expect(o.supplierLinked).toBe(false);
    await expect(po({ action: "send", id: o.id })).rejects.toThrow("ulanmagan");
    const { url } = await po({ action: "tgLink", supplierId: o.supplierId! });
    const code = new URL(url!).searchParams.get("start")!;
    expect(code.startsWith("s_")).toBe(true);
    await handleUpdate({ message: { chat: { id: 777, type: "private" }, text: `/start ${code}` } });
    expect(sent.at(-1)!.text).toContain("PRINTORA botiga ulandingiz");
    await handleUpdate({ message: { chat: { id: 778, type: "private" }, text: `/start ${code}` } }); // used once
    expect(sent.at(-1)!.text).not.toContain("ulandingiz");
    const [o2] = await listPurchaseOrders(I());
    expect(o2.supplierLinked).toBe(true);
    const r = await po({ action: "send", id: o.id });
    expect(r.sentAt).toBeTruthy();
    expect(sent.find((m) => String(m.chat_id) === "777" && m.text.includes("Ofset qog‘oz — 5 pachka"))).toBeTruthy();
    expect((await listPurchaseOrders(I()))[0].sentAt).not.toBeNull();
    vi.unstubAllGlobals();
  });
});
