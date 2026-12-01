import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { announceBook, announceInput } from "@/lib/services/bookAnnounce";

/** 062 (PO 02.12.2026): tell the customers about a new book (the messages right). */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "messages.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, announceInput);
  if ("error" in parsed) return parsed.error;
  try {
    return NextResponse.json({ ok: true, ...(await announceBook({ zone: "internal", userId: g.session.userId }, parsed.data)) });
  } catch (e) {
    return apiError(422, "invalid", (e as Error).message);
  }
}
