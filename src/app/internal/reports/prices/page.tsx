import Link from "next/link";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { priceCheck } from "@/lib/services/bookCost";
import { t } from "@/i18n";
import PriceRows from "./PriceRows";
import BulkPrice from "./BulkPrice";
import { listPriceChanges } from "@/lib/services/priceChanges";
import { telegramConfigured } from "@/lib/services/telegram";

export const dynamic = "force-dynamic";
/** PO 30.11.2026: «Narxlarni tekshirish» — books with a thin margin or a loss at today's costs, with a suggested price. */
export default async function PriceCheckPage() {
  const s = await requireInternal("reports.view");
  const r = await priceCheck({ zone: "internal", userId: s.userId });
  const n = (l: string) => r.rows.filter((x) => x.level === l).length;
  return (
    <>
      <p className="small back-link"><Link href="/internal/reports">← {t("month.back")}</Link></p>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="calc" size={26} />{t("pc.title")}</h1><div className="muted small">{t("pc.subtitle")}</div></div></div>
      <section className="kpis kpis-4">
        <div className="kpi"><span className="kpi-label">{t("pc.kLoss")}</span><span className={`kpi-value${n("LOSS") ? " owed" : ""}`}>{n("LOSS")}</span></div>
        <div className="kpi"><span className="kpi-label">{t("pc.kLow", { p: r.minMarginPct })}</span><span className={`kpi-value${n("LOW") ? " warn" : ""}`}>{n("LOW")}</span></div>
        <div className="kpi"><span className="kpi-label">{t("pc.kOk")}</span><span className="kpi-value">{n("OK")}</span></div>
        <div className="kpi"><span className="kpi-label">{t("pc.kUnknown")}</span><span className="kpi-value">{n("UNKNOWN")}</span>{n("UNKNOWN") > 0 && <Link className="small" href="/internal/books">{t("profit.toBooks")}</Link>}</div>
      </section>
      {/* 068 (PO 02.12.2026): many prices at once */}
      <BulkPrice rows={r.rows} changes={await listPriceChanges({ zone: "internal", userId: s.userId })} minMarginPct={r.minMarginPct} canEdit={hasPermission(s, "prices.manage")} telegram={telegramConfigured()} />
      <PriceRows rows={r.rows} minMarginPct={r.minMarginPct} canEdit={hasPermission(s, "prices.manage")} />
      <p className="small muted">{t("pc.rule")}</p>
    </>
  );
}
