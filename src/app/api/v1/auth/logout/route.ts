import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, sameOrigin } from "@/lib/http";
import { revokeSession, SESSION_COOKIE } from "@/lib/auth/session";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return apiError(403, "bad_origin", "Ruxsat etilmagan manba");
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) await revokeSession(token);
  const res = NextResponse.json({ ok: true, redirect: "/login" });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
