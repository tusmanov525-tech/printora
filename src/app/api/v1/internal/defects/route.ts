import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { defectInput, DefectError, defectVoidInput, recordDefect, voidDefect } from "@/lib/services/defects";

/** 051 (PO 30.11.2026): «Brak» — write it (production), or void a wrong record (the delete right). */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, ["production.manage", "orders.manage"]);
  if ("error" in g) return g.error;
  const parsed = await readJson(req, z.union([defectVoidInput.extend({ action: z.literal("void") }), defectInput.extend({ action: z.literal("add") })]));
  if ("error" in parsed) return parsed.error;
  const ctx = { zone: "internal" as const, userId: g.session.userId };
  try {
    if (parsed.data.action === "void") {
      if (!hasPermission(g.session, "orders.delete")) return apiError(403, "forbidden", "Brakni bekor qilishga ruxsat yo‘q");
      await voidDefect(ctx, parsed.data);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ ok: true, ...(await recordDefect(ctx, parsed.data)) });
  } catch (e) {
    if (e instanceof DefectError) return apiError(e.code === "not_found" ? 404 : 422, e.code, e.message);
    throw e;
  }
}
