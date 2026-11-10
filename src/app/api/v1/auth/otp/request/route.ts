import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJson, requestSource, sameOrigin } from "@/lib/http";
import { normalizePhone } from "@/lib/phone";
import { requestOtp } from "@/lib/auth/otp";

const schema = z.object({ phone: z.string().max(30) });

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return apiError(403, "bad_origin", "Ruxsat etilmagan manba");
  const parsed = await readJson(req, schema);
  if ("error" in parsed) return parsed.error;
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) return apiError(422, "phone", "Telefon raqami noto‘g‘ri");
  const r = await requestOtp(phone, requestSource(req));
  if (!r.ok) return apiError(429, r.reason, "Juda ko‘p urinish");
  return NextResponse.json({ ok: true, phone, devCode: r.devCode });
}
