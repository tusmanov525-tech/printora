import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { applyContract, contractInput } from "@/lib/services/contracts";
import { todayYmd } from "@/lib/services/finance";

/** 070 (PO 02.12.2026): contracts — made and cancelled by those who register customers; the common text by the Owner only. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, ["customers.register", "staff.manage"]);
  if ("error" in g) return g.error;
  const parsed = await readJson(req, contractInput);
  if ("error" in parsed) return parsed.error;
  const need = parsed.data.action === "template" ? "staff.manage" : "customers.register";
  if (!hasPermission(g.session, need)) return apiError(403, "forbidden", "Bu amal uchun ruxsat yo‘q");
  try {
    return NextResponse.json({ ok: true, ...(await applyContract({ zone: "internal", userId: g.session.userId }, parsed.data, todayYmd())) });
  } catch (e) {
    return apiError(422, "invalid", (e as Error).message);
  }
}
