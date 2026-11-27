import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { internalApi, readJson } from "@/lib/http";
import { applyOwnerReport, ownerReportInput } from "@/lib/services/ownerReport";

/** 033 (PO 27.11.2026): the Owner's daily report — on/off, the hour, «send me now». The Owner only. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "staff.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, ownerReportInput);
  if ("error" in parsed) return parsed.error;
  return NextResponse.json({ ok: true, ...(await applyOwnerReport({ zone: "internal", userId: g.session.userId }, parsed.data)) });
}
