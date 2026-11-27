import Link from "next/link";
import PrintButton from "@/app/invoice/[id]/PrintButton";
import { requireInternal } from "@/lib/auth/server";
import { ALL_RATES, getPayrollSheet } from "@/lib/services/payroll";
import { financeRange, todayYmd } from "@/lib/services/finance";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 27.11.2026: «Ish haqi vedomosti» — printable, one row per person with a place to sign; also Excel. */
export default async function PayrollSheetPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const s = await requireInternal("payroll.view");
  const d = await getPayrollSheet({ zone: "internal", userId: s.userId }, financeRange(await searchParams));
  const stages = ALL_RATES.filter((k) => d.totals.byStage[k]);
  const sum = (v: number | undefined) => (v ? formatUZS(v) : "—");
  const today = todayYmd();
  return (
    <>
      <div className="page-head no-print">
        <div><h1>{t("sheet.title")}</h1><div className="muted small">{t("sheet.subtitle")}</div></div>
        <div className="wh-btns">
          <Link className="btn secondary" href={`/internal/payroll?from=${d.range.from}&to=${d.range.to}`}>{t("sheet.back")}</Link>
          <a className="btn secondary" href={`/api/v1/internal/export/payroll?from=${d.range.from}&to=${d.range.to}`}>{t("exportX.button")}</a>
          <PrintButton label={t("sheet.print")} />
        </div>
      </div>
      <form className="fin-period no-print" action="/internal/payroll/sheet">
        <div className="field"><label htmlFor="ps-from">{t("rep.from")}</label><input id="ps-from" type="date" name="from" defaultValue={d.range.from} max={today} /></div>
        <div className="field"><label htmlFor="ps-to">{t("rep.to")}</label><input id="ps-to" type="date" name="to" defaultValue={d.range.to} max={today} /></div>
        <button className="btn secondary">{t("rep.show")}</button>
      </form>

      <section className="card pay-sheet">
        <div className="pay-sheet-head">
          <img src="/brand/printora-logo-color.svg" alt={t("app.name")} width={110} height={36} />
          <div><h2 style={{ margin: 0 }}>{t("sheet.paperTitle")}</h2>
            <div className="small">{t("sheet.period", { from: formatDate(d.range.from), to: formatDate(d.range.to) })}</div></div>
        </div>
        {d.rows.length === 0 ? <p className="muted">{t("sheet.empty")}</p> : (
          <div className="table-wrap"><table className="pay-sheet-table">
            <thead><tr>
              <th>№</th><th>{t("staff.colName")}</th>
              {stages.map((k) => <th key={k} className="num">{t(`pay.stage.${k}`)}</th>)}
              <th className="num">{t("sheet.earned")}</th><th className="num">{t("sheet.paid")}</th><th className="num">{t("sheet.owed")}</th><th className="sign">{t("sheet.sign")}</th>
            </tr></thead>
            <tbody>{d.rows.map((r, i) => (
              <tr key={r.userId}>
                <td>{i + 1}</td>
                <td><strong>{r.name}</strong>{r.position && <div className="small muted">{r.position}</div>}</td>
                {stages.map((k) => <td key={k} className="num">{sum(r.byStage[k])}</td>)}
                <td className="num"><strong>{formatUZS(r.earnedTiyin)}</strong></td>
                <td className="num">{formatUZS(r.paidTiyin)}</td>
                <td className="num"><strong>{formatUZS(r.owedTiyin)}</strong></td>
                <td className="sign"></td>
              </tr>))}</tbody>
            <tfoot><tr>
              <td></td><td>{t("orders.total")}</td>
              {stages.map((k) => <td key={k} className="num">{sum(d.totals.byStage[k])}</td>)}
              <td className="num">{formatUZS(d.totals.earnedTiyin)}</td><td className="num">{formatUZS(d.totals.paidTiyin)}</td><td className="num">{formatUZS(d.totals.owedTiyin)}</td><td></td>
            </tr></tfoot>
          </table></div>
        )}
        <p className="small muted">{t("sheet.note")}</p>
        <div className="pay-sheet-foot">
          <span>{t("sheet.made")}: ____________________</span><span>{t("sheet.checked")}: ____________________</span><span>{t("sheet.date")}: ____ . ____ . ________</span>
        </div>
      </section>
    </>
  );
}
