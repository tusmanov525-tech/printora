/** Excel export (PO 14.11.2026): a real .xlsx; numbers as numbers; PRINTORA staff only. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { inflateRawSync } from "node:zlib";
import { NextRequest } from "next/server";
import { closePool } from "@/lib/db";
import { buildXlsx, sheetName } from "@/lib/xlsx";
import { debtsSheets, ordersSheets, reportsSheets } from "@/lib/services/exports";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { createSession } from "@/lib/auth/session";
import { GET as exportRoute } from "@/app/api/v1/internal/export/[kind]/route";
import { normalizeRange } from "@/lib/services/salesReport";
import { fixtures, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterAll(async () => { await resetDb(); await closePool(); });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const I = () => ({ zone: "internal" as const, userId: f.admin });

/** Reads one file back out of the zip (local header → deflate data). */
function unzip(buf: Buffer, name: string): string {
  const at = buf.indexOf(Buffer.concat([Buffer.from([name.length, 0, 0, 0]), Buffer.from(name)])) - 26;
  expect(buf.readUInt32LE(at)).toBe(0x04034b50);
  const size = buf.readUInt32LE(at + 18);
  const start = at + 30 + name.length;
  return inflateRawSync(buf.subarray(start, start + size)).toString("utf8");
}

describe("xlsx writer", () => {
  it("makes a zip with the workbook parts; text is escaped, numbers stay numbers", () => {
    const x = buildXlsx([{ name: "Sinov / varaq", header: ["Nomi", "Summa"], rows: [["A & B <o‘quv>", 1375000], ["bo‘sh", null], ["kasr", 12.5]] }]);
    expect(x.subarray(0, 2).toString()).toBe("PK");
    expect(unzip(x, "xl/workbook.xml")).toContain('name="Sinov   varaq"');
    const sheet = unzip(x, "xl/worksheets/sheet1.xml");
    expect(sheet).toContain("A &amp; B &lt;o‘quv&gt;");
    expect(sheet).toContain('<c r="B2" s="2"><v>1375000</v></c>');
    expect(sheet).toContain('<c r="B4" s="3"><v>12.5</v></c>');
    expect(sheet).not.toContain('r="B3"');
    expect(sheetName("a".repeat(40))).toHaveLength(31);
  });
});

describe("exports", () => {
  it("orders: one row per order with amounts in so'm and Uzbek status names; filter by status", async () => {
    const { id, code } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 2 }] }));
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    const [sheet] = await ordersSheets(I());
    expect(sheet.rows).toHaveLength(2); // + the fixture order of org B
    const row = sheet.rows.find((r) => r[0] === code)!;
    expect([row[2], row[5], row[6], row[8], row[9], row[10]]).toEqual(["Org A", 2, 70000, 70000, "To‘lanmagan", "Tasdiqlandi"]);
    expect((await ordersSheets(I(), { status: "NEW" }))[0].rows).toHaveLength(1);
    expect((await ordersSheets(I(), { q: "org a" }))[0].rows).toHaveLength(1);
  });

  it("debts and reports sheets", async () => {
    const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
    const [debts] = await debtsSheets(I());
    expect(debts.rows.find((r) => r[0] === "Org A")).toEqual(["Org A", "OA", 35000, 0, 35000, 1]);
    const reports = await reportsSheets(I(), normalizeRange({}));
    expect(reports.map((s) => s.name)).toEqual(["Savdo", "Kitoblar", "Umumiy"]);
    expect(reports[0].rows.at(-1)).toEqual(["JAMI", 2, 1, 35000]); // 2 orders (one NEW), 1 copy sold, 35 000 so'm
  });

  it("staff only: customers cannot export; the route answers 403 without a staff session and a real xlsx with one", async () => {
    await expect(ordersSheets(A())).rejects.toThrow(/staff only/);
    const call = (kind: string, token?: string) => exportRoute(
      new NextRequest(`http://localhost:3000/api/v1/internal/export/${kind}`, { headers: token ? { cookie: `printora_session=${token}` } : {} }),
      { params: Promise.resolve({ kind }) });
    expect((await call("orders")).status).toBe(403);
    expect((await call("orders", (await createSession(f.userA)).token)).status).toBe(403);
    const admin = (await createSession(f.admin)).token;
    expect((await call("nothing", admin)).status).toBe(404);
    const res = await call("debts", admin);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/printora-qarzlar-\d{4}-\d{2}-\d{2}\.xlsx/);
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 2).toString()).toBe("PK");
  });
});
