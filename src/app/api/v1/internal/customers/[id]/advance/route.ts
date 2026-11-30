import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { advanceAction, AdvanceError, applyAdvanceAction } from "@/lib/services/advances";

/** 054 (PO 30.11.2026): a customer's advance — take it, give it back (payments), void a wrong row (the delete right). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, ["payments.manage", "payments.delete"]);
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Mijoz topilmadi");
  const parsed = await readJson(req, advanceAction);
  if ("error" in parsed) return parsed.error;
  if (parsed.data.action === "void" ? !hasPermission(g.session, "payments.delete") : !hasPermission(g.session, "payments.manage")) return apiError(403, "forbidden", "Bu amal uchun ruxsat yo‘q");
  try {
    return NextResponse.json({ ok: true, ...(await applyAdvanceAction({ zone: "internal", userId: g.session.userId }, id, parsed.data)) });
  } catch (e) {
    if (e instanceof AdvanceError) return apiError(e.code === "not_found" ? 404 : 422, e.code, e.message);
    throw e;
  }
}
