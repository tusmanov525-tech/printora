import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, readJson, requestSource, sameOrigin } from "@/lib/http";
import { signupInput, submitSignup } from "@/lib/services/signup";

/** 040 (PO 29.11.2026): a visitor asks to become a customer; PRINTORA approves it later. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return apiError(403, "bad_origin", "Ruxsat etilmagan manba");
  const parsed = await readJson(req, signupInput);
  if ("error" in parsed) return parsed.error;
  const r = await submitSignup(parsed.data, requestSource(req));
  if (r === "rate_limited") return apiError(429, r, "Juda ko‘p urinish — ertaga qayta urinib ko‘ring");
  return NextResponse.json({ ok: true, result: r });
}
