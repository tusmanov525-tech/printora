/**
 * 040_signup_requests (PO 29.11.2026): a new customer signs up on the site; «B variant» — PRINTORA approves first.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { decideSignup, listSignupRequests, signupDecision, signupInput, SignupError, submitSignup } from "@/lib/services/signup";
import { appUrl, fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect(); await c.query("delete from signup_requests"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const form = (over: Record<string, string> = {}) => signupInput.parse({ fullName: "Aziza Karimova", phone: "90 777 11 22", orgName: "Bilim o‘quv markazi", orgType: "CENTER", ...over });

describe("sign-up requests", () => {
  it("a visitor sends a request; nothing is created until approved; approving makes the customer (with its type)", async () => {
    expect(await submitSignup(form({ orgType: "SCHOOL", address: "Namangan" }), "ip:1")).toBe("ok");
    expect(await submitSignup(form(), "ip:1")).toBe("pending"); // one waiting request per phone
    const [r] = await listSignupRequests(I());
    expect(r).toMatchObject({ phone: "+998907771122", fullName: "Aziza Karimova", orgType: "SCHOOL", status: "PENDING", address: "Namangan" });
    const users = await withContext(I(), async (db) => (await db.query("select count(*)::int as n from users where phone = '+998907771122'")).rows[0].n);
    expect(users).toBe(0); // no account before approval
    const { orgId } = await decideSignup(I(), signupDecision.parse({ action: "approve", id: r.id, orderPrefix: "bil", orgName: "Bilim maktabi", fullName: "Aziza Karimova", orgType: "SCHOOL" }));
    const org = await withContext(I(), async (db) => (await db.query("select name, org_type, order_prefix, is_test from organizations where id = $1", [orgId])).rows[0]);
    expect(org).toEqual({ name: "Bilim maktabi", org_type: "SCHOOL", order_prefix: "BIL", is_test: true });
    expect((await listSignupRequests(I()))[0]).toMatchObject({ status: "APPROVED", orgId, decidedBy: "Admin" });
    await expect(decideSignup(I(), signupDecision.parse({ action: "reject", id: r.id, reason: "kech" }))).rejects.toBeInstanceOf(SignupError);
    // now the number has an account: a new request is told to sign in
    expect(await submitSignup(form(), "ip:2")).toBe("exists");
  });

  it("reject with a reason; limits per phone; an existing customer or staff number is told to sign in; the database door is for visitors only", async () => {
    expect(await submitSignup(form({ phone: "90 777 33 44" }), "ip:3")).toBe("ok");
    const r = (await listSignupRequests(I()))[0];
    expect(signupDecision.safeParse({ action: "reject", id: r.id, reason: "x" }).success).toBe(false); // a reason is required
    await decideSignup(I(), signupDecision.parse({ action: "reject", id: r.id, reason: "Noma’lum tashkilot" }));
    expect((await listSignupRequests(I()))[0]).toMatchObject({ status: "REJECTED", rejectReason: "Noma’lum tashkilot" });
    expect(await submitSignup(form({ phone: "90 777 33 44" }), "ip:3")).toBe("ok");      // may ask again after a rejection
    await decideSignup(I(), signupDecision.parse({ action: "reject", id: (await listSignupRequests(I())).find((x) => x.status === "PENDING")!.id, reason: "yana noma’lum" }));
    expect(await submitSignup(form({ phone: "90 777 33 44" }), "ip:3")).toBe("ok");
    await decideSignup(I(), signupDecision.parse({ action: "reject", id: (await listSignupRequests(I())).find((x) => x.status === "PENDING")!.id, reason: "uchinchi marta" }));
    expect(await submitSignup(form({ phone: "90 777 33 44" }), "ip:3")).toBe("rate_limited"); // 3 a day per phone
    const owner = await withContext(I(), async (db) => (await db.query("select u.phone from users u join memberships m on m.user_id = u.id where m.org_id = $1 limit 1", [f.orgA])).rows[0].phone);
    expect(await submitSignup(form({ phone: owner }), "ip:4")).toBe("exists");
    const app = new pg.Client({ connectionString: appUrl() });
    try {
      await app.connect();
      await expect(app.query("select signup_submit('+998901112233','A B','Org','CENTER',null,null,'x',true)")).rejects.toThrow(/auth zone only/);
      await expect(app.query("insert into signup_requests(phone, full_name, org_name, org_type, is_test) values ('+998901112233','A B','Org','CENTER',true)")).rejects.toThrow();
    } finally { await app.end().catch(() => {}); }
    expect(signupInput.safeParse({ fullName: "A B", phone: "123", orgName: "Org", orgType: "CENTER" }).success).toBe(false);
  });
});

