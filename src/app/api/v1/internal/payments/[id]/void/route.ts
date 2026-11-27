import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { PaymentError, voidInput, voidPayment } from "@/lib/services/payments";

/** Step 4: void a wrongly entered payment with a reason (PO 09.11.2026: never delete or edit). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "payments.delete") // 036: voiding is the «O‘chirish» right;
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "To‘lov topilmadi");
  const parsed = await readJson(req, voidInput);
  if ("error" in parsed) return parsed.error;
  try {
    await voidPayment({ zone: "internal", userId: g.session.userId }, id, parsed.data.reason);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PaymentError) return apiError(e.code === "not_found" ? 404 : 409, e.code, e.message);
    throw e;
  }
}
