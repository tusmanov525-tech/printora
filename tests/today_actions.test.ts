/** PO 30.11.2026 («1-yo‘l: Bugungi ishlar»): the Owner's report lists what to do today, with the page for each step. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, setDueDate, statusInput } from "@/lib/services/orders";
import { actionButtons, todayActions } from "@/lib/services/todayActions";
import { buildOwnerReport, ownerReportText } from "@/lib/services/ownerReport";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
const shift = (n: number) => new Date(Date.parse(TODAY + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
async function placedOn(day: string) {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }));
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("update orders set created_at = ($2::date + time '10:00') at time zone 'Asia/Tashkent' where id = $1", [id, day]);
  await c.end();
  return id;
}

describe("today's actions", () => {
  it("late order, unconfirmed new order, an old debt and the uncounted cash become steps with their pages", async () => {
    const late = await placedOn(shift(-40));
    await changeOrderStatus(I(), late, statusInput.parse({ from: "NEW", to: "CONFIRMED" })); // a debt older than 30 days
    await setDueDate(I(), late, shift(1));
    const c = new pg.Client({ connectionString: migratorUrl() });
    await c.connect();
    await c.query("update orders set due_date = $2::date where id = $1", [late, shift(-2)]); // overdue (the app refuses a past date)
    await c.end();
    await placedOn(shift(-3)); // NEW for 3 days
    // PO 04.12.2026: a debt is late 10 days after the books were handed over — one delivered 15 days ago, unpaid
    const owed = await placedOn(shift(-20));
    for (const [from, to] of [["NEW", "CONFIRMED"], ["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]]) await changeOrderStatus(I(), owed, statusInput.parse({ from, to }));
    await changeOrderStatus(I(), owed, statusInput.parse({ from: "READY", to: "DELIVERED", note: "topshirildi" }));
    const m = new pg.Client({ connectionString: migratorUrl() });
    await m.connect();
    await m.query(`insert into order_status_events(order_id, org_id, from_status, to_status, changed_by, changed_at)
                   values ($1, $2, 'READY', 'DELIVERED', $3, ($4::date + time '12:00') at time zone 'Asia/Tashkent')`, [owed, f.orgA, f.admin, shift(-15)]);
    await m.end();
    const a = await todayActions(I(), TODAY);
    const keys = a.map((x) => x.key);
    expect(keys.slice(0, 1)).toEqual(["late"]); // most urgent first
    expect(keys).toEqual(expect.arrayContaining(["late", "confirm", "debt", "cash"]));
    expect(a.find((x) => x.key === "debt")!).toMatchObject({ href: "/internal/debts" });
    expect(a.find((x) => x.key === "confirm")!.text).toContain("tasdiqlanmay");
    const text = ownerReportText(await buildOwnerReport(I(), TODAY));
    expect(text).toContain("Bugungi ishlar:");
    expect(text).toMatch(/1\. ⏰ 1 ta buyurtmaning muddati o‘tgan/);
  });

  it("buttons only for a real https address; nothing urgent → a calm line; staff only", async () => {
    const a = await todayActions(I(), TODAY);
    vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
    expect(actionButtons(a)).toBeUndefined();
    vi.stubEnv("APP_BASE_URL", "https://printora.example");
    expect(actionButtons([{ key: "cash", icon: "🧮", text: "x", href: "/internal/finance", button: "Kassa" }]))
      .toEqual({ inline_keyboard: [[{ text: "🧮 Kassa", url: "https://printora.example/internal/finance" }]] });
    expect(await todayActions(A(), TODAY)).toEqual([]);
  });
});
