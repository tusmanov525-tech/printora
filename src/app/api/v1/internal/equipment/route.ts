import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { applyEquipment, equipmentAction, EquipmentError } from "@/lib/services/equipment";
import { todayYmd } from "@/lib/services/finance";

/** 067 (PO 02.12.2026): «Uskunalar» — the list and its history; production rights. A cost into «Chiqim» also needs «Moliya». */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "production.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, equipmentAction);
  if ("error" in parsed) return parsed.error;
  try {
    await applyEquipment({ zone: "internal", userId: g.session.userId }, parsed.data, todayYmd(), { canFinance: hasPermission(g.session, "finance.manage") });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof EquipmentError) return apiError(422, "invalid", e.message);
    throw e;
  }
}
