import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { internalOrderInput, OrderError, placeOrder } from "@/lib/services/orders";

/** PRINTORA staff place an order on behalf of a customer (e.g. received by phone). */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "orders.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, internalOrderInput);
  if ("error" in parsed) return parsed.error;
  const { orgId, ...input } = parsed.data;
  try {
    const r = await placeOrder({ zone: "internal", userId: g.session.userId }, orgId, input);
    return NextResponse.json({ ok: true, ...r }, { status: 201 });
  } catch (e) {
    if (e instanceof OrderError) return apiError(409, e.code, e.message);
    throw e;
  }
}
