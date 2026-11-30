import Link from "next/link";
import { requireInternal } from "@/lib/auth/server";
import { orderFormData } from "@/lib/services/orders";
import { t } from "@/i18n";
import NewOrderForm from "./NewOrderForm";
import { getSiteSettings } from "@/lib/services/landing";

export const dynamic = "force-dynamic";
export default async function NewOrderPage() {
  const s = await requireInternal("orders.manage");
  const { orgs, books } = await orderFormData({ zone: "internal", userId: s.userId });
  return (
    <>
      <p className="small"><Link href="/internal/orders">← {t("orders.back")}</Link></p>
      <div className="page-head"><div><h1>{t("orders.newTitle")}</h1><div className="muted small">{t("orders.newNote")}</div></div></div>
      <NewOrderForm orgs={orgs} books={books} creditPct={(await getSiteSettings({ zone: "internal", userId: s.userId })).creditMarkupPct} />
    </>
  );
}
