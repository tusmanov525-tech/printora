import Link from "next/link";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { change, monthLabel, monthSummary, prevMonth } from "@/lib/services/monthSummary";
import { todayYmd } from "@/lib/services/salesReport";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 30.11.2026: «Oy yakuni» — one month at a glance, compared with the month before. */
export default async function MonthSummaryPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const s = await requireInternal("reports.view");
  const today = todayYmd();
  const asked = (await searchParams).m ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= today.slice(0, 7) ? asked : prevMonth(today.slice(0, 7));
  const r = await monthSummary({ zone: "internal", userId: s.userId }, month, today);
  const next = (() => { const [y, m] = month.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; })();
  const arrow = (a: number, b: number) => { const c = change(a, b); return c ? <span className={`month-chg ${a >= b ? "up" : "down"}`}>{c}</span> : null; };
  return (
    <>
      <p className="small back-link"><Link href="/internal/reports">← {t("month.back")}</Link></p>
      <div className="page-head">
        <div><h1 className="staff-h1"><Icon name="chart" size={26} />{t("month.title", { m: monthLabel(month) })}</h1>
          <div className="muted small">{formatDate(r.from)} — {formatDate(r.to)}{r.partial ? ` · ${t("month.partial")}` : ""} · {t("month.vs", { m: monthLabel(prevMonth(month)) })}</div></div>
        <div className="month-nav">
          <Link className="btn secondary small" href={`?m=${prevMonth(month)}`}>← {monthLabel(prevMonth(month))}</Link>
          {next <= today.slice(0, 7) && <Link className="btn secondary small" href={`?m=${next}`}>{monthLabel(next)} →</Link>}
        </div>
      </div>
      <section className="kpis kpis-4 month-kpis">
        <div className="kpi"><span className="kpi-label">{t("month.kSales")}</span><span className="kpi-value sm">{formatUZS(r.salesTiyin)}</span>{arrow(r.salesTiyin, r.prevSalesTiyin)}</div>
        <div className="kpi"><span className="kpi-label">{t("month.kProfit")}{r.marginPct != null ? ` · ${r.marginPct}%` : ""}</span><span className={`kpi-value sm${r.profitTiyin < 0 ? " owed" : ""}`}>{formatUZS(r.profitTiyin)}</span>{arrow(r.profitTiyin, r.prevProfitTiyin)}</div>
        <div className="kpi"><span className="kpi-label">{t("month.kOrders")}</span><span className="kpi-value">{r.orders}</span><span className="small muted">{t("month.copies", { n: r.copies })}</span></div>
        <div className="kpi"><span className="kpi-label">{t("month.kDebt")}</span><span className={`kpi-value sm${r.debtEndTiyin > 0 ? " owed" : ""}`}>{formatUZS(r.debtEndTiyin)}</span></div>
      </section>
      {r.profitIncomplete && <p className="small warn-text">{t("month.incomplete")} <Link href="/internal/books">{t("profit.toBooks")}</Link></p>}
      <div className="month-grid">
        <section className="card"><h2>{t("month.hCustomers")}</h2>
          <p style={{ marginTop: 0 }}>{t("month.newQuiet", { n: r.newCustomers, q: r.quietCustomers })} {r.quietCustomers > 0 && <Link href="/internal/quiet-customers">{t("month.toQuiet")}</Link>}</p>
          {r.topCustomers.length ? <ol className="month-list">{r.topCustomers.map((c) => <li key={c.name}><span>{c.name}</span><strong>{formatUZS(c.salesTiyin)}</strong></li>)}</ol> : <p className="muted small">{t("month.none")}</p>}
        </section>
        <section className="card"><h2>{t("month.hBooks")}</h2>
          {r.topBooks.length ? <ol className="month-list">{r.topBooks.map((b) => <li key={b.title}><span>{b.title}</span><strong>{t("month.copies", { n: b.copies })}</strong></li>)}</ol> : <p className="muted small">{t("month.none")}</p>}
        </section>
        <section className="card"><h2>{t("month.hDefects")}</h2>
          {r.defects.qty ? (<>
            <p style={{ marginTop: 0 }}><strong className="owed">{t("month.defectsLine", { n: r.defects.qty, sum: formatUZS(r.defects.costTiyin) })}</strong></p>
            <ol className="month-list">{r.defects.byStage.map((b) => <li key={b.stage}><span>{t(`pay.stage.${b.stage}`)}</span><strong>{b.qty} · {formatUZS(b.costTiyin)}</strong></li>)}</ol>
          </>) : <p className="muted small">{t("month.noDefects")}</p>}
        </section>
        <section className="card"><h2>{t("month.hRating")}</h2>
          {r.avgRating != null ? <p style={{ margin: 0 }}><span className="month-rating">{r.avgRating} ★</span> <span className="muted small">{t("month.ratings", { n: r.ratings })}</span></p> : <p className="muted small">{t("month.noRatings")}</p>}
        </section>
      </div>
      <p className="small muted">{t("month.rule")}</p>
    </>
  );
}
