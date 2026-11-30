import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { cashCountInput, CashCountError, recordCashCount } from "@/lib/services/cashCount";

/** 046 (PO 30.11.2026): «Kassani yopish» — the counted cash. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "finance.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, cashCountInput);
  if ("error" in parsed) return parsed.error;
  try {
    const r = await recordCashCount({ zone: "internal", userId: g.session.userId }, parsed.data);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof CashCountError) return apiError(e.code === "forbidden" ? 403 : 422, e.code, e.message);
    throw e;
  }
}
