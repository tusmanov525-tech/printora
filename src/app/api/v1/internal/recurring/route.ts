import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { applyRecurring, recurringAction, RecurringError } from "@/lib/services/recurring";
import { todayYmd } from "@/lib/services/finance";

/** 066 (PO 02.12.2026): «Doimiy xarajatlar» — add, change, stop and «To‘landi»; those who manage «Moliya». */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "finance.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, recurringAction);
  if ("error" in parsed) return parsed.error;
  try {
    await applyRecurring({ zone: "internal", userId: g.session.userId }, parsed.data, todayYmd());
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof RecurringError) return apiError(422, "invalid", e.message);
    throw e;
  }
}
