import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { applyPurchaseAction, purchaseAction, PurchaseError } from "@/lib/services/purchaseOrders";
import { WarehouseError } from "@/lib/services/warehouse";

/** 058 (PO 30.11.2026): orders to suppliers — make, receive («Keldi»), cancel (the warehouse right; paying from a box — finance). */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "warehouse.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, purchaseAction);
  if ("error" in parsed) return parsed.error;
  try {
    return NextResponse.json({ ok: true, ...(await applyPurchaseAction({ zone: "internal", userId: g.session.userId }, parsed.data, { canFinance: hasPermission(g.session, "finance.manage") })) });
  } catch (e) {
    if (e instanceof PurchaseError || e instanceof WarehouseError) return apiError(e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : 422, e.code, e.message);
    throw e;
  }
}
