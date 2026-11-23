import Link from "next/link";
import { BarChart, RankBars, StatusBreakdown } from "@/components/Charts";
import { requireInternal } from "@/lib/auth/server";
import { monthEnd, monthName, normalizeRange, periodLabel, salesReport, todayYmd, type Group } from "@/lib/services/salesReport";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import { DateField } from "@/components/DateField";

export const dynamic = "force-dynamic";
const qs = (from: string, to: string, group: Group) => `?from=${from}&to=${to}&group=${group}`;

/**
 * Sales reports with an interval (PO 14.11.2026): choose the dates; view by days, by months or by years;
 * quick links for each year and each month. All figures are computed from the database.
 */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; group?: string }> }) {
  const s = await requireInternal("reports.view");
  const sp = await searchParams;
  const range = normalizeRange(sp);
  const r = await salesReport({ zone: "internal", userId: s.userId }, range);
  const today = todayYmd();
  const year = Number(range.from.slice(0, 4));
  const thisYear = Number(today.slice(0, 4));
  const short = (key: string) => (key.length === 10 ? `${key.slice(8, 10)}.${key.slice(5, 7)}` : key.length === 7 ? `${monthName(Number(key.slice(5, 7))).slice(0, 3)} ${key.slice(2, 4)}` : key);
  const is = (from: string, to: string, group: Group) => range.from === from && range.to === to && range.group === group;
  const groups: Group[] = ["day", "month", "year"];
  const firstYear = Math.min(...r.years, thisYear);
  const rowsDesc = [...r.periods].filter((p) => p.orders || p.salesTiyin).reverse();
  const totalCopies = r.topBooks.reduce((a, b) => a + b.copies, 0);
  return (
    <>
      <div className="page-head"><div><h1>{t("admin.reports.title")}</h1><div className="muted small">{t("admin.reports.rule")}</div></div>
        <a className="btn secondary" href={`/api/v1/internal/export/reports${qs(range.from, range.to, range.group)}`}>{t("exportX.button")}</a></div>
      <p className="small muted data-note">{r.isTest ? t("admin.dash.testData") : t("admin.dash.realData")}</p>

      <section className="card report-filter">
        <form action="/internal/reports" className="report-form">
          <div className="field"><label htmlFor="rf-from">{t("rep.from")}</label><DateField id="rf-from" name="from" defaultValue={range.from} max={today} /></div>
          <div className="field"><label htmlFor="rf-to">{t("rep.to")}</label><DateField id="rf-to" name="to" defaultValue={range.to} max={today} /></div>
          <div className="field"><label htmlFor="rf-group">{t("rep.groupBy")}</label>
            <select id="rf-group" name="group" defaultValue={range.group}>{groups.map((g) => <option key={g} value={g}>{t(`rep.group.${g}`)}</option>)}</select></div>
          <button className="btn">{t("rep.show")}</button>
        </form>
        <div className="report-quick">
          <span className="small muted">{t("rep.years")}:</span>
          <Link className={`chip${is(`${firstYear}-01-01`, today, "year") ? " active" : ""}`} href={qs(`${firstYear}-01-01`, today, "year")}>{t("rep.allYears")}</Link>
          {r.years.map((y) => {
            const to = y === thisYear ? today : `${y}-12-31`;
            return <Link key={y} className={`chip${is(`${y}-01-01`, to, "month") ? " active" : ""}`} href={qs(`${y}-01-01`, to, "month")}>{y}</Link>;
          })}
        </div>
        <div className="report-quick">
          <span className="small muted">{t("rep.months", { y: year })}:</span>
          {Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => `${year}-${String(m).padStart(2, "0")}-01` <= today).map((m) => {
            const from = `${year}-${String(m).padStart(2, "0")}-01`;
            const end = monthEnd(year, m); const to = end > today ? today : end;
            return <Link key={m} className={`chip${is(from, to, "day") ? " active" : ""}`} href={qs(from, to, "day")}>{monthName(m)}</Link>;
          })}
        </div>
      </section>

      <h2 className="report-title">{periodLabel(range.from)} — {periodLabel(range.to)} · {t(`rep.group.${range.group}`)}</h2>
      <section className="kpis kpis-4">
        <div className="kpi"><span className="kpi-label">{t("admin.dash.sales")}</span><span className="kpi-value sm">{formatUZS(r.totals.salesTiyin)}</span></div>
        <div className="kpi"><span className="kpi-label">{t("rep.paidIn")}</span><span className="kpi-value sm">{formatUZS(r.totals.paidTiyin)}</span></div>
        <div className="kpi"><span className="kpi-label">{t("admin.reports.count")}</span><span className="kpi-value">{r.totals.orders}</span></div>
        <div className="kpi"><span className="kpi-label">{t("rep.copies")}</span><span className="kpi-value">{r.totals.copies}</span></div>
      </section>

      <div className="dash-grid">
        <section className="card span-2">
          <div className="card-head"><h2>{t("admin.reports.sales")} — {t(`rep.group.${range.group}`)}</h2></div>
          <BarChart data={r.periods.map((p) => ({ label: short(p.key), title: periodLabel(p.key), value: p.salesTiyin }))} height={200} />
        </section>
        <section className="card span-2">
          <div className="table-wrap">
            <table className="stack">
              <thead><tr><th>{t(`rep.col.${range.group}`)}</th><th className="num">{t("admin.reports.count")}</th><th className="num">{t("rep.copies")}</th><th className="num">{t("admin.reports.sales")}</th></tr></thead>
              <tbody>
                {rowsDesc.length === 0 && <tr><td colSpan={4} className="muted">{t("admin.dash.noData")}</td></tr>}
                {rowsDesc.map((p) => (
                  <tr key={p.key}><td data-label={t(`rep.col.${range.group}`)}>{periodLabel(p.key)}</td><td data-label={t("admin.reports.count")} className="num">{p.orders}</td>
                    <td data-label={t("rep.copies")} className="num">{p.copies}</td><td data-label={t("admin.reports.sales")} className="num">{formatUZS(p.salesTiyin)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td>{t("admin.reports.totalPeriod")}</td><td className="num">{r.totals.orders}</td><td className="num">{r.totals.copies}</td><td className="num">{formatUZS(r.totals.salesTiyin)}</td></tr></tfoot>
            </table>
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("admin.reports.top")}</h2></div>
          <RankBars rows={r.topBooks.slice(0, 10).map((b) => ({ label: b.title, sub: `${formatUZS(b.revenueTiyin)} · ${totalCopies ? Math.round((b.copies / totalCopies) * 100) : 0}%`, value: b.copies, valueLabel: t("admin.dash.copies", { n: b.copies }) }))} />
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("admin.reports.status")}</h2></div>
          <StatusBreakdown byStatus={r.byStatus} />
        </section>
      </div>
    </>
  );
}
