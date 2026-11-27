import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runNightlyBackup } from "@/lib/services/backup";

/** 034 (PO 27.11.2026): the nightly backup to the Owner's Telegram (03:00 Tashkent). Same key as the other scheduled job. */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new NextResponse(null, { status: 404 });
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return new NextResponse(null, { status: 401 });
  return NextResponse.json({ ok: true, backup: await runNightlyBackup() });
}
