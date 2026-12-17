import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { loadSession, SESSION_COOKIE } from "@/lib/auth/session";
import { FileError, fileForDownload } from "@/lib/services/files";
import type { Ctx } from "@/lib/db";

/**
 * 074 (PO 17.12.2026): download an order's PDF — PRINTORA staff who may see orders, or the order's own customer
 * (the database shows a customer only its own files). Every download is logged. A deleted file answers 410.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Fayl topilmadi");
  const s = await loadSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s) return apiError(401, "unauthenticated", "Tizimga kiring");
  let ctx: Ctx;
  if (s.internalRole) {
    if (!hasPermission(s, "orders.view")) return apiError(403, "forbidden", "Bu amal uchun ruxsat yo‘q");
    ctx = { zone: "internal", userId: s.userId };
  } else if (s.activeOrgId) {
    ctx = { zone: "workspace", userId: s.userId, orgId: s.activeOrgId };
  } else return apiError(403, "no_org", "Tashkilot tanlanmagan");
  try {
    const f = await fileForDownload(ctx, id);
    const st = await stat(f.path).catch(() => null);
    if (!st) return apiError(410, "gone", "Fayl serverda topilmadi");
    const ascii = f.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return new Response(Readable.toWeb(createReadStream(f.path)) as ReadableStream, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(st.size),
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof FileError) return apiError(e.code === "gone" ? 410 : 404, e.code, e.message);
    throw e;
  }
}
