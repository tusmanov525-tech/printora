import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJson, workspaceApi } from "@/lib/http";
import { confirmReceipt, OrderError, receiptInput } from "@/lib/services/orders";
import { notifyOrder } from "@/lib/services/telegram";

/** PO 13.11.2026: the customer confirms that the books of a READY order arrived. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await workspaceApi(req);
  if ("error" in g) return g.error;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return apiError(404, "not_found", "Buyurtma topilmadi");
  const parsed = await readJson(req, receiptInput);
  if ("error" in parsed) return parsed.error;
  const s = g.session;
  try {
    const r = await confirmReceipt({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId }, id, parsed.data);
    await notifyOrder({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId }, id, { type: "received", name: parsed.data.name }); // D-60: tell PRINTORA staff (best effort)
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof OrderError) return apiError(e.code === "not_found" ? 404 : 409, e.code, e.message);
    throw e;
  }
}
