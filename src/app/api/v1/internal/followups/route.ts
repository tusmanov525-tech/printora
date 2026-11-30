import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { internalApi, readJson } from "@/lib/http";
import { addFollowup, followupInput } from "@/lib/services/quietCustomers";

/** 049 (PO 30.11.2026): «Qo‘ng‘iroq qilindi» — what a quiet customer said. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "customers.view");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, followupInput);
  if ("error" in parsed) return parsed.error;
  await addFollowup({ zone: "internal", userId: g.session.userId }, parsed.data);
  return NextResponse.json({ ok: true });
}
