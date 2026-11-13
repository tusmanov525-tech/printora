import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { changeOrderStatus, OrderError, statusInput } from "@/lib/services/orders";
import { notifyOrder } from "@/lib/services/telegram";

/** Step 3: PRINTORA staff move an order to the next status (or cancel it with a reason). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "orders.manage");
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Buyurtma topilmadi");
  const parsed = await readJson(req, statusInput);
  if ("error" in parsed) return parsed.error;
  try {
    const r = await changeOrderStatus({ zone: "internal", userId: g.session.userId }, id, parsed.data);
    await notifyOrder({ zone: "internal", userId: g.session.userId }, id, { type: "status", status: r.status }); // D-60: tell the customer (best effort)
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof OrderError) {
      const status = e.code === "not_found" ? 404 : e.code === "status_conflict" || e.code === "has_payments" ? 409 : 422;
      return apiError(status, e.code, e.message, e.current ? { current: [e.current] } : undefined);
    }
    throw e;
  }
}
