import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { autoInput, manualInput, saveAutoMessage, sendManual } from "@/lib/services/messages";
import { telegramConfigured } from "@/lib/services/telegram";

const action = z.union([
  z.object({ action: z.literal("send") }).and(manualInput),
  z.object({ action: z.literal("saveAuto") }).and(autoInput),
]);

/** PO 14.11.2026: PRINTORA staff send a message to all customers now, or change an automatic message. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "customers.register");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, action);
  if ("error" in parsed) return parsed.error;
  const ctx = { zone: "internal" as const, userId: g.session.userId };
  const a = parsed.data;
  if (a.action === "send") {
    if (!telegramConfigured()) return apiError(503, "telegram_off", "Telegram bot hali sozlanmagan");
    return NextResponse.json({ ok: true, ...(await sendManual(ctx, a.body)) });
  }
  await saveAutoMessage(ctx, a);
  return NextResponse.json({ ok: true });
}
