import StaffPanel from "./StaffPanel";
import { requireInternal } from "@/lib/auth/server";
import { getStaffAdmin } from "@/lib/services/staff";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 14.11.2026: staff and positions — the Owner only. */
export default async function StaffPage() {
  const s = await requireInternal("staff.manage");
  const { positions, staff } = await getStaffAdmin({ zone: "internal", userId: s.userId });
  return (
    <>
      <div className="page-head"><div><h1>{t("staff.title")}</h1><div className="muted small">{t("staff.subtitle")}</div></div></div>
      <StaffPanel positions={positions} staff={staff} />
    </>
  );
}
