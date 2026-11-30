import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { applyDeliveryAction, deliveryAction, DeliveryError } from "@/lib/services/delivery";

/** 045 (PO 30.11.2026): set how an order goes (Printora / taxi) and mark it sent. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, ["orders.manage"]);
  if ("error" in g) return g.error;
  const parsed = await readJson(req, deliveryAction);
  if ("error" in parsed) return parsed.error;
  try {
    await applyDeliveryAction({ zone: "internal", userId: g.session.userId }, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof DeliveryError) return apiError(e.code === "not_found" ? 404 : 422, e.code, e.message);
    throw e;
  }
}
