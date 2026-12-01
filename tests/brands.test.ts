/** 063_brands (PO 02.12.2026): branches of one brand — own accounts, shared customer books. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { orderInput, placeOrder } from "@/lib/services/orders";
import { getCatalogBook } from "@/lib/services/books";
import { priceList } from "@/lib/services/priceList";
import { brandInfo, brandInput, setBrand } from "@/lib/services/brands";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let own: string;
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  const r = await c.query(sql, args);
  await c.query("commit"); await c.end();
  return r;
}
beforeEach(async () => {
  await resetDb(); f = await fixtures();
  // orgA's own book
  own = (await asMigrator("insert into books(title, subject, price_tiyin, is_active, is_test, org_id) values ('Filial daftari', 'Ingliz tili', 2500000, true, true, $1) returning id", [f.orgA])).rows[0].id;
});
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });

describe("brands", () => {
  it("a book attached to one branch is seen and ordered by every branch of the brand; each order stays on its own branch", async () => {
    expect(await getCatalogBook(B(), own)).toBeNull();
    await expect(placeOrder(B(), f.orgB, orderInput.parse({ items: [{ bookId: own, quantity: 1 }] }))).rejects.toThrow();

    await setBrand(I(), f.orgA, brandInput.parse({ newName: "Ilm nuri" }));
    const brandId = (await brandInfo(I(), f.orgA))!.brand!.id;
    await setBrand(I(), f.orgB, brandInput.parse({ newName: " ilm NURI " })); // the same brand, not a second one
    expect((await brandInfo(I(), f.orgB))!.brand!.id).toBe(brandId);
    expect((await brandInfo(I(), f.orgA))!.branches.map((b) => b.id)).toEqual([f.orgB]);

    expect((await getCatalogBook(B(), own))?.title).toBe("Filial daftari");
    expect((await priceList(B(), f.orgB)).rows.some((r) => r.bookId === own)).toBe(true);
    const { id } = await placeOrder(B(), f.orgB, orderInput.parse({ items: [{ bookId: own, quantity: 2 }] }));
    expect((await asMigrator("select org_id from orders where id = $1", [id])).rows[0].org_id).toBe(f.orgB);

    // out of the brand → the book is gone again
    await setBrand(I(), f.orgB, brandInput.parse({ brandId: "" }));
    expect(await getCatalogBook(B(), own)).toBeNull();
    expect((await getCatalogBook(A(), own))?.id).toBe(own);
  });

  it("staff only; test and real brands never mix", async () => {
    expect(await brandInfo(A(), f.orgA)).toBeNull();
    await expect(setBrand(A() as never, f.orgA, brandInput.parse({ newName: "X" }))).rejects.toThrow();
    const real = (await asMigrator("insert into brands(name, is_test, created_by) values ('Haqiqiy', false, $1) returning id", [f.admin])).rows[0].id;
    await expect(setBrand(I(), f.orgA, brandInput.parse({ brandId: real }))).rejects.toThrow("Brend topilmadi");
    await expect(asMigrator("update organizations set brand_id = $2 where id = $1", [f.orgA, real])).rejects.toThrow();
  });
});
