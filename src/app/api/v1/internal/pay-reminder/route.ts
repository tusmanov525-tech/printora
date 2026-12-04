import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { internalApi, readJson } from "@/lib/http";
import { optoutInput, payReminderInput, savePayReminder, setOptout } from "@/lib/services/payReminders";

const input = z.union([payReminderInput.extend({ action: z.literal("settings") }), optoutInput.extend({ action: z.literal("optout") })]);

/** 072 (PO 04.12.2026): «To‘lov eslatmasi» — the settings, and a customer left out or back in. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "messages.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, input);
  if ("error" in parsed) return parsed.error;
  const ctx = { zone: "internal" as const, userId: g.session.userId };
  if (parsed.data.action === "settings") await savePayReminder(ctx, parsed.data);
  else await setOptout(ctx, parsed.data);
  return NextResponse.json({ ok: true });
}
