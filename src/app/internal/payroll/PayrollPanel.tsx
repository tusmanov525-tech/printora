"use client";
import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import Icon from "@/components/Icon";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { PersonPay, Rate, SalaryPayment, StaffMember, WorkRow } from "@/lib/services/payroll";

const ROWS = ["PRINT", "COVER", "BIND", "CUT", "HEAD", "TYPO"] as const;
const FMTS = ["A4", "A5"] as const;
const som = (tiyin: number) => String(tiyin / 100);

/** PO 25.11.2026 (030): the owner's pay rates per stage and format, what each person earned and is owed, paying it. */
export default function PayrollPanel({ data, canManage, canPay, canDelete = canManage, canVoidPay = canPay, today }: {
  data: { range: { from: string; to: string }; staff: StaffMember[]; rates: Rate[]; people: PersonPay[]; work: WorkRow[]; payments: SalaryPayment[]; salaries: { userId: string; amountTiyin: number }[] };
  canManage: boolean; canPay: boolean; /** 036 */ canDelete?: boolean; canVoidPay?: boolean; today: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const rateOf = (s: string, f: string) => data.rates.find((r) => r.stage === s && r.format === f);
  const [rates, setRates] = useState(Object.fromEntries(ROWS.flatMap((s) => FMTS.map((f) => [`${s}/${f}`, som(rateOf(s, f)?.rateTiyin ?? 0)]))));
  const [recip, setRecip] = useState<Record<string, string>>({ HEAD: rateOf("HEAD", "A4")?.recipientId ?? "", TYPO: rateOf("TYPO", "A4")?.recipientId ?? "" });
  const [pay, setPay] = useState<{ userId: string; name: string; amount: string; date: string; account: string; note: string } | null>(null);
  const [voiding, setVoiding] = useState<{ id: string; reason: string } | null>(null);
  const [showRates, setShowRates] = useState(false);
  const [openPerson, setOpenPerson] = useState<string | null>(null);
  // 035 (PO 27.11.2026): fixed monthly salaries
  const [sal, setSal] = useState<Record<string, string>>(Object.fromEntries(data.staff.map((x) => [x.id, som(data.salaries.find((s) => s.userId === x.id)?.amountTiyin ?? 0)])));
  const [accVoid, setAccVoid] = useState<{ id: string; reason: string } | null>(null);
  const [acc, setAcc] = useState<{ userId: string; month: string; amount: string; note: string } | null>(null);
  const saveSalaries = () => send({ action: "setSalaries", salaries: data.staff.map((x) => ({ userId: x.id, amount: sal[x.id] || "0" })) });
  async function send(body: Record<string, unknown>, after?: () => void) {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/payroll", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") });
    after?.();
    router.refresh();
  }
  const saveRates = () => send({ action: "setRates", rates: ROWS.flatMap((s) => FMTS.map((f) => ({ stage: s, format: f, rate: rates[`${s}/${f}`] || "0", recipientId: s === "HEAD" || s === "TYPO" ? recip[s] : "" }))) });
  const totalOwed = data.people.reduce((s, p) => s + p.owedTiyin, 0);

  return (
    <>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      <div className="pay-toolbar">
      <form className="fin-period" action="/internal/payroll">
        <div className="field"><label htmlFor="pr-from">{t("rep.from")}</label><input id="pr-from" type="date" name="from" defaultValue={data.range.from} max={today} /></div>
        <div className="field"><label htmlFor="pr-to">{t("rep.to")}</label><input id="pr-to" type="date" name="to" defaultValue={data.range.to} max={today} /></div>
        <button className="btn secondary">{t("rep.show")}</button>
      </form>
      <button type="button" className={`btn${showRates ? "" : " secondary"} pay-rates-btn`} aria-expanded={showRates} onClick={() => setShowRates(!showRates)}>
        <Icon name="calc" size={18} /> {t("pay.ratesBtn")}</button>
      <a className="btn secondary pay-rates-btn" href={`/internal/payroll/sheet?from=${data.range.from}&to=${data.range.to}`}><Icon name="printer" size={18} /> {t("sheet.open")}</a>
      <a className="btn secondary pay-rates-btn" href="/internal/payroll/payslips">🧾 {t("slip.open")}</a>
      </div>
      {showRates && <section className="card pay-rates">
        <h2>{t("pay.ratesTitle")}</h2>
        <p className="small muted" style={{ marginTop: -6 }}>{t("pay.ratesHint")}</p>
        <div className="table-wrap"><table className="rates-table">
          <thead><tr><th>{t("pay.stageCol")}</th><th>A4 (so‘m)</th><th>A5 (so‘m)</th><th>{t("pay.whoGets")}</th></tr></thead>
          <tbody>{ROWS.map((s) => (
            <tr key={s}>
              <td><strong>{t(`pay.stage.${s}`)}</strong><div className="small muted">{t(s === "PRINT" || s === "HEAD" || s === "TYPO" ? "pay.perPage" : "pay.perCopy")}</div></td>
              {FMTS.map((f) => <td key={f}><input type="text" inputMode="decimal" aria-label={`${t(`pay.stage.${s}`)} ${f}`} disabled={!canManage}
                value={rates[`${s}/${f}`]} onChange={(e) => setRates({ ...rates, [`${s}/${f}`]: e.target.value })} /></td>)}
              <td>{s === "HEAD" || s === "TYPO"
                ? <select aria-label={t("pay.whoGets")} disabled={!canManage} value={recip[s]} onChange={(e) => setRecip({ ...recip, [s]: e.target.value })}>
                    <option value="">{t("pay.nobody")}</option>
                    {data.staff.map((x) => <option key={x.id} value={x.id}>{x.name}{x.position ? ` · ${x.position}` : ""}</option>)}
                  </select>
                : <span className="small muted">{t("pay.whoDid")}</span>}</td>
            </tr>))}</tbody>
        </table></div>
        {canManage && <div className="fin-actions"><button type="button" className="btn" disabled={busy} onClick={saveRates}>{t("books.save")}</button></div>}

        <h2 style={{ marginTop: 22 }}>{t("pay.salaryTitle")}</h2>
        <p className="small muted" style={{ marginTop: -6 }}>{t("pay.salaryHint")}</p>
        <div className="table-wrap"><table className="rates-table">
          <thead><tr><th>{t("staff.colName")}</th><th>{t("pay.salaryCol")}</th></tr></thead>
          <tbody>{data.staff.map((x) => (
            <tr key={x.id}>
              <td><strong>{x.name}</strong>{x.position && <div className="small muted">{x.position}</div>}</td>
              <td><input type="text" inputMode="decimal" aria-label={`${t("pay.salaryCol")}: ${x.name}`} disabled={!canManage} placeholder="0"
                value={sal[x.id] ?? ""} onChange={(e) => setSal({ ...sal, [x.id]: e.target.value })} /></td>
            </tr>))}</tbody>
        </table></div>
        {canManage && <div className="fin-actions"><button type="button" className="btn" disabled={busy} onClick={saveSalaries}>{t("books.save")}</button></div>}
        </section>}

      <div className="fin-totals">
        <div className="card"><div className="small muted">{t("pay.owedTotal")}</div><div className={`fin-balance${totalOwed > 0 ? " owed" : ""}`}>{formatUZS(totalOwed)}</div></div>
        <div className="card"><div className="small muted">{t("pay.earnedPeriod")}</div><div className="fin-balance">{formatUZS(data.people.reduce((s, p) => s + p.earnedTiyin, 0))}</div></div>
      </div>

      {pay && (
        <section className="card fin-form">
          <h2>{t("pay.payTitle", { who: pay.name })}</h2>
          <div className="fin-form-row">
            <div className="field"><label htmlFor="pp-sum">{t("fin.amount")}</label><input id="pp-sum" type="text" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></div>
            <div className="field"><label htmlFor="pp-date">{t("fin.date")}</label><input id="pp-date" type="date" max={today} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></div>
            <div className="field"><label htmlFor="pp-acc">{t("fin.paidFrom")}</label>
              <select id="pp-acc" value={pay.account} onChange={(e) => setPay({ ...pay, account: e.target.value })}>
                {(["CASH", "BANK", "CARD"] as const).map((a) => <option key={a} value={a}>{t(`fin.acc.${a}`)}</option>)}
              </select></div>
            <div className="field"><label htmlFor="pp-note">{t("fin.note")}</label><input id="pp-note" type="text" maxLength={500} value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></div>
          </div>
          <p className="small muted" style={{ marginTop: 0 }}>{t("pay.payHint")}</p>
          <div className="status-buttons">
            <button type="button" className="btn" disabled={busy} onClick={() => send({ action: "pay", userId: pay.userId, amount: pay.amount, date: pay.date, account: pay.account, note: pay.note || undefined }, () => setPay(null))}>{t("wh.payYes")}</button>
            <button type="button" className="btn secondary" onClick={() => setPay(null)}>{t("orders.cancelBack")}</button>
          </div>
        </section>
      )}

      <h2>{t("pay.people")}</h2>
      {data.people.length === 0 ? <div className="card muted">{t("pay.noPeople")}</div> : (
        <div className="table-wrap"><table className="stack stack-title wh-table">
          <thead><tr><th>{t("staff.colName")}</th><th className="num">{t("pay.earnedPeriod")}</th><th>{t("pay.byStage")}</th><th className="num">{t("pay.paidAll")}</th><th className="num">{t("pay.owed")}</th><th /></tr></thead>
          <tbody>{data.people.map((p) => (<Fragment key={p.userId}>
            <tr>
              <td data-label={t("staff.colName")}>
                <button type="button" className="link-btn pay-person" aria-expanded={openPerson === p.userId} onClick={() => setOpenPerson(openPerson === p.userId ? null : p.userId)}>
                  <span className="pay-caret" aria-hidden>{openPerson === p.userId ? "▾" : "▸"}</span> <strong>{p.name}</strong></button>
                {p.position && <div className="small muted">{p.position}</div>}</td>
              <td data-label={t("pay.earnedPeriod")} className="num">{formatUZS(p.earnedTiyin)}</td>
              <td data-label={t("pay.byStage")} className="small muted">{Object.entries(p.byStage).map(([s, v]) => `${t(`pay.stage.${s}`)}: ${formatUZS(v ?? 0)}`).join(" · ") || "—"}</td>
              <td data-label={t("pay.paidAll")} className="num">{formatUZS(p.paidTiyin)}</td>
              <td data-label={t("pay.owed")} className={`num${p.owedTiyin > 0 ? " owed" : ""}`}><strong>{formatUZS(p.owedTiyin)}</strong></td>
              <td className="col-actions">{canPay && p.owedTiyin > 0 && <button type="button" className="btn small"
                onClick={() => { setPay({ userId: p.userId, name: p.name, amount: som(p.owedTiyin), date: today, account: "CASH", note: "" }); setMsg(null); }}>{t("wh.pay")}</button>}</td>
            </tr>
            {openPerson === p.userId && (
              <tr className="pay-detail"><td colSpan={6}>
                {data.work.filter((w) => w.workerId === p.userId).length === 0 ? <p className="small muted" style={{ margin: 0 }}>{t("fin.empty")}</p> : (
                  <table className="pay-detail-table">
                    <thead><tr><th>{t("fin.date")}</th><th>{t("pay.stageCol")}</th><th>{t("orders.book")}</th><th className="num">{t("fin.amount")}</th></tr></thead>
                    <tbody>{data.work.filter((w) => w.workerId === p.userId).map((w) => (
                      <tr key={w.id} className={w.voided ? "voided" : ""}>
                        <td className="nowrap">{formatDate(w.date)}</td>
                        <td>{t(`pay.stage.${w.stage}`)}</td>
                        <td className="small">{w.stage === "MONTHLY" ? w.title : `${w.orderCode} · ${w.title} · ${w.copies} × ${w.pages} ${t("wh.pages")}`}{w.voided && w.voidReason ? ` · ${t("fin.voided")}: ${w.voidReason}` : ""}
                          {canDelete && w.stage === "MONTHLY" && !w.voided && (accVoid?.id === w.id
                            ? <span className="fin-void" style={{ marginTop: 4 }}>
                                <input type="text" autoFocus maxLength={500} placeholder={t("fin.voidReason")} value={accVoid.reason} onChange={(e) => setAccVoid({ id: w.id, reason: e.target.value })} />
                                <button type="button" className="btn small danger" disabled={busy || accVoid.reason.trim().length < 3} onClick={() => send({ action: "voidAccrual", id: w.id, reason: accVoid.reason }, () => setAccVoid(null))}>{t("fin.voidYes")}</button>
                                <button type="button" className="btn small secondary" onClick={() => setAccVoid(null)}>{t("orders.cancelBack")}</button>
                              </span>
                            : <> · <button type="button" className="link-btn" onClick={() => setAccVoid({ id: w.id, reason: "" })}>{t("pay.undo")}</button></>)}</td>
                        <td className="num"><strong>{formatUZS(w.amountTiyin)}</strong></td>
                      </tr>))}</tbody>
                    <tfoot><tr><td colSpan={3}>{t("pay.earnedPeriod")}</td><td className="num">{formatUZS(p.earnedTiyin)}</td></tr></tfoot>
                  </table>)}
                {canManage && (acc?.userId === p.userId ? (
                  <div className="fin-form-row pay-acc">
                    <div className="field"><label htmlFor="acc-m">{t("pay.accMonth")}</label><input id="acc-m" type="month" max={today.slice(0, 7)} value={acc.month} onChange={(e) => setAcc({ ...acc, month: e.target.value })} /></div>
                    <div className="field"><label htmlFor="acc-a">{t("fin.amount")}</label><input id="acc-a" type="text" inputMode="decimal" value={acc.amount} onChange={(e) => setAcc({ ...acc, amount: e.target.value })} /></div>
                    <div className="field"><label htmlFor="acc-n">{t("fin.note")}</label><input id="acc-n" type="text" maxLength={500} placeholder={t("pay.accNotePh")} value={acc.note} onChange={(e) => setAcc({ ...acc, note: e.target.value })} /></div>
                    <div className="wh-btns" style={{ alignSelf: "end" }}>
                      <button type="button" className="btn small" disabled={busy || !acc.month || !acc.amount.trim()} onClick={() => send({ action: "addAccrual", userId: acc.userId, month: acc.month, amount: acc.amount, note: acc.note || undefined }, () => setAcc(null))}>{t("books.save")}</button>
                      <button type="button" className="btn small secondary" onClick={() => setAcc(null)}>{t("orders.cancelBack")}</button>
                    </div>
                  </div>
                ) : <button type="button" className="link-btn small" style={{ marginTop: 8 }} onClick={() => setAcc({ userId: p.userId, month: today.slice(0, 7), amount: "", note: "" })}>+ {t("pay.accAdd")}</button>)}
              </td></tr>
            )}
            </Fragment>))}</tbody>
        </table></div>
      )}

      <h2>{t("pay.paymentsTitle")}</h2>
      {data.payments.length === 0 ? <div className="card muted">{t("fin.empty")}</div> : (
        <div className="table-wrap"><table className="stack stack-title fin-table">
          <thead><tr><th>{t("staff.colName")}</th><th>{t("fin.date")}</th><th className="num">{t("fin.amount")}</th><th>{t("fin.by")}</th><th /></tr></thead>
          <tbody>{data.payments.map((p) => (
            <tr key={p.id} className={p.voided ? "voided" : ""}>
              <td data-label={t("staff.colName")}><strong>{p.person}</strong>{p.note && <div className="small muted">{p.note}</div>}</td>
              <td data-label={t("fin.date")} className="nowrap">{formatDate(p.date)}</td>
              <td data-label={t("fin.amount")} className="num"><strong>{formatUZS(p.amountTiyin)}</strong></td>
              <td data-label={t("fin.by")} className="small muted">{p.by}</td>
              <td className="col-actions">{p.voided ? <span className="small muted">{t("fin.voided")}: {p.voidReason}</span> : canVoidPay && (voiding?.id === p.id
                ? <span className="fin-void">
                    <input type="text" autoFocus maxLength={500} placeholder={t("fin.voidReason")} value={voiding.reason} onChange={(e) => setVoiding({ id: p.id, reason: e.target.value })} />
                    <button type="button" className="btn small danger" disabled={busy || voiding.reason.trim().length < 3} onClick={() => send({ action: "voidPayment", id: p.id, reason: voiding.reason }, () => setVoiding(null))}>{t("fin.voidYes")}</button>
                    <button type="button" className="btn small secondary" onClick={() => setVoiding(null)}>{t("orders.cancelBack")}</button>
                  </span>
                : <button type="button" className="icon-btn" title={t("fin.void")} aria-label={t("fin.void")} onClick={() => setVoiding({ id: p.id, reason: "" })}><Icon name="trash" size={16} /></button>)}</td>
            </tr>))}</tbody>
        </table></div>
      )}
    </>
  );
}
