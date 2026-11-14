import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { applyPricingAction, pricingAction, PricingError } from "@/lib/services/pricing";

/** PO 14.11.2026: "Kitob narxi kalkulyatori" — PRINTORA staff manage services, dated prices and quantity rules. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "prices.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, pricingAction);
  if ("error" in parsed) return parsed.error;
  try {
    await applyPricingAction({ zone: "internal", userId: g.session.userId }, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PricingError) return apiError(e.code === "not_found" ? 404 : 422, e.code, e.message);
    throw e;
  }
}
