import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJson, workspaceApi } from "@/lib/http";
import { acceptContract } from "@/lib/services/contracts";

const input = z.object({ action: z.literal("accept"), id: z.string().uuid(), agree: z.literal(true, { errorMap: () => ({ message: "«Roziman» belgisini qo‘ying" }) }) });

/** 071 (PO 04.12.2026): the customer accepts PRINTORA's contract in the cabinet. */
export async function POST(req: NextRequest) {
  const g = await workspaceApi(req);
  if ("error" in g) return g.error;
  const parsed = await readJson(req, input);
  if ("error" in parsed) return parsed.error;
  const r = await acceptContract({ zone: "workspace", userId: g.session.userId, orgId: g.session.activeOrgId }, parsed.data.id);
  if (r === "ok" || r === "already") return NextResponse.json({ ok: true });
  return apiError(r === "cancelled" ? 409 : 404, r, r === "cancelled" ? "Bu shartnoma bekor qilingan" : "Shartnoma topilmadi");
}
