import Link from "next/link";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { purchasePlan, RESERVE_DAYS, URGENT_DAYS, USE_DAYS } from "@/lib/services/purchasePlan";
import { todayYmd } from "@/lib/services/finance";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import { hasPermission } from "@/lib/auth/permissions";
import { getWarehouse } from "@/lib/services/warehouse";
import OrderForm from "./OrderForm";

export const dynamic = "force-dynamic";
const num = (x: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(x).replace(/\u00a0/g, " ");
/** PO 30.11.2026: «Xarid rejasi» — what to buy before the queue runs the warehouse dry. */
export default async function PurchasePlanPage() {
  const s = await requireInternal("warehouse.view");
  const rows = await purchasePlan({ zone: "internal", userId: s.userId }, todayYmd());
  const toBuy = rows.filter((r) => r.buy > 0);
  const total = toBuy.reduce((a, r) => a + (r.buyCostTiyin ?? 0), 0);
  const n = (l: string) => rows.filter((r) => r.level === l).length;
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="box" size={26} />{t("plan.title")}</h1>
        <div className="muted small">{t("plan.subtitle", { d: USE_DAYS, r: RESERVE_DAYS })}</div></div>
        <span className="status-buttons"><Link className="btn secondary" href="/internal/purchase-orders">{t("po.nav")}</Link>
          <Link className="btn secondary" href="/internal/warehouse">{t("plan.toWarehouse")}</Link></span></div>
      <section className="kpis kpis-4">
        <div className="kpi"><span className="kpi-label">{t("plan.kUrgent", { n: URGENT_DAYS })}</span><span className={`kpi-value${n("URGENT") ? " owed" : ""}`}>{n("URGENT")}</span></div>
        <div className="kpi"><span className="kpi-label">{t("plan.kSoon", { n: RESERVE_DAYS })}</span><span className={`kpi-value${n("SOON") ? " warn" : ""}`}>{n("SOON")}</span></div>
        <div className="kpi"><span className="kpi-label">{t("plan.kBuy")}</span><span className="kpi-value">{toBuy.length}</span></div>
        <div className="kpi"><span className="kpi-label">{t("plan.kCost")}</span><span className="kpi-value sm">{formatUZS(total)}</span></div>
      </section>
      {/* 058 (PO 30.11.2026): an order to a supplier from the plan */}
      {hasPermission(s, "warehouse.manage") && rows.length > 0 && (
        <OrderForm rows={rows.map((r) => ({ itemId: r.itemId, name: r.name, unit: r.unit, buy: r.buy, lastPriceTiyin: r.lastPriceTiyin, supplierId: r.supplierId }))}
          suppliers={(await getWarehouse({ zone: "internal", userId: s.userId }, "MATERIAL")).suppliers.filter((x) => x.isActive).map((x) => ({ id: x.id, name: x.name }))} />
      )}
      {rows.length === 0 ? <div className="card muted">{t("plan.empty")}</div> : (
        <div className="table-wrap card"><table className="stack stack-title plan-table">
          <thead><tr><th>{t("plan.item")}</th><th className="num">{t("plan.stock")}</th><th className="num">{t("plan.queued")}</th><th className="num">{t("plan.perDay")}</th><th>{t("plan.lasts")}</th><th>{t("plan.buy")}</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.itemId} className={`plan-${r.level.toLowerCase()}`}>
              <td data-label={t("plan.item")}><strong>{r.name}</strong>{r.supplier && <div className="small muted">{t("plan.supplier", { s: r.supplier })}</div>}</td>
              <td data-label={t("plan.stock")} className="num">{num(r.stock)} {r.unit}</td>
              <td data-label={t("plan.queued")} className="num">{r.queued ? `${num(r.queued)} ${r.unit}` : "—"}{r.ordered > 0 && <div className="small ok-text">{t("po.orderedN", { n: num(r.ordered), unit: r.unit })}</div>}</td>
              <td data-label={t("plan.perDay")} className="num">{r.perDay ? `${num(r.perDay)} ${r.unit}` : "—"}</td>
              <td data-label={t("plan.lasts")}><span className={`plan-badge ${r.level.toLowerCase()}`}>{r.daysLeft == null ? t(`plan.level.${r.level}`) : r.daysLeft > 365 ? t("plan.year") : t("plan.days", { n: num(Math.round(r.daysLeft)) })}</span></td>
              <td data-label={t("plan.buy")}>{r.buy > 0 ? <><strong>{num(r.buy)} {r.unit}</strong>{r.buyCostTiyin != null && <div className="small muted">≈ {formatUZS(r.buyCostTiyin)} ({formatUZS(r.lastPriceTiyin!)} / {r.unit})</div>}</> : <span className="small ok-text">✓</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <p className="small muted">{t("plan.rule", { d: USE_DAYS, r: RESERVE_DAYS })}</p>
    </>
  );
}
