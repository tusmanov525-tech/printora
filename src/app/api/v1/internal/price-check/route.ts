import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { applyPriceCheckAction, BookCostError, priceCheckAction } from "@/lib/services/bookCost";

/** PO 30.11.2026: «Narxlarni tekshirish» — set a suggested price, or the wanted margin (those who manage prices). */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "prices.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, priceCheckAction);
  if ("error" in parsed) return parsed.error;
  try {
    await applyPriceCheckAction({ zone: "internal", userId: g.session.userId }, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof BookCostError) return apiError(e.code === "not_found" ? 404 : 422, e.code, e.message);
    throw e;
  }
}
