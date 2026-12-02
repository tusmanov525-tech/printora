import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { applyPriceChange, priceChangeAction, PriceChangeError } from "@/lib/services/priceChanges";

/** 068 (PO 02.12.2026): change many prices at once, undo the latest change, tell the customers — those who manage prices. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "prices.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, priceChangeAction);
  if ("error" in parsed) return parsed.error;
  try {
    return NextResponse.json({ ok: true, ...(await applyPriceChange({ zone: "internal", userId: g.session.userId }, parsed.data)) });
  } catch (e) {
    if (e instanceof PriceChangeError) return apiError(422, "invalid", e.message);
    throw e;
  }
}
