/**
 * Presentation demo v0.1 (PO 10.11.2026): checkout delivery details, payment state, dashboard figures,
 * customer book page and customer list. No migration — everything works on the existing schema.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closePool } from "@/lib/db";
import { changeOrderStatus, composeOrderNote, getOrder, listOrders, orderInput, paymentState, placeOrder, statusInput } from "@/lib/services/orders";
import { recordPayment, paymentInput } from "@/lib/services/payments";
import { dashboardStats } from "@/lib/services/stats";
import { customerTopBookIds, getCatalogBook } from "@/lib/services/books";
import { getCustomer, listCustomers } from "@/lib/services/customers";
import { fixtures, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());

describe("checkout delivery details", () => {
  it("are validated and written into the order note in a fixed form", async () => {
    const input = orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }], note: "Hafta oxirigacha",
      delivery: { name: "Ali Valiyev", phone: "90 123 45 67", address: "Toshkent, Chilonzor 5" } });
    expect(input.delivery!.phone).toBe("+998901234567");
    const { id } = await placeOrder(A(), f.orgA, input);
    const o = (await getOrder(A(), id))!;
    expect(o.note).toBe("Yetkazish manzili: Toshkent, Chilonzor 5\nQabul qiluvchi: Ali Valiyev, +998 90 123 45 67\nIzoh: Hafta oxirigacha");
  });
  it("refuses a wrong phone or an empty address", () => {
    const bad = (delivery: object) => orderInput.safeParse({ items: [{ bookId: f.book1, quantity: 1 }], delivery }).success;
    expect(bad({ name: "Ali", phone: "123", address: "Toshkent, Chilonzor" })).toBe(false);
    expect(bad({ name: "Ali", phone: "901234567", address: "" })).toBe(false);
    expect(bad({ name: "Ali", phone: "901234567", address: "Toshkent" })).toBe(true);
  });
  it("never makes a note longer than the database allows (1000)", () => {
    const n = composeOrderNote("x".repeat(1000), { name: "A".repeat(120), phone: "+998901234567", address: "B".repeat(300) })!;
    expect(n.length).toBeLessThanOrEqual(1000);
    expect(composeOrderNote("izoh")).toBe("izoh");
  });
});

describe("payment state and dashboard", () => {
  it("payment state follows the debt rule", () => {
    expect(paymentState({ status: "NEW", paidTiyin: 0, remainingTiyin: 0 })).toBe("NONE");
    expect(paymentState({ status: "CONFIRMED", paidTiyin: 0, remainingTiyin: 100 })).toBe("UNPAID");
    expect(paymentState({ status: "READY", paidTiyin: 50, remainingTiyin: 50 })).toBe("PARTIAL");
    expect(paymentState({ status: "DELIVERED", paidTiyin: 100, remainingTiyin: 0 })).toBe("PAID");
  });
  it("counts orders, today's orders, sales (CONFIRMED on) and payments from the database", async () => {
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] })); // 7 000 000
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    await recordPayment(I(), id, paymentInput.parse({ amount: "20000", method: "CASH", paidOn: today() }));
    const { kpis, daily, topBooks } = await dashboardStats(I(), { days: 7 });
    expect(kpis.total).toBe(2); // the fixture order of org B (NEW) + this one
    expect(kpis.today).toBe(2);
    expect(kpis.byStatus).toEqual({ NEW: 1, CONFIRMED: 1 });
    expect(kpis.salesTiyin).toBe(7_000_000);
    expect(kpis.paidTiyin).toBe(2_000_000);
    expect(daily).toHaveLength(7);
    expect(daily[6].salesTiyin).toBe(7_000_000);
    expect(topBooks[0]).toMatchObject({ bookId: f.book1, copies: 4 });
    const rows = await listOrders(I());
    expect(paymentState(rows.find((o) => o.id === id)!)).toBe("PARTIAL");
  });
  it("never adds test and real data together: without local test mode the test orders are not counted", async () => {
    vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "0");
    const { kpis } = await dashboardStats(I());
    expect([kpis.total, kpis.salesTiyin, kpis.isTest]).toEqual([0, 0, false]);
  });
  it("is for PRINTORA staff only", async () => {
    await expect(dashboardStats(A())).rejects.toThrow(/staff only/);
  });
});

describe("customer store and customer list", () => {
  it("book page shows active books only", async () => {
    expect((await getCatalogBook(A(), f.book1))?.title).toBe("Book 1");
    expect(await getCatalogBook(A(), f.book2)).toBeNull(); // hidden
  });
  it("recommendations use the customer's own orders only (RLS)", async () => {
    expect(await customerTopBookIds(A())).toEqual([]); // org A has no orders; org B's order is not visible
    await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    expect(await customerTopBookIds(A())).toEqual([f.book1]);
  });
  it("customer list shows orders, purchases (CONFIRMED on) and last order", async () => {
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    let a = (await getCustomer(I(), f.orgA))!;
    expect([a.orders, a.purchasesTiyin]).toEqual([1, 0]);
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    a = (await getCustomer(I(), f.orgA))!;
    expect([a.orders, a.purchasesTiyin, a.lastOrderAt instanceof Date]).toEqual([1, 3_500_000, true]);
    expect((await listCustomers(I())).length).toBe(2);
  });
});
