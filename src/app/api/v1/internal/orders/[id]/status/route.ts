import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { changeOrderStatus, OrderError, statusInput } from "@/lib/services/orders";
import { notifyOrder } from "@/lib/services/telegram";
import { hasPermission } from "@/lib/auth/permissions";

const PRODUCTION_STEPS = [["CONFIRMED", "PRINTING"], ["PRINTING", "READY"]] as const;

/** Step 3: PRINTORA staff move an order to the next status (or cancel it with a reason). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, ["orders.manage", "production.manage"]);
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Buyurtma topilmadi");
  const parsed = await readJson(req, statusInput);
  if ("error" in parsed) return parsed.error;
  // 036 (PO 27.11.2026): cancelling an order is the «O‘chirish» right
  if (parsed.data.to === "CANCELLED" && !hasPermission(g.session, "orders.delete")) return apiError(403, "forbidden", "Buyurtmani bekor qilishga ruxsat yo‘q");
  // 018: a production-only position moves an order through printing only (to PRINTING, to READY)
  if (!hasPermission(g.session, "orders.manage") && !PRODUCTION_STEPS.some(([from, to]) => from === parsed.data.from && to === parsed.data.to)) {
    return apiError(403, "forbidden", "Bu amal uchun ruxsat yo‘q");
  }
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
