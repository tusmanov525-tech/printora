import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Telegram Mini App sign-in (PO 15.11.2026, migration 020). Telegram gives the page "initData": a query string
 * signed with the bot token. We accept it only if the signature is right and it is fresh, then read the
 * Telegram user id from it. https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export const INIT_DATA_MAX_AGE_S = 15 * 60;

export function verifyInitData(initData: string, botToken: string | undefined, nowMs = Date.now()): { telegramUserId: number } | null {
  if (!botToken || !initData || initData.length > 4096) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  params.delete("hash");
  const checkString = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const want = createHmac("sha256", secret).update(checkString).digest();
  const got = Buffer.from(hash, "hex");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const authDate = Number(params.get("auth_date"));
  if (!Number.isInteger(authDate) || authDate * 1000 > nowMs + 60_000 || nowMs - authDate * 1000 > INIT_DATA_MAX_AGE_S * 1000) return null;
  try {
    const id = (JSON.parse(params.get("user") ?? "null") as { id?: unknown } | null)?.id;
    return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? { telegramUserId: id } : null;
  } catch {
    return null;
  }
}

/** Where the Mini App may land after sign-in: only pages of the customer cabinet. */
export function safeNext(next: unknown): string {
  return typeof next === "string" && /^\/workspace(\/[A-Za-z0-9-]+)*$/.test(next) ? next : "/workspace";
}
