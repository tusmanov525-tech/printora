import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closePool, withContext } from "@/lib/db";
import { bookInput, createBook, getBook, listCatalog, updateBook } from "@/lib/services/books";
import { customerInput, registerCustomer, PhoneTakenError } from "@/lib/services/customers";
import { formatUZS, parseSomToTiyin } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { fixtures, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
// fixtures are TEST data, so registrations here run in local test mode (independent of the developer's .env)
beforeEach(async () => { vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1"); await resetDb(); f = await fixtures(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await closePool(); });
const internal = () => ({ zone: "internal" as const, userId: f.admin });

describe("money and phone helpers", () => {
  it("parses so'm into tiyin and formats back", () => {
    expect(parseSomToTiyin("35 000")).toBe(3500000);
    expect(parseSomToTiyin("35000,5")).toBe(3500050);
    expect(parseSomToTiyin("-1")).toBeNull();
    expect(parseSomToTiyin("abc")).toBeNull();
    expect(formatUZS(3500000)).toBe("35 000 so‘m");
  });
  it("normalises Uzbek phone numbers", () => {
    expect(normalizePhone("90 123 45 67")).toBe("+998901234567");
    expect(normalizePhone("+998 (90) 123-45-67")).toBe("+998901234567");
    expect(normalizePhone("12345")).toBeNull();
  });
});

describe("catalogue", () => {
  it("customers see only active books", async () => {
    const { books } = await listCatalog({ zone: "workspace", orgId: f.orgA, userId: f.userA }, {});
    expect(books.map((b) => b.title)).toEqual(["Book 1"]);
  });

  it("search filters by title or subject", async () => {
    const { books } = await listCatalog({ zone: "workspace", orgId: f.orgA, userId: f.userA }, { q: "engl" });
    expect(books).toHaveLength(1);
  });
});

describe("price history and order snapshot (D-37)", () => {
  it("price change creates a new history row and does not alter existing order lines", async () => {
    const input = bookInput.parse({ title: "Book 1", subject: "English", price: "40000", isActive: true });
    await updateBook(internal(), f.book1, input);
    const data = await getBook(internal(), f.book1);
    expect(data?.book.priceTiyin).toBe(4000000);
    expect(data?.priceHistory[0].priceTiyin).toBe(4000000);
    const line = await withContext({ zone: "internal", userId: f.admin }, (db) => db.query("select unit_price_tiyin, line_total_tiyin from order_items"));
    expect(line.rows[0]).toEqual({ unit_price_tiyin: "3500000", line_total_tiyin: "7000000" });
  });

  it("create book writes book + first price + audit", async () => {
    const id = await createBook(internal(), bookInput.parse({ title: "New", subject: "Math", price: "12000" }));
    const rows = await withContext({ zone: "internal", userId: f.admin }, async (db) => ({
      prices: (await db.query("select price_tiyin from book_prices where book_id = $1", [id])).rows,
      audit: (await db.query("select action from audit_log where entity_id = $1", [id])).rows,
    }));
    expect(rows.prices).toEqual([{ price_tiyin: "1200000" }]);
    expect(rows.audit).toEqual([{ action: "book.create" }]);
  });

  it("validation rejects bad input", () => {
    expect(bookInput.safeParse({ title: "X", subject: "Math", price: "10" }).success).toBe(false);
    expect(bookInput.safeParse({ title: "Valid", subject: "Math", price: "ten" }).success).toBe(false);
  });
});

describe("customer registration (D-64)", () => {
  it("creates organisation, owner account and OWNER membership", async () => {
    const orgId = await registerCustomer(internal(), customerInput.parse({ orgName: "Yangi markaz", ownerName: "Ali Valiyev", ownerPhone: "93 111 22 33", orderPrefix: "YM" }));
    const r = await withContext({ zone: "internal", userId: f.admin }, (db) =>
      db.query("select o.name, u.phone, m.role from memberships m join users u on u.id=m.user_id join organizations o on o.id=m.org_id where o.id=$1", [orgId]),
    );
    expect(r.rows).toEqual([{ name: "Yangi markaz", phone: "+998931112233", role: "OWNER" }]);
  });

  it("an existing customer account can own a second organisation (one global account)", async () => {
    await registerCustomer(internal(), customerInput.parse({ orgName: "Ikkinchi markaz", ownerName: "Owner A", ownerPhone: "90 000 00 11", orderPrefix: "IM" }));
    const n = await withContext({ zone: "internal", userId: f.admin }, (db) => db.query("select count(*)::int n from memberships where user_id = $1", [f.userA]));
    expect(n.rows[0].n).toBe(2);
  });

  it("a PRINTORA staff phone cannot be made a customer owner", async () => {
    await expect(registerCustomer(internal(), customerInput.parse({ orgName: "X markaz", ownerName: "Admin", ownerPhone: "90 000 00 01", orderPrefix: "XM" }))).rejects.toBeInstanceOf(PhoneTakenError);
  });
});
