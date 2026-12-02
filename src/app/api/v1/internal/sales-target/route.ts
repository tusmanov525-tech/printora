import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { saveTarget, targetInput } from "@/lib/services/salesTarget";
import { todayYmd } from "@/lib/services/finance";

/** 069 (PO 02.12.2026): the month's sales target — those who see the reports. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "reports.view");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, targetInput);
  if ("error" in parsed) return parsed.error;
  try {
    await saveTarget({ zone: "internal", userId: g.session.userId }, parsed.data, todayYmd());
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(422, "invalid", (e as Error).message);
  }
}
