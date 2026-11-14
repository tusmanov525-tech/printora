import { requireInternal } from "@/lib/auth/server";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** A staff member whose position has no rights yet (018). */
export default async function NoAccessPage() {
  const s = await requireInternal();
  return (
    <div className="card" style={{ maxWidth: 560 }}>
      <h1>{t("staff.noAccessTitle")}</h1>
      <p className="muted" style={{ marginBottom: 0 }}>{t("staff.noAccessText", { position: s.positionName ?? "—" })}</p>
    </div>
  );
}
