import WarehousePanel from "./WarehousePanel";
import WarehouseTabs from "./WarehouseTabs";
import DebtsPanel from "./DebtsPanel";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getSupplierDebts, getWarehouse } from "@/lib/services/warehouse";
import { usageCheck } from "@/lib/services/bookCost";
import { financeRange } from "@/lib/services/finance";
import { monthEnd, monthName } from "@/lib/services/salesReport";
import UsageCheckPanel from "./UsageCheckPanel";
import { todayYmd } from "@/lib/services/finance";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 18.11.2026 (023, 024): «Ombor» — Mahsulotlar, Tayyor kitoblar, Mahsulotdan qarzlar (debts to suppliers). */
export default async function WarehousePage({ searchParams }: { searchParams: Promise<{ tab?: string; from?: string; to?: string }> }) {
  const s = await requireInternal("warehouse.view");
  const sp = await searchParams;
  const tab = sp.tab;
  const ctx = { zone: "internal" as const, userId: s.userId };
  const canManage = hasPermission(s, "warehouse.manage"), canFinance = hasPermission(s, "finance.manage");
  const head = <div className="page-head"><h1 className="staff-h1"><Icon name="box" size={26} />{t("wh.title")}</h1></div>;
  if (tab === "check") {
    // PO 19.11.2026: monthly check — this month by default; quick links for the last 6 months
    const today = todayYmd();
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 1));
      const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, from = `${y}-${String(m).padStart(2, "0")}-01`, end = monthEnd(y, m);
      return { label: `${monthName(m)} ${y}`, from, to: end > today ? today : end };
    });
    const [w, c] = await Promise.all([getSupplierDebts(ctx), usageCheck(ctx, financeRange(sp))]);
    return <>{head}<WarehouseTabs tab="check" low={w.lowCount} debtTiyin={w.debtTotalTiyin} />
      <UsageCheckPanel data={c} canManage={canManage} today={today} months={months} /></>;
  }
  if (tab === "debts") {
    const d = await getSupplierDebts(ctx);
    return <>{head}<WarehouseTabs tab="debts" low={d.lowCount} debtTiyin={d.debtTotalTiyin} />
      <DebtsPanel data={d} canManage={canManage} canDelete={hasPermission(s, "warehouse.delete")} canFinance={canFinance} today={todayYmd()} /></>;
  }
  const data = await getWarehouse(ctx, tab === "books" ? "BOOK" : "MATERIAL");
  return <>{head}<WarehouseTabs tab={tab === "books" ? "books" : "materials"} low={data.lowCount} debtTiyin={data.debtTotalTiyin} />
    <WarehousePanel data={data} canManage={canManage} canDelete={hasPermission(s, "warehouse.delete")} canFinance={canFinance} today={todayYmd()} /></>;
}
