import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { handleUpdate } from "@/lib/services/telegram";

/**
 * Telegram webhook (D-60). Accepted only with the secret header Telegram sends back (set with setWebhook,
 * scripts/telegram-webhook.mjs). Without TELEGRAM_WEBHOOK_SECRET configured the endpoint does not exist.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !process.env.TELEGRAM_BOT_TOKEN) return new NextResponse(null, { status: 404 });
  const got = Buffer.from(req.headers.get("x-telegram-bot-api-secret-token") ?? "");
  const want = Buffer.from(secret);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return new NextResponse(null, { status: 401 });
  try {
    await handleUpdate(await req.json());
  } catch (e) {
    console.warn("telegram webhook:", (e as Error).message);
  }
  return NextResponse.json({ ok: true }); // always 200, so Telegram does not resend
}
