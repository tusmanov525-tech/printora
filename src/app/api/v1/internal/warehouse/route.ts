import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { applyWarehouseAction, warehouseAction, WarehouseError } from "@/lib/services/warehouse";

/** PO 18.11.2026 (023): «Ombor» — items, arrivals, use, counts, voiding. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "warehouse.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, warehouseAction);
  if ("error" in parsed) return parsed.error;
  if ((parsed.data.action === "void" || parsed.data.action === "voidPayment") && !hasPermission(g.session, "warehouse.delete")) return apiError(403, "forbidden", "Bekor qilishga ruxsat yo‘q"); // 036
  try {
    await applyWarehouseAction({ zone: "internal", userId: g.session.userId }, parsed.data, { canFinance: hasPermission(g.session, "finance.manage") });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof WarehouseError) return apiError(e.code === "forbidden" ? 403 : e.code === "not_found" ? 404 : e.code === "invalid" ? 422 : 409, e.code, e.message);
    throw e;
  }
}
