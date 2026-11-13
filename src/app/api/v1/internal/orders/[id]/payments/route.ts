import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { PaymentError, paymentInput, recordPayment } from "@/lib/services/payments";
import { notifyOrder } from "@/lib/services/telegram";

/** Step 4 (D-41): PRINTORA staff record a customer payment for one order. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "payments.manage");
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Buyurtma topilmadi");
  const parsed = await readJson(req, paymentInput);
  if ("error" in parsed) return parsed.error;
  try {
    const r = await recordPayment({ zone: "internal", userId: g.session.userId }, id, parsed.data);
    await notifyOrder({ zone: "internal", userId: g.session.userId }, id, { type: "payment", amountTiyin: parsed.data.amount }); // D-60: tell the customer (best effort)
    return NextResponse.json({ ok: true, ...r }, { status: 201 });
  } catch (e) {
    if (e instanceof PaymentError) {
      if (e.code === "not_found") return apiError(404, e.code, e.message);
      if (e.code === "above_remaining") return apiError(422, e.code, e.message, { amount: [e.message] });
      return apiError(409, e.code, e.message);
    }
    throw e;
  }
}
