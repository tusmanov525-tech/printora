import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, withContext } from "@/lib/db";
import { requestOtp, verifyOtp, OTP_MAX_ATTEMPTS } from "@/lib/auth/otp";
import { createSession, loadSession, revokeSession } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { fixtures, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeAll(() => { process.env.DEV_OTP_ECHO = "1"; });
beforeEach(async () => { await resetDb(); f = await fixtures(); });
afterAll(async () => { await closePool(); });

describe("OTP login (D-07)", () => {
  it("registered phone gets a code and can log in", async () => {
    const r = await requestOtp("+998900000011");
    expect(r.ok && r.devCode).toMatch(/^\d{6}$/);
    const v = await verifyOtp("+998900000011", (r as { devCode: string }).devCode);
    expect(v).toEqual({ ok: true, userId: f.userA });
  });

  it("code is stored hashed, never in plain text", async () => {
    const r = (await requestOtp("+998900000011")) as { devCode: string };
    const rows = await withContext({ zone: "auth" }, (db) => db.query("select code_hash from otp_challenges"));
    expect(rows.rows[0].code_hash).not.toContain(r.devCode);
    expect(rows.rows[0].code_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("unknown phone: same answer, no code, cannot log in (no self-registration, D-64)", async () => {
    const r = await requestOtp("+998991112233");
    expect(r).toEqual({ ok: true });
    expect((await verifyOtp("+998991112233", "123456")).ok).toBe(false);
  });

  it("code is single-use", async () => {
    const r = (await requestOtp("+998900000011")) as { devCode: string };
    expect((await verifyOtp("+998900000011", r.devCode)).ok).toBe(true);
    expect((await verifyOtp("+998900000011", r.devCode)).ok).toBe(false);
  });

  it(`locks after ${OTP_MAX_ATTEMPTS} wrong attempts`, async () => {
    const r = (await requestOtp("+998900000011")) as { devCode: string };
    const wrong = r.devCode === "000000" ? "111111" : "000000";
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) await verifyOtp("+998900000011", wrong);
    expect(await verifyOtp("+998900000011", r.devCode)).toEqual({ ok: false, reason: "too_many_attempts" });
  });

  it("expired code is rejected", async () => {
    const r = (await requestOtp("+998900000011")) as { devCode: string };
    await withContext({ zone: "auth" }, (db) => db.query("update otp_challenges set expires_at = now() - interval '1 second'"));
    expect(await verifyOtp("+998900000011", r.devCode)).toEqual({ ok: false, reason: "expired" });
  });

  it("rate limit: 4th request within 10 minutes is refused", async () => {
    for (let i = 0; i < 3; i++) expect((await requestOtp("+998900000011")).ok).toBe(true);
    expect(await requestOtp("+998900000011")).toEqual({ ok: false, reason: "rate_limited" });
  });
});

describe("sessions and roles", () => {
  it("session loads memberships of the user only", async () => {
    const { token } = await createSession(f.userA);
    const s = await loadSession(token);
    expect(s?.memberships.map((m) => m.orgName)).toEqual(["Org A"]);
    expect(s?.activeOrgId).toBe(f.orgA);
    expect(s?.internalRole).toBeNull();
  });

  it("revoked or garbage tokens give no session", async () => {
    const { token } = await createSession(f.userA);
    await revokeSession(token);
    expect(await loadSession(token)).toBeNull();
    expect(await loadSession("garbage")).toBeNull();
  });

  it("PRINTORA admin has customers.register; customers have no internal permissions", async () => {
    const { token } = await createSession(f.admin);
    const s = await loadSession(token);
    expect(s?.internalRole).toBe("PRINTORA_ADMIN");
    expect(hasPermission(s?.internalRole, "customers.register")).toBe(true);
    expect(hasPermission(null, "customers.register")).toBe(false);
  });
});
