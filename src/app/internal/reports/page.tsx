import Link from "next/link";
import { BarChart, RankBars, StatusBreakdown } from "@/components/Charts";
import { requireInternal } from "@/lib/auth/server";
import { monthEnd, monthName, normalizeRange, periodLabel, salesReport, todayYmd, type Group } from "@/lib/services/salesReport";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import { DateField } from "@/components/DateField";
import Icon from "@/components/Icon";
import { hasPermission } from "@/lib/auth/permissions";
import FinanceReportView from "@/app/internal/finance/FinanceReportView";
import UsageCheckPanel from "@/app/internal/warehouse/UsageCheckPanel";
import { financeReport } from "@/lib/services/finance";
import { getPayroll } from "@/lib/services/payroll";
import { profitReport, usageCheck } from "@/lib/services/bookCost";
import { feedbackReport } from "@/lib/services/feedback";
import { formatDate } from "@/lib/date";

export const dynamic = "force-dynamic";
type View = "sales" | "profit" | "feedback" | "finance" | "payroll" | "warehouse";

/**
 * Sales reports with an interval (PO 14.11.2026): choose the dates; view by days, by months or by years;
 * quick links for each year and each month. All figures are computed from the database.
 */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; group?: string; view?: string }> }) {
  const s = await requireInternal("reports.view");
  const sp = await searchParams;
  const range = normalizeRange(sp);
  // PO 25.11.2026: one button per section; the dates above serve all of them
  const views: { v: View; icon: string; ok: boolean }[] = [
    { v: "sales", icon: "cart", ok: true },
    { v: "finance", icon: "wallet", ok: hasPermission(s, "finance.view") },
    { v: "payroll", icon: "users", ok: hasPermission(s, "payroll.view") },
    { v: "warehouse", icon: "box", ok: hasPermission(s, "warehouse.view") },
    { v: "profit", icon: "chart", ok: true }, // PO 29.11.2026: «Foyda»
    { v: "feedback", icon: "check", ok: true }, // PO 30.11.2026: «Baholar»
  ];
  const view: View = views.find((x) => x.v === sp.view && x.ok)?.v ?? "sales";
  const qs = (from: string, to: string, group: Group, v: View = view) => `?view=${v}&from=${from}&to=${to}&group=${group}`;
  const ctx = { zone: "internal" as const, userId: s.userId };
  const fin = view === "finance" ? await financeReport(ctx, range) : null;
  const pay = view === "payroll" ? await getPayroll(ctx, range) : null;
  const use = view === "warehouse" ? await usageCheck(ctx, range) : null;
  const prof = view === "profit" ? await profitReport(ctx, range) : null;
  const fbr = view === "feedback" ? await feedbackReport(ctx, range) : null;
  const exportHref = view === "sales" ? `/api/v1/internal/export/reports?from=${range.from}&to=${range.to}&group=${range.group}` : null;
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
      <div className="page-head"><div><h1>{t("admin.reports.title")}</h1>{view === "sales" && <div className="muted small">{t("admin.reports.rule")}</div>}</div>
        {exportHref && <a className="btn secondary" href={exportHref}>{t("exportX.button")}</a>}</div>
      <p className="small muted data-note">{r.isTest ? t("admin.dash.testData") : t("admin.dash.realData")}</p>

      <section className="card report-filter">
        <form action="/internal/reports" className="report-form">
          <input type="hidden" name="view" value={view} />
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

      {/* PO 30.11.2026: «Oy yakuni» */}
      <p className="report-links"><Link className="btn secondary" href="/internal/reports/month">📊 {t("month.open")}</Link>
        <Link className="btn secondary" href="/internal/reports/prices">🏷️ {t("pc.open")}</Link>
        <Link className="btn secondary" href="/internal/reports/speed">⏱️ {t("speed.open")}</Link></p>
      <div className="staff-tabs report-tabs" role="tablist">
        {views.filter((x) => x.ok).map((x) => (
          <Link key={x.v} role="tab" aria-selected={view === x.v} className={`tab-btn${view === x.v ? " active" : ""}`} href={qs(range.from, range.to, range.group, x.v)}>
            <Icon name={x.icon} size={18} />{t(`rep.view.${x.v}`)}</Link>
        ))}
      </div>

      {view === "sales" && (<>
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
      </>)}

      {fin && <FinanceReportView r={fin} today={today} hideFilter />}

      {pay && (<>
        <h2 className="report-title">{periodLabel(range.from)} — {periodLabel(range.to)}</h2>
        <section className="kpis kpis-4">
          <div className="kpi"><span className="kpi-label">{t("pay.earnedPeriod")}</span><span className="kpi-value sm">{formatUZS(pay.people.reduce((a, p) => a + p.earnedTiyin, 0))}</span></div>
          <div className="kpi"><span className="kpi-label">{t("rep.paidSalary")}</span><span className="kpi-value sm">{formatUZS(pay.payments.filter((p) => !p.voided).reduce((a, p) => a + p.amountTiyin, 0))}</span></div>
          <div className="kpi"><span className="kpi-label">{t("pay.owedTotal")}</span><span className="kpi-value sm">{formatUZS(pay.people.reduce((a, p) => a + p.owedTiyin, 0))}</span></div>
          <div className="kpi"><span className="kpi-label">{t("pay.people")}</span><span className="kpi-value">{pay.people.filter((p) => p.earnedTiyin > 0).length}</span></div>
        </section>
        <section className="card">
          {pay.people.length === 0 ? <p className="muted">{t("pay.noPeople")}</p> : (
            <div className="table-wrap"><table className="stack stack-title">
              <thead><tr><th>{t("staff.colName")}</th><th className="num">{t("pay.earnedPeriod")}</th><th>{t("pay.byStage")}</th><th className="num">{t("pay.owed")}</th></tr></thead>
              <tbody>{pay.people.map((p) => (
                <tr key={p.userId}>
                  <td data-label={t("staff.colName")}><strong>{p.name}</strong>{p.position && <div className="small muted">{p.position}</div>}</td>
                  <td data-label={t("pay.earnedPeriod")} className="num"><strong>{formatUZS(p.earnedTiyin)}</strong></td>
                  <td data-label={t("pay.byStage")} className="small muted">{Object.entries(p.byStage).map(([k, v]) => `${t(`pay.stage.${k}`)}: ${formatUZS(v ?? 0)}`).join(" · ") || "—"}</td>
                  <td data-label={t("pay.owed")} className={`num${p.owedTiyin > 0 ? " owed" : ""}`}>{formatUZS(p.owedTiyin)}</td>
                </tr>))}</tbody>
            </table></div>
          )}
          <p className="small muted" style={{ marginBottom: 0 }}><Link href={`/internal/payroll?from=${range.from}&to=${range.to}`}>{t("rep.toPayroll")} →</Link></p>
        </section>
      </>)}

      {use && <UsageCheckPanel data={use} canManage={false} today={today} months={[]} hideFilter />}

      {fbr && (<>
        <h2 className="report-title">{periodLabel(range.from)} — {periodLabel(range.to)}</h2>
        <section className="kpis kpis-4">
          <div className="kpi"><span className="kpi-label">{t("feedback.avg")}</span><span className="kpi-value">{fbr.average ?? "—"}{fbr.average != null && <small> / 5</small>}</span></div>
          <div className="kpi"><span className="kpi-label">{t("feedback.count")}</span><span className="kpi-value">{fbr.count}</span></div>
          <div className="kpi"><span className="kpi-label">{t("feedback.low")}</span><span className={`kpi-value${fbr.byRating[1] + fbr.byRating[2] ? " owed" : ""}`}>{fbr.byRating[1] + fbr.byRating[2]}</span></div>
          <div className="kpi"><span className="kpi-label">{t("feedback.high")}</span><span className="kpi-value">{fbr.byRating[4] + fbr.byRating[5]}</span></div>
        </section>
        <section className="card">
          <div className="fb-bars">{([5, 4, 3, 2, 1] as const).map((n) => (
            <div key={n} className="fb-bar"><span className="fb-bar-l">{n} ★</span>
              <span className="fb-bar-track"><span className={`fb-bar-fill r${n}`} style={{ width: `${fbr.count ? (fbr.byRating[n] / fbr.count) * 100 : 0}%` }} /></span>
              <span className="fb-bar-n">{fbr.byRating[n]}</span></div>))}</div>
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("feedback.list")}</h2></div>
          {fbr.rows.length === 0 ? <p className="muted">{t("feedback.none")}</p> : (
            <div className="table-wrap"><table className="stack stack-title">
              <thead><tr><th>{t("orders.date")}</th><th>{t("feedback.order")}</th><th>{t("feedback.rating")}</th><th>{t("feedback.comment")}</th></tr></thead>
              <tbody>{fbr.rows.map((r) => (
                <tr key={r.orderId}>
                  <td data-label={t("orders.date")} className="small nowrap">{formatDate(r.date)}</td>
                  <td data-label={t("feedback.order")}><Link href={`/internal/orders/${r.orderId}`}>{r.code}</Link><div className="small muted">{r.org}</div></td>
                  <td data-label={t("feedback.rating")}><span className={`stars-static r${r.rating}`}>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</span></td>
                  <td data-label={t("feedback.comment")} className="small note-text">{r.comment ?? "—"}</td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>
      </>)}

      {prof && (<>
        <h2 className="report-title">{periodLabel(range.from)} — {periodLabel(range.to)}</h2>
        <p className="small muted" style={{ marginTop: -6 }}>{t("profit.rule")}</p>
        <section className="kpis kpis-4">
          <div className="kpi"><span className="kpi-label">{t("profit.sales")}</span><span className="kpi-value sm">{formatUZS(prof.totals.salesTiyin)}</span><span className="small muted">{t("profit.ordersN", { n: prof.orders })}</span></div>
          <div className="kpi"><span className="kpi-label">{t("profit.materials")}</span><span className="kpi-value sm">{formatUZS(prof.totals.materialsTiyin)}</span></div>
          <div className="kpi"><span className="kpi-label">{t("profit.pay")}</span><span className="kpi-value sm">{formatUZS(prof.totals.payTiyin)}</span>{prof.totals.defectsTiyin > 0 && <span className="small owed">{t("defect.inProfit")}: −{formatUZS(prof.totals.defectsTiyin)}</span>}</div>
          <div className="kpi"><span className="kpi-label">{t("profit.profit")}</span><span className={`kpi-value sm${prof.totals.profitTiyin < 0 ? " owed" : ""}`}>{formatUZS(prof.totals.profitTiyin)}</span>{prof.totals.marginPct != null && <span className="small muted">{prof.totals.marginPct}%</span>}</div>
        </section>
        {prof.incomplete > 0 && <div className="alert dev">{t("profit.incompleteN", { n: prof.incomplete })} <Link href="/internal/books">{t("profit.toBooks")}</Link></div>}
        <div className="dash-grid">
          <section className="card span-2">
            <div className="card-head"><h2>{t("profit.byBook")}</h2></div>
            {prof.books.length === 0 ? <p className="muted">{t("admin.dash.noData")}</p> : (
              <div className="table-wrap"><table className="stack stack-title">
                <thead><tr><th>{t("orders.book")}</th><th className="num">{t("rep.copies")}</th><th className="num">{t("profit.sales")}</th><th className="num">{t("profit.cost")}</th><th className="num">{t("profit.profit")}</th></tr></thead>
                <tbody>{prof.books.map((b) => (
                  <tr key={b.title}>
                    <td data-label={t("orders.book")}><strong>{b.title}</strong></td>
                    <td data-label={t("rep.copies")} className="num">{b.copies}</td>
                    <td data-label={t("profit.sales")} className="num">{formatUZS(b.salesTiyin)}</td>
                    <td data-label={t("profit.cost")} className="num">{formatUZS(b.costTiyin)}</td>
                    <td data-label={t("profit.profit")} className={`num${b.profitTiyin < 0 ? " owed" : ""}`}><strong>{formatUZS(b.profitTiyin)}</strong>{b.marginPct != null && <div className="small muted">{b.marginPct}%</div>}</td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </section>
          <section className="card span-2">
            <div className="card-head"><h2>{t("profit.byCustomer")}</h2></div>
            {prof.customers.length === 0 ? <p className="muted">{t("admin.dash.noData")}</p> : (
              <div className="table-wrap"><table className="stack stack-title">
                <thead><tr><th>{t("customers.fields.orgName")}</th><th className="num">{t("admin.customers.orders")}</th><th className="num">{t("profit.sales")}</th><th className="num">{t("profit.profit")}</th></tr></thead>
                <tbody>{prof.customers.map((c) => (
                  <tr key={c.name}>
                    <td data-label={t("customers.fields.orgName")}><strong>{c.name}</strong></td>
                    <td data-label={t("admin.customers.orders")} className="num">{c.orders}</td>
                    <td data-label={t("profit.sales")} className="num">{formatUZS(c.salesTiyin)}</td>
                    <td data-label={t("profit.profit")} className={`num${c.profitTiyin < 0 ? " owed" : ""}`}><strong>{formatUZS(c.profitTiyin)}</strong></td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </section>
        </div>
      </>)}
    </>
  );
}
