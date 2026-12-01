import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { internalApi, readJson } from "@/lib/http";
import { saveStatementSettings } from "@/lib/services/monthlyStatements";

/** 061 (PO 02.12.2026): switch the monthly customer summaries on or off. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "messages.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, z.object({ isEnabled: z.boolean() }));
  if ("error" in parsed) return parsed.error;
  await saveStatementSettings({ zone: "internal", userId: g.session.userId }, parsed.data.isEnabled);
  return NextResponse.json({ ok: true });
}
