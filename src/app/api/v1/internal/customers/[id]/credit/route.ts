import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { creditInput, CreditError, setCreditLimit } from "@/lib/services/creditLimit";

/** 047 (PO 30.11.2026): a customer's debt limit — those who manage prices (like the discount, 044). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "prices.manage");
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Mijoz topilmadi");
  const parsed = await readJson(req, creditInput);
  if ("error" in parsed) return parsed.error;
  try {
    await setCreditLimit({ zone: "internal", userId: g.session.userId }, id, parsed.data.limit);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof CreditError) return apiError(404, e.code, e.message);
    throw e;
  }
}
