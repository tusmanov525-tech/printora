import WarehousePanel from "./WarehousePanel";
import WarehouseTabs from "./WarehouseTabs";
import DebtsPanel from "./DebtsPanel";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getSupplierDebts, getWarehouse } from "@/lib/services/warehouse";
import { todayYmd } from "@/lib/services/finance";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 18.11.2026 (023, 024): «Ombor» — Mahsulotlar, Tayyor kitoblar, Mahsulotdan qarzlar (debts to suppliers). */
export default async function WarehousePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const s = await requireInternal("warehouse.view");
  const tab = (await searchParams).tab;
  const ctx = { zone: "internal" as const, userId: s.userId };
  const canManage = hasPermission(s, "warehouse.manage"), canFinance = hasPermission(s, "finance.manage");
  const head = <div className="page-head"><h1 className="staff-h1"><Icon name="box" size={26} />{t("wh.title")}</h1></div>;
  if (tab === "debts") {
    const d = await getSupplierDebts(ctx);
    return <>{head}<WarehouseTabs tab="debts" low={d.lowCount} debtTiyin={d.debtTotalTiyin} />
      <DebtsPanel data={d} canManage={canManage} canFinance={canFinance} today={todayYmd()} /></>;
  }
  const data = await getWarehouse(ctx, tab === "books" ? "BOOK" : "MATERIAL");
  return <>{head}<WarehouseTabs tab={tab === "books" ? "books" : "materials"} low={data.lowCount} debtTiyin={data.debtTotalTiyin} />
    <WarehousePanel data={data} canManage={canManage} canFinance={canFinance} today={todayYmd()} /></>;
}
