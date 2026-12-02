import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { budgetInput, saveBudget } from "@/lib/services/budget";

/** 065 (PO 02.12.2026): the monthly limit of an expense type — those who manage «Moliya». */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "finance.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, budgetInput);
  if ("error" in parsed) return parsed.error;
  try {
    await saveBudget({ zone: "internal", userId: g.session.userId }, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(422, "invalid", (e as Error).message);
  }
}
