import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi } from "@/lib/http";
import { createLinkCode, telegramConfigured, unlink } from "@/lib/services/telegram";

/** D-60: a PRINTORA staff member links (POST) or unlinks (DELETE) a Telegram chat for staff notifications. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "orders.manage");
  if ("error" in g) return g.error;
  if (!telegramConfigured()) return apiError(503, "telegram_off", "Telegram bot hali sozlanmagan");
  return NextResponse.json({ ok: true, ...(await createLinkCode({ zone: "internal", userId: g.session.userId })) });
}
export async function DELETE(req: NextRequest) {
  const g = await internalApi(req, "orders.manage");
  if ("error" in g) return g.error;
  await unlink({ zone: "internal", userId: g.session.userId });
  return NextResponse.json({ ok: true });
}
