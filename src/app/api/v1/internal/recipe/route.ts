import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { applyRecipeAction, BookCostError, recipeAction } from "@/lib/services/bookCost";

/** PO 19.11.2026 (025): a book's recipe — what materials go into it (for its cost price). */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "warehouse.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, recipeAction);
  if ("error" in parsed) return parsed.error;
  try {
    return NextResponse.json({ ok: true, ...(await applyRecipeAction({ zone: "internal", userId: g.session.userId }, parsed.data)) });
  } catch (e) {
    if (e instanceof BookCostError) return apiError(e.code === "forbidden" ? 403 : e.code === "not_found" ? 404 : e.code === "invalid" ? 422 : 409, e.code, e.message);
    throw e;
  }
}
