import WarehousePanel from "./WarehousePanel";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getWarehouse } from "@/lib/services/warehouse";
import { todayYmd } from "@/lib/services/finance";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 18.11.2026 (023): «Ombor» — Mahsulotlar (materials) and Tayyor kitoblar (finished books). */
export default async function WarehousePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const s = await requireInternal("warehouse.view");
  const kind = (await searchParams).tab === "books" ? "BOOK" : "MATERIAL";
  const data = await getWarehouse({ zone: "internal", userId: s.userId }, kind);
  return (
    <>
      <div className="page-head"><h1 className="staff-h1"><Icon name="box" size={26} />{t("wh.title")}</h1></div>
      <WarehousePanel data={data} canManage={hasPermission(s, "warehouse.manage")} canFinance={hasPermission(s, "finance.manage")} today={todayYmd()} />
    </>
  );
}
