import StaffPanel from "./StaffPanel";
import { requireInternal } from "@/lib/auth/server";
import { getStaffAdmin } from "@/lib/services/staff";
import { t } from "@/i18n";
import Icon from "@/components/Icon";

export const dynamic = "force-dynamic";
/** PO 14.11.2026: staff and positions — the Owner only. */
export default async function StaffPage() {
  const s = await requireInternal("staff.manage");
  const { positions, staff, archive } = await getStaffAdmin({ zone: "internal", userId: s.userId });
  return (
    <>
      <div className="page-head"><h1 className="staff-h1"><Icon name="users" size={26} />{t("staff.nav")}</h1></div>
      <StaffPanel positions={positions} staff={staff} archive={archive} />
    </>
  );
}
