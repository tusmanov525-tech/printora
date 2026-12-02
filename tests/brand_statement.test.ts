/** 064_brand_statement (PO 02.12.2026): every branch of a brand on one sheet — staff see all, a customer only its own branches. */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { brandInput, brandInfo, setBrand } from "@/lib/services/brands";
import { brandStatement, myBrandLink } from "@/lib/services/brandStatement";
import { customerStatement } from "@/lib/services/statement";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let brand: string;
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  const r = await c.query(sql, args);
  await c.query("commit"); await c.end();
  return r;
}
const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const today = todayYmd();
const period = { from: today.slice(0, 8) + "01", to: today };

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  await setBrand(I(), f.orgA, brandInput.parse({ newName: "Ilm nuri" }));
  brand = (await brandInfo(I(), f.orgA))!.brand!.id;
  await setBrand(I(), f.orgB, brandInput.parse({ brandId: brand }));
  // one confirmed order in each branch
  for (const [ctx, org, q] of [[A(), f.orgA, 2], [B(), f.orgB, 3]] as const) {
    const { id } = await placeOrder(ctx, org, orderInput.parse({ items: [{ bookId: f.book1, quantity: q }] }));
    await changeOrderStatus(I(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  }
});
afterAll(async () => { await resetDb(); await closePool(); vi.unstubAllEnvs(); });

describe("brand statement", () => {
  it("staff: both branches, the same numbers as each branch's own statement, and their sum", async () => {
    const st = (await brandStatement(I(), brand, period))!;
    expect(st.brand.name).toBe("Ilm nuri");
    expect(st.rows).toHaveLength(2);
    expect(st.partial).toBe(false);
    for (const r of st.rows) {
      const own = (await customerStatement(I(), r.orgId, period))!;
      expect(r).toMatchObject({ billedTiyin: own.billedTiyin, paidTiyin: own.paidTiyin, closingTiyin: own.closingTiyin, orders: 1 });
    }
    expect(st.totals.billedTiyin).toBe(st.rows[0].billedTiyin + st.rows[1].billedTiyin);
    expect(st.totals.orders).toBe(2);
  });

  it("a customer sees only the branches they are a member of; a member of both sees both and gets the link", async () => {
    const onlyA = (await brandStatement(A(), brand, period, [f.orgA]))!;
    expect(onlyA.rows.map((r) => r.orgId)).toEqual([f.orgA]);
    expect(onlyA.partial).toBe(true);
    expect(await myBrandLink(A(), [f.orgA])).toBeNull();
    // a member of no branch of the brand — nothing (even with a forged list, the database shows only its own)
    await setBrand(I(), f.orgB, brandInput.parse({ brandId: "" }));
    expect(await brandStatement(B(), brand, period, [f.orgB])).toBeNull();
    await setBrand(I(), f.orgB, brandInput.parse({ brandId: brand }));
    // the brand head: a member of both branches
    await asMigrator("insert into memberships(user_id, org_id, role) values ($1, $2, 'OWNER')", [f.userA, f.orgB]);
    const both = (await brandStatement(A(), brand, period, [f.orgA, f.orgB]))!;
    expect(both.rows).toHaveLength(2);
    expect(both.partial).toBe(true); // the note is always there for a customer
    expect(await myBrandLink(A(), [f.orgA, f.orgB])).toBe(brand);
  });

  it("a branch the user is not a member of is not shown even when its id is passed", async () => {
    const st = (await brandStatement(A(), brand, period, [f.orgA, f.orgB]))!;
    expect(st.rows.map((r) => r.orgId)).toEqual([f.orgA]);
  });
});
