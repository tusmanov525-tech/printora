import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { attendanceAction, AttendanceError, correctDay, saveAttSettings, tap } from "@/lib/services/attendance";

/** 055 (PO 30.11.2026): «Ishga keldim / Ketdim» (every staff member, for themself); corrections and the setting (payroll). */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, null);
  if ("error" in g) return g.error;
  const parsed = await readJson(req, attendanceAction);
  if ("error" in parsed) return parsed.error;
  const ctx = { zone: "internal" as const, userId: g.session.userId };
  try {
    if (parsed.data.action === "tap") return NextResponse.json({ ok: true, ...(await tap(ctx, parsed.data.what)) });
    if (!hasPermission(g.session, "payroll.manage")) return apiError(403, "forbidden", "Davomatni to‘g‘rilashga ruxsat yo‘q");
    if (parsed.data.action === "correct") await correctDay(ctx, parsed.data);
    else await saveAttSettings(ctx, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof AttendanceError) return apiError(e.code === "not_found" ? 404 : 422, e.code, e.message);
    throw e;
  }
}
