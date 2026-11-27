import PayrollPanel from "./PayrollPanel";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getPayroll } from "@/lib/services/payroll";
import { financeRange, todayYmd } from "@/lib/services/finance";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 25.11.2026 (030): «Ish haqi» — the owner's rates (A4 / A5), what each person earned and is owed, paying it. */
export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const s = await requireInternal("payroll.view");
  const data = await getPayroll({ zone: "internal", userId: s.userId }, financeRange(await searchParams));
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="wallet" size={26} />{t("pay.title")}</h1><div className="muted small">{t("pay.subtitle")}</div></div></div>
      <PayrollPanel data={data} canManage={hasPermission(s, "payroll.manage")} canPay={hasPermission(s, "payroll.manage") && hasPermission(s, "finance.manage")}
        canDelete={hasPermission(s, "payroll.delete")} canVoidPay={hasPermission(s, "payroll.delete") && hasPermission(s, "finance.manage")} today={todayYmd()} />
    </>
  );
}
