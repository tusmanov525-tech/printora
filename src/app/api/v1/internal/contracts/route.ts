import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { applyContract, contractInput, sendContractToCustomer } from "@/lib/services/contracts";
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
    const ctx = { zone: "internal" as const, userId: g.session.userId };
    const r = await applyContract(ctx, parsed.data, todayYmd());
    // 071: the customer gets it in Telegram with a «Tasdiqlayman» button
    const sent = parsed.data.action === "create" && r.id ? await sendContractToCustomer(ctx, r.id) : 0;
    return NextResponse.json({ ok: true, ...r, sent });
  } catch (e) {
    return apiError(422, "invalid", (e as Error).message);
  }
}
