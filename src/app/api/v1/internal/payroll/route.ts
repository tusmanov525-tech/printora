import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { hasPermission } from "@/lib/auth/permissions";
import { applyPayrollAction, payrollAction, PayrollError } from "@/lib/services/payroll";

/** PO 25.11.2026 (030): production stages done by whom, pay rates, salary payments. */
export async function POST(req: NextRequest) {
  const g = await internalApi(req, ["production.assign", "production.unassign", "payroll.manage", "payroll.delete"]);
  if ("error" in g) return g.error;
  const parsed = await readJson(req, payrollAction);
  if ("error" in parsed) return parsed.error;
  try {
    await applyPayrollAction({ zone: "internal", userId: g.session.userId }, parsed.data, {
      production: hasPermission(g.session, "production.assign"), payroll: hasPermission(g.session, "payroll.manage"), finance: hasPermission(g.session, "finance.manage"),
      unassign: hasPermission(g.session, "production.unassign"), payrollDelete: hasPermission(g.session, "payroll.delete"),
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PayrollError) return apiError(e.code === "forbidden" ? 403 : e.code === "not_found" ? 404 : e.code === "exists" ? 409 : 422, e.code, e.message);
    throw e;
  }
}
