import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { internalApi, readJson } from "@/lib/http";
import { saveTermSettings, termSettingsInput } from "@/lib/services/termReminders";

/** 053 (PO 30.11.2026): «Chorak oldidan eslatma» — on/off, the term days, how many days before. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "messages.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, termSettingsInput);
  if ("error" in parsed) return parsed.error;
  await saveTermSettings({ zone: "internal", userId: g.session.userId }, parsed.data);
  return NextResponse.json({ ok: true });
}
