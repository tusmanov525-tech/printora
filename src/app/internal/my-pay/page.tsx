import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { getMyPay } from "@/lib/services/payroll";
import { financeRange, todayYmd } from "@/lib/services/finance";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import TelegramConnect from "@/components/TelegramConnect";
import { isLinked, telegramConfigured } from "@/lib/services/telegram";

export const dynamic = "force-dynamic";
/** PO 25.11.2026: «Mening ish haqim» — any staff member sees only their own work, payments and what is owed to them. */
export default async function MyPayPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const s = await requireInternal();
  const d = await getMyPay({ zone: "internal", userId: s.userId }, financeRange(await searchParams));
  const today = todayYmd();
  const tg = telegramConfigured();
  const linked = tg ? await isLinked({ zone: "internal", userId: s.userId }) : false;
  const stages = Object.entries(d.byStage);
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="wallet" size={26} />{t("myPay.title")}</h1><div className="muted small">{t("myPay.subtitle")}</div></div></div>

      <form className="fin-period" action="/internal/my-pay">
        <div className="field"><label htmlFor="mp-from">{t("rep.from")}</label><input id="mp-from" type="date" name="from" defaultValue={d.range.from} max={today} /></div>
        <div className="field"><label htmlFor="mp-to">{t("rep.to")}</label><input id="mp-to" type="date" name="to" defaultValue={d.range.to} max={today} /></div>
        <button className="btn secondary">{t("rep.show")}</button>
      </form>

      <section className="kpis kpis-3">
        <div className="kpi"><span className="kpi-label">{t("myPay.earned")}</span><span className="kpi-value sm">{formatUZS(d.earnedTiyin)}</span></div>
        <div className="kpi"><span className="kpi-label">{t("myPay.paid")}</span><span className="kpi-value sm">{formatUZS(d.paidTiyin)}</span></div>
        <div className="kpi"><span className="kpi-label">{t("myPay.owed")}</span><span className={`kpi-value sm${d.owedTiyin > 0 ? " owed" : ""}`}>{formatUZS(d.owedTiyin)}</span></div>
      </section>
      {stages.length > 0 && <p className="small muted">{t("pay.byStage")}: {stages.map(([k, v]) => `${t(`pay.stage.${k}`)} — ${formatUZS(v ?? 0)}`).join(" · ")}</p>}

      <section className="card">
        <h2 style={{ marginTop: 0 }}>{t("myPay.workTitle")}</h2>
        {d.work.length === 0 ? <p className="muted" style={{ margin: 0 }}>{t("myPay.noWork")}</p> : (
          <div className="table-wrap"><table className="stack stack-title">
            <thead><tr><th>{t("fin.date")}</th><th>{t("pay.stageCol")}</th><th>{t("orders.book")}</th><th className="num">{t("fin.amount")}</th></tr></thead>
            <tbody>{d.work.map((w) => (
              <tr key={w.id} className={w.voided ? "voided" : ""}>
                <td data-label={t("fin.date")} className="nowrap">{formatDate(w.date)}</td>
                <td data-label={t("pay.stageCol")}><strong>{t(`pay.stage.${w.stage}`)}</strong></td>
                <td data-label={t("orders.book")} className="small">{w.stage === "MONTHLY" ? w.title : `${w.orderCode} · ${w.title} · ${w.copies} × ${w.pages} ${t("wh.pages")}`}
                  {w.voided && <div className="muted">{t("fin.voided")}{w.voidReason ? `: ${w.voidReason}` : ""}</div>}</td>
                <td data-label={t("fin.amount")} className="num"><strong>{formatUZS(w.amountTiyin)}</strong></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </section>

      <TelegramConnect endpoint="/api/v1/internal/telegram" linked={linked} configured={tg} hint={t("myPay.tgHint")} />

      <section className="card">
        <h2 style={{ marginTop: 0 }}>{t("myPay.paymentsTitle")}</h2>
        {d.payments.length === 0 ? <p className="muted" style={{ margin: 0 }}>{t("myPay.noPayments")}</p> : (
          <div className="table-wrap"><table className="stack stack-title">
            <thead><tr><th>{t("fin.date")}</th><th className="num">{t("fin.amount")}</th><th>{t("myPay.note")}</th></tr></thead>
            <tbody>{d.payments.map((p) => (
              <tr key={p.id} className={p.voided ? "voided" : ""}>
                <td data-label={t("fin.date")} className="nowrap">{formatDate(p.date)}</td>
                <td data-label={t("fin.amount")} className="num"><strong>{formatUZS(p.amountTiyin)}</strong></td>
                <td data-label={t("myPay.note")} className="small muted">{p.note ?? ""}{p.by ? ` (${p.by})` : ""}
                  {p.voided && <div>{t("fin.voided")}{p.voidReason ? `: ${p.voidReason}` : ""}</div>}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
