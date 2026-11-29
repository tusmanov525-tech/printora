import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { decideSignup, signupDecision, SignupError } from "@/lib/services/signup";
import { PhoneTakenError, PrefixTakenError, TestDataMixError } from "@/lib/services/customers";

/** 040: approve (creates the customer) or reject a sign-up request — those who may register customers. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, "customers.register");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, signupDecision);
  if ("error" in parsed) return parsed.error;
  try {
    return NextResponse.json({ ok: true, ...(await decideSignup({ zone: "internal", userId: g.session.userId }, parsed.data)) });
  } catch (e) {
    if (e instanceof SignupError) return apiError(e.code === "not_found" ? 404 : 409, e.code, e.message);
    if (e instanceof PrefixTakenError) return apiError(409, "prefix_taken", e.message, { orderPrefix: [e.message] });
    if (e instanceof PhoneTakenError || e instanceof TestDataMixError) return apiError(409, "phone_taken", e.message);
    throw e;
  }
}
