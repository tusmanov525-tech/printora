/** 071_contract_accept (PO 04.12.2026): the customer must accept PRINTORA's contract — in the cabinet or with the bot button. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { orderInput, placeOrder } from "@/lib/services/orders";
import { acceptContract, applyContract, contractInput, getContract, pendingContract, sendContractToCustomer } from "@/lib/services/contracts";
import { handleUpdate } from "@/lib/services/telegram";
import { todayYmd } from "@/lib/services/finance";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id?: string | number; text?: string; reply_markup?: { inline_keyboard?: { callback_data?: string }[][] } }[];
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try {
    await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
    const r = await c.query(sql, args); await c.query("commit"); return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { await c.end(); }
}
const T = todayYmd();
const I = () => ({ zone: "internal" as const, userId: f.admin });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const B = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const make = async (orgId = f.orgA) => (await applyContract(I(), contractInput.parse({
  action: "create", orgId, signedOn: T, validUntil: `${T.slice(0, 4)}-12-31`, buyerName: "Org", buyerInn: "", buyerDirector: "",
  buyerAddress: "", buyerPhone: "", buyerAccount: "", buyerBank: "", buyerMfo: "" }), T)).id!;
const order = (ctx: Parameters<typeof placeOrder>[0] = A(), org?: string) => placeOrder(ctx, org ?? f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
const tap = (chatId: number, data: string) => handleUpdate({ callback_query: { id: "cb1", data, from: { id: chatId }, message: { chat: { id: chatId, type: "private" } } } });

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  await asMigrator("insert into telegram_links(user_id, org_id, chat_id) values ($1, null, 700), ($2, $3, 501), ($4, $5, 502)", [f.admin, f.userA, f.orgA, f.userB, f.orgB]);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

describe("contract acceptance", () => {
  it("a customer without a contract orders as before; with one waiting — not until it accepts in the cabinet", async () => {
    await order();
    const id = await make();
    expect((await pendingContract(A(), f.orgA, T))?.id).toBe(id);
    await expect(order()).rejects.toThrow("shartnomani tasdiqlang");
    await order(I(), f.orgA);               // PRINTORA staff may still order for it
    await order(B(), f.orgB);               // another customer is not affected
    expect(await acceptContract(B(), id)).toBe("denied");
    expect(await acceptContract(A(), id)).toBe("ok");
    expect(await acceptContract(A(), id)).toBe("already");
    expect(await getContract(I(), id, T)).toMatchObject({ acceptedByName: "Owner A", acceptedVia: "CABINET" });
    expect(await pendingContract(A(), f.orgA, T)).toBeNull();
    await order();
    const au = (await asMigrator("select count(*)::int as n from audit_log where action = 'contract.accept'")).rows[0].n;
    expect(au).toBe(1);
  });

  it("sent to the customer's Telegram with a button; the button accepts; another chat cannot; staff hear about it", async () => {
    const id = await make();
    expect(await sendContractToCustomer(I(), id)).toBe(1);
    const msg = sent.find((m) => String(m.chat_id) === "501")!;
    expect(msg.reply_markup?.inline_keyboard?.[0][0].callback_data).toBe(`ctr:${id}`);
    sent = [];
    await tap(502, `ctr:${id}`);           // Org B's chat
    expect((await getContract(I(), id, T))!.acceptedAt).toBeNull();
    await tap(501, `ctr:${id}`);
    expect(await getContract(I(), id, T)).toMatchObject({ acceptedVia: "TELEGRAM", acceptedByName: "Owner A" });
    expect(sent.some((m) => String(m.chat_id) === "700" && /tasdiqladi/.test(m.text ?? ""))).toBe(true);
  });

  it("a cancelled contract is not waited for and cannot be accepted; staff cannot accept for the customer", async () => {
    const id = await make();
    await expect(withContext(I(), (db) => db.query("update contracts set accepted_at = now(), accepted_by = $2, accepted_via = 'CABINET' where id = $1", [id, f.admin]))).rejects.toThrow();
    await applyContract(I(), contractInput.parse({ action: "cancel", id, reason: "xato tuzildi" }), T);
    expect(await pendingContract(A(), f.orgA, T)).toBeNull();
    expect(await acceptContract(A(), id)).toBe("cancelled");
    await order();
  });
});
