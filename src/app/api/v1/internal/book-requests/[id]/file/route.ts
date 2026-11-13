import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { loadSession, SESSION_COOKIE } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { fetchRequestFile } from "@/lib/services/bookRequests";

/** PRINTORA staff download the PDF of a request (fetched from Telegram on demand). A plain link, so GET. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const s = await loadSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s || !hasPermission(s.internalRole, "books.manage")) return new NextResponse("Ruxsat yo‘q", { status: 403 });
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return new NextResponse("Topilmadi", { status: 404 });
  const f = await fetchRequestFile({ zone: "internal", userId: s.userId }, id);
  if (!f) return new NextResponse("Fayl topilmadi yoki Telegram’dan olib bo‘lmadi", { status: 404 });
  const ascii = f.name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return new NextResponse(f.body, { headers: {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    "cache-control": "no-store",
  } });
}
