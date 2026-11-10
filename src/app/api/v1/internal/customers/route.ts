import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { customerInput, PhoneTakenError, PrefixTakenError, registerCustomer, TestDataMixError } from "@/lib/services/customers";

/** D-64: only PLATFORM OWNER / PRINTORA ADMIN with customers.register. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "customers.register");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, customerInput);
  if ("error" in parsed) return parsed.error;
  try {
    const id = await registerCustomer({ zone: "internal", userId: g.session.userId }, parsed.data);
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (e) {
    if (e instanceof PhoneTakenError) return apiError(409, "phone_taken", e.message, { ownerPhone: [e.message] });
    if (e instanceof PrefixTakenError) return apiError(409, "prefix_taken", e.message, { orderPrefix: [e.message] });
    if (e instanceof TestDataMixError) return apiError(409, "test_data_mix", e.message, { ownerPhone: [e.message] });
    throw e;
  }
}
