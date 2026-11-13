import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, readJson, workspaceApi } from "@/lib/http";
import { orderInput, OrderError, placeOrder } from "@/lib/services/orders";
import { notifyOrder } from "@/lib/services/telegram";

/** Customer places an order for its active organisation. */
export async function POST(req: NextRequest) {
  const g = await workspaceApi(req);
  if ("error" in g) return g.error;
  const parsed = await readJson(req, orderInput);
  if ("error" in parsed) return parsed.error;
  const s = g.session;
  try {
    const r = await placeOrder({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId }, s.activeOrgId, parsed.data);
    await notifyOrder({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId }, r.id, { type: "created" }); // D-60: tell PRINTORA staff (best effort)
    return NextResponse.json({ ok: true, ...r }, { status: 201 });
  } catch (e) {
    if (e instanceof OrderError) return apiError(409, e.code, e.message);
    throw e;
  }
}
