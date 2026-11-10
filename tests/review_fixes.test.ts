/** Tests for ChatGPT review findings K-01…K-06 (2026-11-07). */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { closePool, withContext } from "@/lib/db";
import { requestOtp, verifyOtp, OTP_MAX_FAILED_PER_DAY, OTP_MAX_SENDS, OTP_MAX_SENDS_PER_SOURCE } from "@/lib/auth/otp";
import { sameOrigin } from "@/lib/http";
import { expectPgError, fixtures, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => { await resetDb(); f = await fixtures(); process.env.DEV_OTP_ECHO = "1"; });
afterAll(async () => { await closePool(); });

describe("K-01: auth context sees only the phone being authenticated", () => {
  it("auth context without a phone sees no users", async () => {
    const n = await withContext({ zone: "auth" }, (db) => db.query("select count(*)::int n from users"));
    expect(n.rows[0].n).toBe(0);
  });
  it("auth context with a phone sees exactly that user", async () => {
    const r = await withContext({ zone: "auth", authPhone: "+998900000011" }, (db) => db.query("select phone from users"));
    expect(r.rows).toEqual([{ phone: "+998900000011" }]);
  });
  it("auth context cannot list PRINTORA staff roles", async () => {
    const r = await withContext({ zone: "auth", authPhone: "+998900000011" }, (db) => db.query("select * from internal_roles"));
    expect(r.rowCount).toBe(0);
  });
});

describe("K-02: internal zone requires a real internal role in the database", () => {
  it("internal zone without a user sees nothing", async () => {
    await withContext({ zone: "internal" }, async (db) => {
      expect((await db.query("select count(*)::int n from organizations")).rows[0].n).toBe(0);
      expect((await db.query("select count(*)::int n from orders")).rows[0].n).toBe(0);
    });
  });
  it("internal zone with a customer user id cannot read other tenants or change the catalogue", async () => {
    await withContext({ zone: "internal", userId: f.userA }, async (db) => {
      expect((await db.query("select * from orders where org_id = $1", [f.orgB])).rowCount).toBe(0);
      expect((await db.query("select * from organizations where id = $1", [f.orgB])).rowCount).toBe(0);
      expect((await db.query("update books set price_tiyin = 1 where id = $1", [f.book1])).rowCount).toBe(0);
    });
    await expectPgError(withContext({ zone: "internal", userId: f.userA }, (db) => db.query("insert into organizations(name) values ('Hack')")), PG.rls);
  });
  it("a real PRINTORA admin still has internal access", async () => {
    const n = await withContext({ zone: "internal", userId: f.admin }, (db) => db.query("select count(*)::int n from organizations"));
    expect(n.rows[0].n).toBe(2);
  });
  it("the runtime role cannot grant internal roles, even as an internal admin", async () => {
    await expectPgError(
      withContext({ zone: "internal", userId: f.admin }, (db) => db.query("insert into internal_roles(user_id, role) values ($1,'PLATFORM_OWNER')", [f.userA])),
      PG.denied,
    );
  });
});

describe("K-03: OTP code is never logged unless local echo is explicitly on", () => {
  it("no log line and no devCode when DEV_OTP_ECHO is off", async () => {
    process.env.DEV_OTP_ECHO = "0";
    const spy = vi.spyOn(console, "info");
    const r = await requestOtp("+998900000011");
    expect(r).toEqual({ ok: true });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("K-04: brute-force limits beyond a single challenge", () => {
  it(`per source: more than ${OTP_MAX_SENDS_PER_SOURCE} requests in the window are refused`, async () => {
    const phones = Array.from({ length: 4 }, (_, i) => `+99899000000${i}`);
    let ok = 0;
    for (const p of phones) for (let i = 0; i < OTP_MAX_SENDS; i++) if ((await requestOtp(p, "ip:1.2.3.4")).ok) ok++;
    expect(ok).toBe(OTP_MAX_SENDS_PER_SOURCE);
    expect((await requestOtp("+998991111111", "ip:5.6.7.8")).ok).toBe(true); // other sources unaffected
  });
  it(`per phone per day: after ${OTP_MAX_FAILED_PER_DAY} wrong codes even a correct new code is refused`, async () => {
    const r = (await requestOtp("+998900000011")) as { devCode: string };
    await withContext({ zone: "auth", authPhone: "+998900000011" }, (db) =>
      db.query("insert into otp_challenges(phone, code_hash, expires_at, attempts) values ('+998900000011','x', now(), $1)", [OTP_MAX_FAILED_PER_DAY]),
    );
    expect(await verifyOtp("+998900000011", r.devCode)).toEqual({ ok: false, reason: "too_many_attempts" });
    expect(await requestOtp("+998900000011")).toEqual({ ok: false, reason: "rate_limited" });
  });
});

describe("K-05: parallel requests cannot exceed the per-phone limit", () => {
  it(`8 simultaneous requests create at most ${OTP_MAX_SENDS} codes`, async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => requestOtp("+998900000011")));
    expect(results.filter((r) => r.ok)).toHaveLength(OTP_MAX_SENDS);
    const n = await withContext({ zone: "auth", authPhone: "+998900000011" }, (db) => db.query("select count(*)::int n from otp_challenges where phone = '+998900000011'"));
    expect(n.rows[0].n).toBe(OTP_MAX_SENDS);
  });
});

describe("K-06: CSRF checks", () => {
  const req = (h: Record<string, string>) => new NextRequest("http://localhost:3000/api/v1/x", { method: "POST", headers: h });
  it("same-origin request passes", () => {
    expect(sameOrigin(req({ host: "localhost:3000", origin: "http://localhost:3000", "sec-fetch-site": "same-origin" }))).toBe(true);
  });
  it("cross-site Sec-Fetch-Site is refused even if Origin is forged to match", () => {
    expect(sameOrigin(req({ host: "localhost:3000", origin: "http://localhost:3000", "sec-fetch-site": "cross-site" }))).toBe(false);
  });
  it("foreign Origin is refused", () => {
    expect(sameOrigin(req({ host: "localhost:3000", origin: "https://evil.example" }))).toBe(false);
  });
  it("missing Origin is refused", () => {
    expect(sameOrigin(req({ host: "localhost:3000" }))).toBe(false);
  });
});
