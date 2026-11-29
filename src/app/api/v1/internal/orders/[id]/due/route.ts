import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { dueChangeInput, OrderError, setDueDate } from "@/lib/services/orders";

/** 042 (PO 29.11.2026): PRINTORA changes or clears «Qachongacha kerak?» of an open order. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "orders.manage");
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Buyurtma topilmadi");
  const parsed = await readJson(req, dueChangeInput);
  if ("error" in parsed) return parsed.error;
  try {
    await setDueDate({ zone: "internal", userId: g.session.userId }, id, parsed.data.dueDate);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof OrderError) return apiError(e.code === "not_found" ? 404 : 409, e.code, e.message);
    throw e;
  }
}
