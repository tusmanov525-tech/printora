import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { internalApi, readJson } from "@/lib/http";
import { sendPayslips } from "@/lib/services/payslips";

/** PO 1.12.2026: send the payslips of a month again (all, or one person) — the payroll right. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "payroll.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), userId: z.string().uuid().optional() }));
  if ("error" in parsed) return parsed.error;
  return NextResponse.json({ ok: true, ...(await sendPayslips({ zone: "internal", userId: g.session.userId }, parsed.data.month, parsed.data.userId)) });
}
