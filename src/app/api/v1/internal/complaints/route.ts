import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { complaintInput, ComplaintError, createComplaint, decideComplaint, decisionInput } from "@/lib/services/complaints";

/** 056 (PO 30.11.2026): staff write a complaint for a customer, or decide one. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "orders.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, z.union([decisionInput, complaintInput.extend({ action: z.literal("create") })]));
  if ("error" in parsed) return parsed.error;
  const ctx = { zone: "internal" as const, userId: g.session.userId };
  // review 30.11.2026: paying back money into the advance is the payments right
  if (parsed.data.action === "compensate" && !hasPermission(g.session, "payments.manage")) return apiError(403, "forbidden", "Pul bilan qoplash uchun to‘lov huquqi kerak");
  try {
    if (parsed.data.action === "create") return NextResponse.json({ ok: true, ...(await createComplaint(ctx, parsed.data)) });
    await decideComplaint(ctx, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ComplaintError) return apiError(e.code === "not_found" ? 404 : 422, e.code, e.message);
    throw e;
  }
}
