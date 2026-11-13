import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, workspaceApi } from "@/lib/http";
import { createLinkCode, telegramConfigured, unlink } from "@/lib/services/telegram";

/** D-60: the customer links (POST) or unlinks (DELETE) a Telegram chat for its active organisation. */
export async function POST(req: NextRequest) {
  const g = await workspaceApi(req);
  if ("error" in g) return g.error;
  if (!telegramConfigured()) return apiError(503, "telegram_off", "Telegram bot hali sozlanmagan");
  const s = g.session;
  return NextResponse.json({ ok: true, ...(await createLinkCode({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId })) });
}
export async function DELETE(req: NextRequest) {
  const g = await workspaceApi(req);
  if ("error" in g) return g.error;
  const s = g.session;
  await unlink({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId });
  return NextResponse.json({ ok: true });
}
