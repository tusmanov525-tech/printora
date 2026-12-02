/** 070_contracts (PO 02.12.2026): a contract — the number and text from the database, never edited, only cancelled. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { applyContract, contractInput, contractPrefill, getContract, getTemplate, listContracts } from "@/lib/services/contracts";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let original = "";
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try {
    await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
    const r = await c.query(sql, args);
    await c.query("commit");
    return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { await c.end(); }
}
const T = todayYmd();
const Y = Number(T.slice(0, 4));
const I = () => ({ zone: "internal" as const, userId: f.admin });
const W = (org: string, user: string) => ({ zone: "workspace" as const, orgId: org, userId: user });
const make = (extra: Record<string, unknown> = {}) => applyContract(I(), contractInput.parse({
  action: "create", orgId: f.orgA, signedOn: T, validUntil: `${Y}-12-31`, buyerName: "«Org A» MChJ", buyerInn: "123 456 789",
  buyerDirector: "Aliyev Vali", buyerAddress: "", buyerPhone: "+998901234567", buyerAccount: "", buyerBank: "", buyerMfo: "", ...extra,
}), T);

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  if (!original) original = (await asMigrator("select body from contract_template where id = 1")).rows[0].body;
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => {
  await asMigrator("update contract_template set body = $1, updated_by = null where id = 1", [original]);
  await resetDb(); await closePool();
});

describe("contracts", () => {
  it("numbers in order per year; the text is the template's copy; the form is prefilled from the last contract", async () => {
    const a = await make();
    const b = await make({ orgId: f.orgB, buyerName: "Org B" });
    expect(a.number).toBe(`${Y}/001`);
    expect(b.number).toBe(`${Y}/002`);
    const c = (await getContract(I(), a.id!, T))!;
    expect(c).toMatchObject({ buyerInn: "123456789", buyerAddress: null, buyerDirector: "Aliyev Vali", active: true });
    expect(c.body).toBe(original);
    // a later change of the text does not touch a made contract
    await applyContract(I(), contractInput.parse({ action: "template", body: "1. YANGI MATN\n" + "x".repeat(60) }), T);
    expect((await getContract(I(), a.id!, T))!.body).toBe(original);
    expect((await getTemplate(I())).body).toMatch(/^1\. YANGI MATN/);
    const n = await make();
    expect((await getContract(I(), n.id!, T))!.body).toMatch(/^1\. YANGI MATN/);
    expect(await contractPrefill(I(), f.orgA)).toMatchObject({ buyerName: "«Org A» MChJ", buyerInn: "123456789" });
    expect(await contractPrefill(I(), f.orgB)).toMatchObject({ buyerName: "Org B" });
    expect((await listContracts(I(), f.orgA, T)).map((x) => x.number)).toEqual([`${Y}/003`, `${Y}/001`]);
    const au = (await asMigrator("select action, count(*)::int as n from audit_log where action like 'contract.%' group by action order by action")).rows;
    expect(au).toEqual([{ action: "contract.create", n: 3 }, { action: "contract.template", n: 1 }]);
  });

  it("the customer sees only its own; staff only can make; wrong data refused", async () => {
    const a = await make();
    expect(await getContract(W(f.orgA, f.userA), a.id!, T)).not.toBeNull();
    expect(await getContract(W(f.orgB, f.userB), a.id!, T)).toBeNull();
    expect(await listContracts(W(f.orgB, f.userB), f.orgA, T)).toEqual([]);
    await expect(applyContract(W(f.orgA, f.userA) as never, contractInput.parse({ action: "cancel", id: a.id, reason: "test" }), T)).rejects.toThrow();
    expect(contractInput.safeParse({ action: "create", orgId: f.orgA, signedOn: T, validUntil: T, buyerName: "Ok", buyerInn: "12345",
      buyerDirector: "", buyerAddress: "", buyerPhone: "", buyerAccount: "", buyerBank: "", buyerMfo: "" }).success).toBe(false);
    await expect(make({ validUntil: `${Y - 1}-01-01` })).rejects.toThrow("muddati");
    await expect(make({ signedOn: `${Y + 1}-01-01`, validUntil: `${Y + 1}-12-31` })).rejects.toThrow("kelajakda");
    await expect(make({ validUntil: `${Y + 9}-01-01` })).rejects.toThrow("5 yil");
    // the app cannot put its own number or text, or change a contract
    await expect(withContext(I(), (db) => db.query("insert into contracts(org_id, signed_on, valid_until, buyer_name, created_by, seq) values ($1, now(), now(), 'X Y', $2, 99)", [f.orgA, f.admin]))).rejects.toThrow();
    await expect(withContext(I(), (db) => db.query("update contracts set buyer_name = 'Boshqa' where id = $1", [a.id]))).rejects.toThrow();
  });

  it("cancelled once, with a reason; then not in force", async () => {
    const a = await make();
    await applyContract(I(), contractInput.parse({ action: "cancel", id: a.id, reason: "Yangi shartnoma tuzildi" }), T);
    const c = (await getContract(I(), a.id!, T))!;
    expect(c).toMatchObject({ active: false, cancelReason: "Yangi shartnoma tuzildi" });
    await expect(applyContract(I(), contractInput.parse({ action: "cancel", id: a.id, reason: "yana" }), T)).rejects.toThrow("allaqachon");
    // the next one still gets the next number — a cancelled number is never used again
    expect((await make()).number).toBe(`${Y}/002`);
  });
});
