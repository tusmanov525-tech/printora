import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { publicDemoActive } from "@/lib/testMode";
import type { PoolClient } from "pg";
import { withContext } from "@/lib/db";
import { audit } from "@/lib/audit";

/**
 * Phone OTP (D-07). Limits below are PROPOSED DEFAULTS (v0.4 S4 + review K-04),
 * not Product Owner decisions — replaceable before any deployment.
 */
export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5; // wrong codes per challenge
export const OTP_MAX_SENDS = 3; // codes per phone per window
export const OTP_SEND_WINDOW_MS = 10 * 60 * 1000;
export const OTP_MAX_SENDS_PER_SOURCE = 10; // codes per request source per window
export const OTP_MAX_FAILED_PER_DAY = 15; // wrong codes per phone per 24 h, across all challenges

function secret(): string {
  const s = process.env.OTP_SECRET;
  if (!s || s.length < 32) throw new Error("OTP_SECRET must be set (>= 32 chars)");
  return s;
}

export function hashCode(phone: string, code: string): string {
  return createHmac("sha256", secret()).update(`${phone}:${code}`).digest("hex");
}

/** Local-only echo of the code (no SMS provider yet, Q-06). Never in production. */
export function devEchoEnabled(): boolean {
  // public DEMO site (PO 13.11.2026): demo database only, see src/lib/publicDemo.ts
  return (process.env.DEV_OTP_ECHO === "1" && process.env.NODE_ENV !== "production") || publicDemoActive();
}

/** Serialises all OTP work for one phone number (K-05: no parallel bypass of limits). */
async function lockPhone(db: PoolClient, phone: string) {
  await db.query("select pg_advisory_xact_lock(hashtextextended('otp:' || $1, 0))", [phone]);
}

async function failedToday(db: PoolClient, phone: string): Promise<number> {
  const r = await db.query(
    "select coalesce(sum(attempts), 0)::int as n from otp_challenges where phone = $1 and created_at > now() - interval '24 hours'",
    [phone],
  );
  return r.rows[0].n;
}

export type RequestResult = { ok: true; devCode?: string } | { ok: false; reason: "rate_limited" };
type Issued = { ok: true; code: string | null } | { ok: false; reason: "rate_limited" };

/** Creates a challenge under the limits. `code` is null for unknown numbers (an unusable row is stored anyway). */
async function issueOtp(phone: string, source: string): Promise<Issued> {
  return withContext({ zone: "auth", authPhone: phone }, async (db) => {
    await lockPhone(db, phone);
    const limits = await db.query(
      `select
         (select count(*)::int from otp_challenges where phone = $1 and created_at > now() - ($2 || ' milliseconds')::interval) as by_phone,
         (select count(*)::int from otp_challenges where source = $3 and created_at > now() - ($2 || ' milliseconds')::interval) as by_source`,
      [phone, OTP_SEND_WINDOW_MS, source],
    );
    const { by_phone, by_source } = limits.rows[0];
    if (by_phone >= OTP_MAX_SENDS || by_source >= OTP_MAX_SENDS_PER_SOURCE || (await failedToday(db, phone)) >= OTP_MAX_FAILED_PER_DAY) {
      return { ok: false, reason: "rate_limited" } as const;
    }
    const user = await db.query("select id from users where phone = $1 and status = 'ACTIVE'", [phone]);
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    // A row is stored for unknown numbers too (unusable hash) so limits apply equally.
    const hash = user.rowCount ? hashCode(phone, code) : "x";
    await db.query(
      "insert into otp_challenges(phone, code_hash, expires_at, source) values ($1, $2, now() + ($3 || ' milliseconds')::interval, $4)",
      [phone, hash, OTP_TTL_MS, source],
    );
    return { ok: true, code: user.rowCount ? code : null } as const;
  });
}

/**
 * Same answer whether or not the phone is registered (no account enumeration).
 * No self-registration in v0.1 (D-64): unknown numbers simply get no code.
 */
export async function requestOtp(phone: string, source = "unknown"): Promise<RequestResult> {
  const r = await issueOtp(phone, source);
  if (!r.ok) return r;
  if (!r.code || !devEchoEnabled()) return { ok: true } as const; // SMS delivery would go here (Q-06)
  console.info(`[DEV OTP] ${phone} -> ${r.code}`); // local development / DEMO site only (K-03)
  return { ok: true, devCode: r.code } as const;
}

/**
 * PO 13.11.2026: login code through the Telegram bot instead of SMS. Called only with a phone number that
 * Telegram itself confirmed belongs to the person writing to the bot (their own shared contact).
 * The code goes to that Telegram chat only — never into the API response.
 */
export async function requestOtpViaTelegram(phone: string, chatId: number): Promise<{ ok: true; code: string | null } | { ok: false; reason: "rate_limited" }> {
  return issueOtp(phone, "tg:" + chatId);
}

export type VerifyResult = { ok: true; userId: string } | { ok: false; reason: "invalid" | "expired" | "too_many_attempts" };

export async function verifyOtp(phone: string, code: string): Promise<VerifyResult> {
  if (!/^\d{6}$/.test(code)) return { ok: false, reason: "invalid" };
  return withContext({ zone: "auth", authPhone: phone }, async (db) => {
    await lockPhone(db, phone);
    if ((await failedToday(db, phone)) >= OTP_MAX_FAILED_PER_DAY) return { ok: false, reason: "too_many_attempts" } as const;
    const ch = await db.query(
      "select id, code_hash, expires_at, attempts from otp_challenges where phone = $1 and consumed_at is null order by created_at desc limit 1",
      [phone],
    );
    if (!ch.rowCount) return { ok: false, reason: "invalid" } as const;
    const row = ch.rows[0];
    if (new Date(row.expires_at).getTime() < Date.now()) return { ok: false, reason: "expired" } as const;
    if (row.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, reason: "too_many_attempts" } as const;

    const expected = Buffer.from(row.code_hash);
    const actual = Buffer.from(hashCode(phone, code));
    const match = expected.length === actual.length && timingSafeEqual(expected, actual);
    if (!match) {
      await db.query("update otp_challenges set attempts = attempts + 1 where id = $1", [row.id]);
      return { ok: false, reason: row.attempts + 1 >= OTP_MAX_ATTEMPTS ? "too_many_attempts" : "invalid" } as const;
    }
    await db.query("update otp_challenges set consumed_at = now() where id = $1", [row.id]);
    const user = await db.query("select id from users where phone = $1 and status = 'ACTIVE'", [phone]);
    if (!user.rowCount) return { ok: false, reason: "invalid" } as const;
    await audit(db, { zone: "auth", actorUserId: user.rows[0].id, action: "login", entity: "user", entityId: user.rows[0].id });
    return { ok: true, userId: user.rows[0].id as string } as const;
  });
}
