import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { getSiteSettings } from "@/lib/services/landing";
import { t } from "@/i18n";
import SiteForm from "./SiteForm";

export const dynamic = "force-dynamic";
/** 038 (PO 27.11.2026): «Landing page'ni owner sahifasidan boshqara oladi-a?» — yes, here (the Owner only). */
export default async function SitePage() {
  const s = await requireInternal("staff.manage");
  const d = await getSiteSettings({ zone: "internal", userId: s.userId });
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="home" size={26} />{t("site.title")}</h1><div className="muted small">{t("site.subtitle")}</div></div>
        <a className="btn secondary" href="/?preview=1" target="_blank" rel="noopener">{t("site.open")}</a></div>
      <SiteForm s={d} />
    </>
  );
}
