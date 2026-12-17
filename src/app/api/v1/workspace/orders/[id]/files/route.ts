import type { NextRequest } from "next/server";
import { workspaceApi } from "@/lib/http";
import { handleUpload } from "@/lib/uploadRoute";

/** 074 (PO 17.12.2026): the customer uploads the PDF of its own «Yangi» / «Tasdiqlandi» order. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await workspaceApi(req);
  if ("error" in g) return g.error;
  const { id } = await params;
  return handleUpload(req, { zone: "workspace", userId: g.session.userId, orgId: g.session.activeOrgId }, id);
}
