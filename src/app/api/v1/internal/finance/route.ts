import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { applyFinanceAction, financeAction, FinanceError } from "@/lib/services/finance";

/** PO 18.11.2026 (022): «Moliya» — income, expenses, transfers, starting balances, categories. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "finance.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, financeAction);
  if ("error" in parsed) return parsed.error;
  if (parsed.data.action === "void" && !hasPermission(g.session, "finance.delete")) return apiError(403, "forbidden", "Yozuvni bekor qilishga ruxsat yo‘q"); // 036
  try {
    await applyFinanceAction({ zone: "internal", userId: g.session.userId }, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof FinanceError) return apiError(e.code === "forbidden" ? 403 : e.code === "not_found" ? 404 : e.code === "invalid" ? 422 : 409, e.code, e.message);
    throw e;
  }
}
