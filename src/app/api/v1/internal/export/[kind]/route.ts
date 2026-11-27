import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { loadSession, SESSION_COOKIE } from "@/lib/auth/session";
import { buildXlsx } from "@/lib/xlsx";
import { debtsSheets, financeSheets, ordersSheets, payrollSheets, reportsSheets } from "@/lib/services/exports";
import { financeRange } from "@/lib/services/finance";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/services/orders";
import { normalizeRange } from "@/lib/services/salesReport";
import { audit } from "@/lib/audit";
import { hasPermission } from "@/lib/auth/permissions";
import { withContext } from "@/lib/db";

const NAMES = { orders: "buyurtmalar", debts: "qarzlar", reports: "hisobotlar", finance: "moliya", payroll: "ish-haqi-vedomost" } as const;

/** PO 14.11.2026: "Excel'ga yuklash" — PRINTORA staff download orders, debts or reports as .xlsx (a plain link, so GET). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const s = await loadSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s?.internalRole) return new NextResponse("Ruxsat yo‘q", { status: 403 });
  const { kind } = await params;
  if (!(kind in NAMES)) return new NextResponse("Topilmadi", { status: 404 });
  // 018: the same right as the page the export belongs to
  const need = kind === "orders" ? "orders.view" : kind === "debts" ? "debts.view" : kind === "finance" ? "finance.view" : kind === "payroll" ? "payroll.view" : "reports.view";
  if (!hasPermission(s, need)) return new NextResponse("Ruxsat yo‘q", { status: 403 });
  const ctx = { zone: "internal" as const, userId: s.userId };
  const sp = req.nextUrl.searchParams;
  const status = (ORDER_STATUSES as readonly string[]).includes(sp.get("status") ?? "") ? (sp.get("status") as OrderStatus) : undefined;
  const sheets = kind === "orders" ? await ordersSheets(ctx, { status, q: (sp.get("q") ?? "").slice(0, 100) })
    : kind === "debts" ? await debtsSheets(ctx)
    : kind === "payroll" ? await payrollSheets(ctx, financeRange({ from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined }))
    : kind === "finance" ? await financeSheets(ctx, normalizeRange({ from: sp.get("from"), to: sp.get("to"), group: sp.get("group") }))
    : await reportsSheets(ctx, normalizeRange({ from: sp.get("from"), to: sp.get("to"), group: sp.get("group") }));
  // who downloaded what (D-15 audit): exports carry customer names and amounts
  await withContext(ctx, (db) => audit(db, { zone: "internal", actorUserId: s.userId, action: "export.xlsx", entity: "export", entityId: kind, details: { rows: sheets[0].rows.length } }));
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
  const body = buildXlsx(sheets);
  return new NextResponse(new Uint8Array(body), { headers: {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": `attachment; filename="printora-${NAMES[kind as keyof typeof NAMES]}-${day}.xlsx"`,
    "cache-control": "no-store",
  } });
}
