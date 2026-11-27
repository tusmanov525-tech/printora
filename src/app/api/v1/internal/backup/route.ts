import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { loadSession, SESSION_COOKIE } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { BackupError, downloadBackup } from "@/lib/services/backup";

/** 034 (PO 27.11.2026): «Hozir zaxira olish» — the Owner downloads an encrypted backup file (a plain link, so GET). */
export async function GET(req: NextRequest) {
  const s = await loadSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s?.internalRole || !hasPermission(s, "staff.manage")) return new NextResponse("Ruxsat yo‘q", { status: 403 });
  try {
    const b = await downloadBackup({ zone: "internal", userId: s.userId });
    return new NextResponse(new Uint8Array(b.file), { headers: {
      "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${b.name}"`, "cache-control": "no-store",
    } });
  } catch (e) {
    if (e instanceof BackupError) return new NextResponse(e.message, { status: e.code === "forbidden" ? 403 : 503 });
    throw e;
  }
}
