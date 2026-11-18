import FinancePanel from "./FinancePanel";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { financeRange, getFinance, todayYmd } from "@/lib/services/finance";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 18.11.2026 (022): «Moliya» — Kassa, Kirim, Chiqim. */
export default async function FinancePage({ searchParams }: { searchParams: Promise<{ tab?: string; from?: string; to?: string }> }) {
  const s = await requireInternal("finance.view");
  const sp = await searchParams;
  const tab = sp.tab === "income" || sp.tab === "expense" ? sp.tab : "cash";
  const data = await getFinance({ zone: "internal", userId: s.userId }, financeRange(sp));
  return (
    <>
      <div className="page-head"><h1 className="staff-h1"><Icon name="wallet" size={26} />{t("fin.title")}</h1></div>
      <FinancePanel data={data} tab={tab} canManage={hasPermission(s, "finance.manage")} today={todayYmd()} />
    </>
  );
}
