import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { deleteInput, deleteOrderFile, FileError } from "@/lib/services/files";

/** 074 (PO 17.12.2026): PRINTORA deletes one file from the server, with a reason («O‘chirish» right of orders). */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "orders.delete");
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Fayl topilmadi");
  const parsed = await readJson(req, deleteInput);
  if ("error" in parsed) return parsed.error;
  try {
    await deleteOrderFile({ zone: "internal", userId: g.session.userId }, id, parsed.data.reason);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof FileError) return apiError(e.code === "not_found" ? 404 : 409, e.code, e.message);
    throw e;
  }
}
