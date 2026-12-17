import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Ctx } from "@/lib/db";
import { apiError } from "@/lib/http";
import { FileStoreError, receiveUpload } from "@/lib/fileStore";
import { checkCanUpload, FileError, saveOrderFile } from "@/lib/services/files";

/**
 * 074: one upload — the body is the PDF itself (not a form), the name comes in the «x-file-name» header (URI-encoded).
 * The order is checked before a single byte is kept; the bytes go straight to the disk, never into memory.
 */
export async function handleUpload(req: NextRequest, ctx: Ctx, orderId: string): Promise<NextResponse> {
  if (!z.string().uuid().safeParse(orderId).success) return apiError(404, "not_found", "Buyurtma topilmadi");
  let name: string | null = null;
  try { name = decodeURIComponent(req.headers.get("x-file-name") ?? ""); } catch { name = null; }
  const len = Number(req.headers.get("content-length"));
  try {
    await checkCanUpload(ctx, orderId);
    const { tmp, size } = await receiveUpload(req.body, Number.isFinite(len) && len > 0 ? len : null);
    const file = await saveOrderFile(ctx, orderId, name, tmp, size);
    return NextResponse.json({ ok: true, file });
  } catch (e) {
    if (e instanceof FileStoreError) {
      const status = e.code === "too_large" ? 413 : e.code === "off" || e.code === "disk_full" ? 503 : 422;
      return apiError(status, e.code, e.message);
    }
    if (e instanceof FileError) return apiError(e.code === "not_found" ? 404 : 409, e.code, e.message);
    throw e;
  }
}
