import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { changeDelivery, deliveryChangeInput, OrderError } from "@/lib/services/orders";

/** PO 13.11.2026 (option b): PRINTORA staff change an order's delivery details, with a reason (history kept). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "orders.manage");
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Buyurtma topilmadi");
  const parsed = await readJson(req, deliveryChangeInput);
  if ("error" in parsed) return parsed.error;
  try {
    await changeDelivery({ zone: "internal", userId: g.session.userId }, id, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof OrderError) return apiError(e.code === "not_found" ? 404 : e.code === "delivery_final" ? 409 : 422, e.code, e.message);
    throw e;
  }
}
