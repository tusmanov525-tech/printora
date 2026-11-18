import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { applyPaperAction, paperAction, PaperError } from "@/lib/services/paper";

/** PO 19.11.2026 (026): paper types and their surcharge — part of the prices. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "prices.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, paperAction);
  if ("error" in parsed) return parsed.error;
  try {
    await applyPaperAction({ zone: "internal", userId: g.session.userId }, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PaperError) return apiError(e.code === "forbidden" ? 403 : e.code === "not_found" ? 404 : e.code === "invalid" ? 422 : 409, e.code, e.message);
    throw e;
  }
}
