import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, internalApi, readJson } from "@/lib/http";
import { brandInput, setBrand } from "@/lib/services/brands";

/** 063 (PO 02.12.2026): put a customer (branch) under a brand, or take it out — those who register customers. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "customers.register");
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Mijoz topilmadi");
  const parsed = await readJson(req, brandInput);
  if ("error" in parsed) return parsed.error;
  try {
    await setBrand({ zone: "internal", userId: g.session.userId }, id, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(422, "invalid", (e as Error).message);
  }
}
