import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { applyStaffAction, staffAction, StaffError } from "@/lib/services/staff";

/** PO 14.11.2026: the Owner manages staff and positions (the database checks the Owner again). */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "staff.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, staffAction);
  if ("error" in parsed) return parsed.error;
  try {
    await applyStaffAction({ zone: "internal", userId: g.session.userId }, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof StaffError) return apiError(e.code === "forbidden" ? 403 : e.code === "not_found" ? 404 : 409, e.code, e.message);
    throw e;
  }
}
