import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJson, sameOrigin } from "@/lib/http";
import { withContext } from "@/lib/db";
import { audit } from "@/lib/audit";
import { safeNext, verifyInitData } from "@/lib/auth/telegramWebApp";
import { createSession, loadSession, SESSION_COOKIE } from "@/lib/auth/session";
import { askContact, telegramConfigured } from "@/lib/services/telegram";

const schema = z.object({ initData: z.string().min(1).max(4096), next: z.string().max(200).optional() });

/**
 * PO 15.11.2026: the customer store inside Telegram opens without a login code. Accepted only with Telegram's
 * own signature (bot token), and only for a Telegram account that confirmed its phone to the bot (020).
 * PRINTORA staff cannot enter this way.
 */
export async function POST(req: NextRequest) {
  if (!telegramConfigured()) return new NextResponse(null, { status: 404 });
  if (!sameOrigin(req)) return apiError(403, "bad_origin", "Ruxsat etilmagan manba");
  const parsed = await readJson(req, schema);
  if ("error" in parsed) return parsed.error;
  const v = verifyInitData(parsed.data.initData, process.env.TELEGRAM_BOT_TOKEN);
  if (!v) return apiError(401, "invalid", "Telegram ma’lumoti tasdiqlanmadi");
  const userId = await withContext({ zone: "auth" }, async (db) =>
    (await db.query("select telegram_webapp_user($1) as id", [v.telegramUserId])).rows[0]?.id as string | null);
  if (!userId) {
    await askContact(v.telegramUserId); // the bot asks for the phone number in the chat (one time)
    return apiError(403, "need_contact", "Avval botda telefon raqamingizni tasdiqlang");
  }
  const { token, expiresAt } = await createSession(userId);
  const session = await loadSession(token);
  if (!session?.activeOrgId || session.internalRole) return apiError(403, "need_contact", "Avval botda telefon raqamingizni tasdiqlang");
  await withContext({ zone: "auth", userId }, (db) =>
    audit(db, { zone: "auth", actorUserId: userId, action: "login.telegram", entity: "user", entityId: userId }));
  const res = NextResponse.json({ ok: true, redirect: safeNext(parsed.data.next) });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expiresAt });
  return res;
}
