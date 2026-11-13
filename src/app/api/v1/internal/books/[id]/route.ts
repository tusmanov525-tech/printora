import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { BookOwnerError, bookInput, updateBook } from "@/lib/services/books";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "books.manage");
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Kitob topilmadi");
  const parsed = await readJson(req, bookInput);
  if ("error" in parsed) return parsed.error;
  let ok: boolean;
  try {
    ok = await updateBook({ zone: "internal", userId: g.session.userId }, id, parsed.data);
  } catch (e) {
    if (e instanceof BookOwnerError) return apiError(422, "owner", e.message, { orgId: [e.message] });
    throw e;
  }
  if (!ok) return apiError(404, "not_found", "Kitob topilmadi");
  return NextResponse.json({ ok: true });
}
