import Link from "next/link";
import { BarChart, RankBars } from "@/components/Charts";
import { formatUZS } from "@/lib/money";
import { monthEnd, monthName, periodLabel, type Group } from "@/lib/services/salesReport";
import type { FinanceReport } from "@/lib/services/finance";
import { t } from "@/i18n";
import { DateField } from "@/components/DateField";

const qs = (from: string, to: string, group: Group) => `/internal/finance?tab=report&from=${from}&to=${to}&group=${group}`;

/** PO 18.11.2026 (2nd step): income, expenses and profit for a chosen interval; by days / months / years; Excel. */
export default function FinanceReportView({ r, today, hideFilter = false }: { r: FinanceReport; today: string; hideFilter?: boolean }) {
  const { range } = r;
  const groups: Group[] = ["day", "month", "year"];
  const year = Number(range.from.slice(0, 4));
  const thisYear = Number(today.slice(0, 4));
  const is = (from: string, to: string, group: Group) => range.from === from && range.to === to && range.group === group;
  const short = (key: string) => (key.length === 10 ? `${key.slice(8, 10)}.${key.slice(5, 7)}` : key.length === 7 ? `${monthName(Number(key.slice(5, 7))).slice(0, 3)} ${key.slice(2, 4)}` : key);
  const rows = [...r.periods].filter((p) => p.incomeTiyin || p.expenseTiyin).reverse();
  const profit = r.totals.profitTiyin;
  return (
    <>
      {!hideFilter && (<>
      <section className="card report-filter">
        <form action="/internal/finance" className="report-form">
          <input type="hidden" name="tab" value="report" />
          <div className="field"><label htmlFor="fr-from">{t("rep.from")}</label><DateField id="fr-from" name="from" defaultValue={range.from} max={today} /></div>
          <div className="field"><label htmlFor="fr-to">{t("rep.to")}</label><DateField id="fr-to" name="to" defaultValue={range.to} max={today} /></div>
          <div className="field"><label htmlFor="fr-group">{t("rep.groupBy")}</label>
            <select id="fr-group" name="group" defaultValue={range.group}>{groups.map((g) => <option key={g} value={g}>{t(`rep.group.${g}`)}</option>)}</select></div>
          <button className="btn">{t("rep.show")}</button>
        </form>
        <div className="report-quick">
          <span className="small muted">{t("rep.years")}:</span>
          {Array.from({ length: Math.min(5, thisYear - 2025) }, (_, i) => thisYear - i).map((y) => {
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
      </>)}

      <div className="page-head">
        <h2 className="report-title" style={{ margin: 0 }}>{periodLabel(range.from)} — {periodLabel(range.to)} · {t(`rep.group.${range.group}`)}</h2>
        <a className="btn secondary" href={`/api/v1/internal/export/finance?from=${range.from}&to=${range.to}&group=${range.group}`}>{t("exportX.button")}</a>
      </div>
      <p className="small muted data-note">{r.isTest ? t("admin.dash.testData") : t("admin.dash.realData")}</p>

      <section className="fin-totals">
        <div className="card"><div className="small muted">{t("fin.incomeTotal")}</div><div className="fin-balance">{formatUZS(r.totals.incomeTiyin)}</div>
          <div className="small muted">{t("fin.fromCustomers")}: {formatUZS(r.totals.paymentsTiyin)} · {t("fin.otherIncome")}: {formatUZS(r.totals.otherIncomeTiyin)}</div></div>
        <div className="card"><div className="small muted">{t("fin.expenseTotal")}</div><div className="fin-balance owed">{formatUZS(r.totals.expenseTiyin)}</div></div>
        <div className={`card fin-profit${profit < 0 ? " loss" : ""}`}><div className="small">{profit < 0 ? t("fin.loss") : t("fin.profit")}</div><div className="fin-balance">{formatUZS(Math.abs(profit))}</div>
          <div className="small">{t("fin.profitRule")}</div></div>
      </section>

      <div className="dash-grid">
        <section className="card span-2">
          <div className="card-head"><h2>{t("fin.chartTitle")} — {t(`rep.group.${range.group}`)}</h2></div>
          <BarChart data={r.periods.map((p) => ({ label: short(p.key), title: `${periodLabel(p.key)}: ${formatUZS(p.profitTiyin)}`, value: Math.max(0, p.profitTiyin) }))} height={180} />
        </section>
        <section className="card span-2">
          <div className="table-wrap">
            <table className="stack stack-title">
              <thead><tr><th>{t(`rep.col.${range.group}`)}</th><th className="num">{t("fin.tabIncome")}</th><th className="num">{t("fin.tabExpense")}</th><th className="num">{t("fin.profit")}</th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("admin.dash.noData")}</td></tr>}
                {rows.map((p) => (
                  <tr key={p.key}>
                    <td data-label={t(`rep.col.${range.group}`)}><strong>{periodLabel(p.key)}</strong></td>
                    <td data-label={t("fin.tabIncome")} className="num">{formatUZS(p.incomeTiyin)}</td>
                    <td data-label={t("fin.tabExpense")} className="num">{formatUZS(p.expenseTiyin)}</td>
                    <td data-label={t("fin.profit")} className={`num${p.profitTiyin < 0 ? " owed" : ""}`}><strong>{formatUZS(p.profitTiyin)}</strong></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td>{t("admin.reports.totalPeriod")}</td><td className="num">{formatUZS(r.totals.incomeTiyin)}</td><td className="num">{formatUZS(r.totals.expenseTiyin)}</td>
                <td className={`num${profit < 0 ? " owed" : ""}`}>{formatUZS(profit)}</td></tr></tfoot>
            </table>
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("fin.expenseByCategory")}</h2></div>
          <RankBars rows={r.expenseByCategory.map((c) => ({ label: c.name, sub: r.totals.expenseTiyin ? `${Math.round((c.tiyin / r.totals.expenseTiyin) * 100)}%` : undefined, value: c.tiyin, valueLabel: formatUZS(c.tiyin) }))} />
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("fin.incomeBySource")}</h2></div>
          <RankBars rows={[
            ...(r.totals.paymentsTiyin ? [{ label: t("fin.fromCustomers"), value: r.totals.paymentsTiyin, valueLabel: formatUZS(r.totals.paymentsTiyin) }] : []),
            ...r.incomeByCategory.map((c) => ({ label: c.name, value: c.tiyin, valueLabel: formatUZS(c.tiyin) })),
          ]} />
        </section>
      </div>
    </>
  );
}
