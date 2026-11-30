import Link from "next/link";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { productionSpeed } from "@/lib/services/productionSpeed";
import { monthLabel } from "@/lib/services/monthSummary";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** 060 (PO 1.12.2026): «Ishlab chiqarish tezligi» */
export default async function SpeedPage() {
  const s = await requireInternal("reports.view");
  const r = await productionSpeed({ zone: "internal", userId: s.userId });
  const days = (x: number | null) => (x == null ? "—" : t("speed.days", { n: x }));
  const cur = r.months[0];
  return (
    <>
      <p className="small back-link"><Link href="/internal/reports">← {t("month.back")}</Link></p>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="printer" size={26} />{t("speed.title")}</h1><div className="muted small">{t("speed.subtitle")}</div></div></div>
      <section className="kpis kpis-4">
        <div className="kpi"><span className="kpi-label">{t("speed.kTotal")}</span><span className="kpi-value sm">{days(cur?.total ?? null)}</span></div>
        <div className="kpi"><span className="kpi-label">{t("speed.kPace")}</span><span className="kpi-value sm">{t("speed.perDay", { n: r.perDay })}</span></div>
        <div className="kpi"><span className="kpi-label">{t("speed.kQueue")}</span><span className="kpi-value sm">{t("speed.copies", { n: r.queueCopies })}</span>
          {r.perDay > 0 && <span className="small muted">{t("speed.queueDays", { n: Math.ceil(r.queueCopies / r.perDay) })}</span>}</div>
        <div className="kpi"><span className="kpi-label">{t("speed.kOnTime")}</span><span className="kpi-value sm">{cur?.onTime != null ? `${cur.onTime}%` : "—"}</span></div>
      </section>
      {r.months.length === 0 ? <div className="card muted">{t("speed.empty")}</div> : (
        <div className="table-wrap card"><table className="stack stack-title">
          <thead><tr><th>{t("speed.month")}</th><th className="num">{t("speed.orders")}</th><th className="num">{t("speed.toConfirm")}</th><th className="num">{t("speed.toPrint")}</th>
            <th className="num">{t("speed.printing")}</th><th className="num">{t("speed.total")}</th><th className="num">{t("speed.onTime")}</th></tr></thead>
          <tbody>{r.months.map((m) => (
            <tr key={m.month}><td data-label={t("speed.month")}><strong>{monthLabel(m.month)}</strong></td><td data-label={t("speed.orders")} className="num">{m.orders}</td>
              <td data-label={t("speed.toConfirm")} className="num">{days(m.toConfirm)}</td><td data-label={t("speed.toPrint")} className="num">{days(m.toPrint)}</td>
              <td data-label={t("speed.printing")} className="num">{days(m.printing)}</td><td data-label={t("speed.total")} className="num"><strong>{days(m.total)}</strong></td>
              <td data-label={t("speed.onTime")} className="num">{m.onTime != null ? `${m.onTime}%` : "—"}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      <p className="small muted">{t("speed.rule")}</p>
    </>
  );
}
