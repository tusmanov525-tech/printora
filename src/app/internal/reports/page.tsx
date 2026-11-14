import { BarChart, RankBars, StatusBreakdown, dayLabel, monthLabel } from "@/components/Charts";
import { requireInternal } from "@/lib/auth/server";
import { dashboardStats, type DayRow } from "@/lib/services/stats";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";

function Table({ rows, label, head }: { rows: DayRow[]; label: (s: string) => string; head: string }) {
  const nonEmpty = rows.filter((r) => r.orders || r.salesTiyin).reverse();
  const sum = rows.reduce((a, r) => ({ s: a.s + r.salesTiyin, n: a.n + r.orders }), { s: 0, n: 0 });
  return (
    <div className="table-wrap">
      <table className="stack">
        <thead><tr><th>{head}</th><th className="num">{t("admin.reports.count")}</th><th className="num">{t("admin.reports.sales")}</th></tr></thead>
        <tbody>
          {nonEmpty.map((r) => (
            <tr key={r.day}><td data-label={head}>{label(r.day)}</td><td data-label={t("admin.reports.count")} className="num">{r.orders}</td><td data-label={t("admin.reports.sales")} className="num">{formatUZS(r.salesTiyin)}</td></tr>
          ))}
        </tbody>
        <tfoot><tr><td>{t("admin.reports.totalPeriod")}</td><td className="num">{sum.n}</td><td className="num">{formatUZS(sum.s)}</td></tr></tfoot>
      </table>
    </div>
  );
}

/** Presentation demo (PO 10.11.2026): sales reports, computed from the database. */
export default async function ReportsPage() {
  const s = await requireInternal();
  const { kpis, daily, monthly, topBooks } = await dashboardStats({ zone: "internal", userId: s.userId }, { days: 30, months: 6, top: 10 });
  const totalCopies = topBooks.reduce((a, b) => a + b.copies, 0);
  return (
    <>
      <div className="page-head"><div><h1>{t("admin.reports.title")}</h1><div className="muted small">{t("admin.reports.rule")}</div></div>
        <a className="btn secondary" href="/api/v1/internal/export/reports">{t("exportX.button")}</a></div>
      <p className="small muted data-note">{kpis.isTest ? t("admin.dash.testData") : t("admin.dash.realData")}</p>
      <div className="dash-grid">
        <section className="card span-2">
          <div className="card-head"><h2>{t("admin.reports.daily")}</h2></div>
          <BarChart data={daily.map((d) => ({ label: dayLabel(d.day), value: d.salesTiyin }))} height={200} />
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("admin.reports.monthly")}</h2></div>
          <BarChart data={monthly.map((d) => ({ label: monthLabel(d.day), value: d.salesTiyin }))} />
          <Table rows={monthly} label={monthLabel} head={t("admin.reports.month")} />
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("admin.reports.orders")}</h2></div>
          <BarChart data={daily.map((d) => ({ label: dayLabel(d.day), value: d.orders }))} money={false} />
          <Table rows={daily} label={dayLabel} head={t("admin.reports.day")} />
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("admin.reports.top")}</h2></div>
          <RankBars rows={topBooks.map((b) => ({ label: b.title, sub: `${formatUZS(b.revenueTiyin)} · ${totalCopies ? Math.round((b.copies / totalCopies) * 100) : 0}%`, value: b.copies, valueLabel: t("admin.dash.copies", { n: b.copies }) }))} />
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("admin.reports.status")}</h2></div>
          <StatusBreakdown byStatus={kpis.byStatus} />
        </section>
      </div>
    </>
  );
}
