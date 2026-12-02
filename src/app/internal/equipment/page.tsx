import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { costCategories, listEquipment } from "@/lib/services/equipment";
import { todayYmd } from "@/lib/services/finance";
import { t } from "@/i18n";
import EquipmentView from "./EquipmentView";

export const dynamic = "force-dynamic";
/** 067 (PO 02.12.2026): «Uskunalar» — services on time, breakdowns and repairs, the history of each machine. */
export default async function EquipmentPage() {
  const s = await requireInternal("production.view");
  const ctx = { zone: "internal" as const, userId: s.userId };
  const today = todayYmd();
  const canManage = hasPermission(s, "production.manage");
  const canFinance = canManage && hasPermission(s, "finance.manage");
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="printer" size={26} />{t("eq.title")}</h1><div className="muted small">{t("eq.subtitle")}</div></div></div>
      <EquipmentView machines={await listEquipment(ctx, today)} canManage={canManage} canFinance={canFinance} categories={canFinance ? await costCategories(ctx) : []} today={today} />
    </>
  );
}
