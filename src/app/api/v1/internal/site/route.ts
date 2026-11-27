import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { internalApi, readJson } from "@/lib/http";
import { saveSiteSettings, siteInput } from "@/lib/services/landing";

/** 038 (PO 27.11.2026): the Owner edits the landing page — contacts, the big title and text, prices shown or not. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "staff.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, siteInput);
  if ("error" in parsed) return parsed.error;
  await saveSiteSettings({ zone: "internal", userId: g.session.userId }, parsed.data);
  return NextResponse.json({ ok: true });
}
