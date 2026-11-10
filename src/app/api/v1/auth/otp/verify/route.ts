import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJson, sameOrigin } from "@/lib/http";
import { normalizePhone } from "@/lib/phone";
import { verifyOtp } from "@/lib/auth/otp";
import { createSession, homeFor, loadSession, SESSION_COOKIE } from "@/lib/auth/session";

const schema = z.object({ phone: z.string().max(30), code: z.string().max(10) });

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return apiError(403, "bad_origin", "Ruxsat etilmagan manba");
  const parsed = await readJson(req, schema);
  if ("error" in parsed) return parsed.error;
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) return apiError(422, "phone", "Telefon raqami noto‘g‘ri");
  const r = await verifyOtp(phone, parsed.data.code.trim());
  if (!r.ok) return apiError(401, r.reason, "Kod tasdiqlanmadi");
  const { token, expiresAt } = await createSession(r.userId);
  const session = await loadSession(token);
  const res = NextResponse.json({ ok: true, redirect: session ? homeFor(session) : "/login" });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return res;
}
