import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { acceptInput, acceptRequest, RequestError } from "@/lib/services/bookRequests";
import { BookOwnerError } from "@/lib/services/books";

/** PO 13.11.2026: accept a customer's PDF request — creates that customer's private book. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "books.manage");
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "So‘rov topilmadi");
  const parsed = await readJson(req, acceptInput);
  if ("error" in parsed) return parsed.error;
  try {
    return NextResponse.json({ ok: true, ...(await acceptRequest({ zone: "internal", userId: g.session.userId }, id, parsed.data)) });
  } catch (e) {
    if (e instanceof RequestError) return apiError(e.code === "not_found" ? 404 : 409, e.code, e.message);
    if (e instanceof BookOwnerError) return apiError(422, "owner", e.message);
    throw e;
  }
}
