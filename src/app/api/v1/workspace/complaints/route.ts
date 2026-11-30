import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJson, workspaceApi } from "@/lib/http";
import { complaintInput, ComplaintError, createComplaint } from "@/lib/services/complaints";

/** 056 (PO 30.11.2026): the customer reports a problem with delivered books. */
export async function POST(req: NextRequest) {
  const g = await workspaceApi(req);
  if ("error" in g) return g.error;
  const parsed = await readJson(req, complaintInput.extend({ action: z.literal("create").optional() }));
  if ("error" in parsed) return parsed.error;
  try {
    return NextResponse.json({ ok: true, ...(await createComplaint({ zone: "workspace", userId: g.session.userId, orgId: g.session.activeOrgId! }, parsed.data)) });
  } catch (e) {
    if (e instanceof ComplaintError) return apiError(e.code === "not_found" ? 404 : 422, e.code, e.message);
    throw e;
  }
}
