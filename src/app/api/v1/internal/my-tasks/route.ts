import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { applyPayrollAction, PayrollError } from "@/lib/services/payroll";

const schema = z.object({ action: z.enum(["taskDone", "taskUndo"]), taskId: z.string().regex(/^\d{1,18}$/) });

/** 031 (PO 25.11.2026): any staff member says «Bajardim» (or takes it back) on work given to them — only their own. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, null);
  if ("error" in g) return g.error;
  const parsed = await readJson(req, schema);
  if ("error" in parsed) return parsed.error;
  try {
    await applyPayrollAction({ zone: "internal", userId: g.session.userId }, parsed.data, { production: false, payroll: false, finance: false });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PayrollError) return apiError(e.code === "forbidden" ? 403 : e.code === "not_found" ? 404 : 422, e.code, e.message);
    throw e;
  }
}
