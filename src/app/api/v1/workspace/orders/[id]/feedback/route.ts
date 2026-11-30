import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJson, workspaceApi } from "@/lib/http";
import { feedbackInput, saveFeedback } from "@/lib/services/feedback";

/** 043 (PO 30.11.2026): the customer rates a delivered order (or changes the rating, adds a comment). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await workspaceApi(req);
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Buyurtma topilmadi");
  const parsed = await readJson(req, feedbackInput);
  if ("error" in parsed) return parsed.error;
  try {
    await saveFeedback({ zone: "workspace", userId: g.session.userId, orgId: g.session.activeOrgId }, id, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const err = e as { constraint?: string; code?: string };
    if (err.constraint === "order_feedback_delivered_only") return apiError(409, "not_delivered", "Buyurtma hali yetkazilmagan");
    if (err.constraint === "order_feedback_order_match" || err.code === "42501") return apiError(404, "not_found", "Buyurtma topilmadi");
    throw e;
  }
}
