import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { rejectInput, rejectRequest, RequestError } from "@/lib/services/bookRequests";

/** PO 13.11.2026: reject a customer's PDF request with a reason (sent to the customer). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "books.manage");
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "So‘rov topilmadi");
  const parsed = await readJson(req, rejectInput);
  if ("error" in parsed) return parsed.error;
  try {
    await rejectRequest({ zone: "internal", userId: g.session.userId }, id, parsed.data.reason);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof RequestError) return apiError(e.code === "not_found" ? 404 : 409, e.code, e.message);
    throw e;
  }
}
