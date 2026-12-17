import type { NextRequest } from "next/server";
import { internalApi } from "@/lib/http";
import { handleUpload } from "@/lib/uploadRoute";

/** 074 (PO 17.12.2026): PRINTORA uploads a PDF for a customer's order (e.g. the file came by e-mail or on a flash drive). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await internalApi(req, "orders.manage");
  if ("error" in g) return g.error;
  const { id } = await params;
  return handleUpload(req, { zone: "internal", userId: g.session.userId }, id);
}
