"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import Icon from "@/components/Icon";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { AccountCode, Entry, FinanceData } from "@/lib/services/finance";
import FinanceTabs from "./FinanceTabs";
import { DateField } from "@/components/DateField";

type Tab = "cash" | "income" | "expense" | "types";
const ACCOUNTS: AccountCode[] = ["CASH", "BANK", "CARD"];
const accName = (c: AccountCode | null) => (c ? t(`fin.acc.${c}`) : "—");
const money = (n: number) => formatUZS(n);

/** PO 18.11.2026 (022): «Moliya» — Kassa (balances, transfers, starting balance), Kirim, Chiqim. */
type StaffOwed = { id: string; name: string; position: string | null; owedTiyin: number };
export default function FinancePanel({ data, tab, canManage, canDelete = canManage, today, staff = [], canPay = false, cashExtra }: { cashExtra?: React.ReactNode; data: FinanceData; tab: Tab; canManage: boolean; canDelete?: boolean; today: string; staff?: StaffOwed[]; canPay?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [form, setForm] = useState<null | "income" | "expense" | "transfer" | "opening">(null);
  const [f, setF] = useState({ account: "CASH" as AccountCode, toAccount: "BANK" as AccountCode, categoryId: "", amount: "", date: today, note: "", userId: "" });
  const [voiding, setVoiding] = useState<{ id: string; reason: string } | null>(null);
  const [newCat, setNewCat] = useState<Record<string, string>>({ INCOME: "", EXPENSE: "" });

  async function send(body: Record<string, unknown>, after?: () => void, url = "/api/v1/internal/finance") {
    setBusy(true); setMsg(null);
    const r = await callApi(url, body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") });
    after?.();
    router.refresh();
  }
  const openForm = (k: typeof form, patch: Partial<typeof f> = {}) => { setForm(k); setMsg(null); setF({ account: "CASH", toAccount: "BANK", categoryId: "", amount: "", date: today, note: "", userId: "", ...patch }); };
  const cats = (kind: "INCOME" | "EXPENSE") => data.categories.filter((c) => c.kind === kind);
  // PO 27.11.2026: a salary payment says whom it was paid to — it is recorded in «Ish haqi» (and here, as an expense)
  const salary = form === "expense" && data.categories.find((c) => c.id === f.categoryId)?.name === "Ish haqi";
  const person = staff.find((x) => x.id === f.userId);
  const submit = () => salary
    ? send({ action: "pay", userId: f.userId, amount: f.amount, date: f.date, account: f.account, note: f.note || undefined }, () => setForm(null), "/api/v1/internal/payroll")
    : send({ action: form, account: f.account, toAccount: f.toAccount, categoryId: f.categoryId, amount: f.amount, date: f.date, note: f.note || undefined }, () => setForm(null));

  const formCard = form && (
    <section className="card fin-form">
      <h2>{t(`fin.form.${form}`)}</h2>
      <div className="fin-form-row">
        <div className="field"><label htmlFor="fin-acc">{form === "transfer" ? t("fin.from") : form === "expense" ? t("fin.paidFrom") : t("fin.kassa")}</label>
          <select id="fin-acc" value={f.account} onChange={(e) => setF({ ...f, account: e.target.value as AccountCode })}>
            {ACCOUNTS.map((a) => <option key={a} value={a}>{accName(a)}</option>)}
          </select></div>
        {form === "transfer" && (
          <div className="field"><label htmlFor="fin-to">{t("fin.to")}</label>
            <select id="fin-to" value={f.toAccount} onChange={(e) => setF({ ...f, toAccount: e.target.value as AccountCode })}>
              {ACCOUNTS.filter((a) => a !== f.account).map((a) => <option key={a} value={a}>{accName(a)}</option>)}
            </select></div>
        )}
        {(form === "income" || form === "expense") && (
          <div className="field"><label htmlFor="fin-cat">{t("fin.category")}</label>
            <select id="fin-cat" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
              <option value="">{t("fin.chooseCategory")}</option>
              {cats(form === "income" ? "INCOME" : "EXPENSE").filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></div>
        )}
        {salary && (
          <div className="field"><label htmlFor="fin-who">{t("fin.salaryWho")}</label>
            <select id="fin-who" value={f.userId} onChange={(e) => { const p = staff.find((x) => x.id === e.target.value); setF({ ...f, userId: e.target.value, amount: f.amount || (p && p.owedTiyin > 0 ? String(p.owedTiyin / 100) : "") }); }}>
              <option value="">{t("fin.salaryChoose")}</option>
              {staff.map((x) => <option key={x.id} value={x.id}>{x.name}{x.position ? ` · ${x.position}` : ""} — {t("fin.salaryOwed", { sum: formatUZS(x.owedTiyin) })}</option>)}
            </select></div>
        )}
        <div className="field"><label htmlFor="fin-sum">{t("fin.amount")}</label>
          <input id="fin-sum" type="text" inputMode="decimal" placeholder="0" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
        <div className="field"><label htmlFor="fin-date">{t("fin.date")}</label>
          <DateField id="fin-date" max={today} value={f.date} onChange={(v) => setF({ ...f, date: v })} /></div>
      </div>
      <div className="field"><label htmlFor="fin-note">{t("fin.note")}</label>
        <input id="fin-note" type="text" maxLength={500} placeholder={t(`fin.notePh.${form}`)} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      {form === "opening" && <p className="small muted" style={{ marginTop: 0 }}>{t("fin.openingHint")}</p>}
      {salary && <p className="small muted" style={{ marginTop: 0 }}>{person ? t("fin.salaryHint", { sum: formatUZS(person.owedTiyin) }) : t("fin.salaryHint0")}</p>}
      {salary && !canPay && <div className="alert dev">{t("fin.salaryNoRight")}</div>}
      <div className="status-buttons">
        <button type="button" className="btn" disabled={busy || !f.amount.trim() || ((form === "income" || form === "expense") && !f.categoryId) || (salary && (!f.userId || !canPay))} onClick={submit}>{busy ? "…" : t("books.save")}</button>
        <button type="button" className="btn secondary" onClick={() => setForm(null)}>{t("orders.cancelBack")}</button>
      </div>
    </section>
  );

  const voidCell = (e: Entry) => e.voidedAt
    ? <span className="small muted" title={e.voidReason ?? ""}>{t("fin.voided")}: {e.voidReason}</span>
    : canDelete && (voiding?.id === e.id
      ? <span className="fin-void">
          <input type="text" autoFocus maxLength={500} placeholder={t("fin.voidReason")} value={voiding.reason} onChange={(ev) => setVoiding({ id: e.id, reason: ev.target.value })} />
          <button type="button" className="btn small danger" disabled={busy || voiding.reason.trim().length < 3} onClick={() => send({ action: "void", id: e.id, reason: voiding.reason }, () => setVoiding(null))}>{t("fin.voidYes")}</button>
          <button type="button" className="btn small secondary" onClick={() => setVoiding(null)}>{t("orders.cancelBack")}</button>
        </span>
      : <button type="button" className="icon-btn" title={t("fin.void")} aria-label={t("fin.void")} onClick={() => setVoiding({ id: e.id, reason: "" })}><Icon name="trash" size={16} /></button>);

  const period = (
    <form className="fin-period" action="/internal/finance">
      <input type="hidden" name="tab" value={tab} />
      <div className="field"><label htmlFor="fin-from">{t("rep.from")}</label><DateField id="fin-from" name="from" defaultValue={data.range.from} max={today} /></div>
      <div className="field"><label htmlFor="fin-to2">{t("rep.to")}</label><DateField id="fin-to2" name="to" defaultValue={data.range.to} max={today} /></div>
      <button className="btn secondary">{t("rep.show")}</button>
    </form>
  );

  const categoriesCard = (kind: "INCOME" | "EXPENSE") => (
    <section className="card fin-cats">
      <h2 style={{ marginTop: 0 }}>{t(kind === "EXPENSE" ? "fin.typesExpense" : "fin.typesIncome")} <span className="tab-count">{cats(kind).filter((c) => c.isActive).length}</span></h2>
      <ul className="fin-cat-list">
        {cats(kind).map((c) => (
          <li key={c.id} className={c.isActive ? "" : "muted"}>
            <span>{c.name}</span>
            {canManage && <button type="button" className="btn small secondary" disabled={busy} onClick={() => send({ action: "toggleCategory", id: c.id, isActive: !c.isActive })}>
              {c.isActive ? t("fin.hide") : t("fin.show")}</button>}
          </li>
        ))}
      </ul>
      {canManage && <div className="fin-cat-add">
        <input type="text" maxLength={60} placeholder={t("fin.newCategory")} value={newCat[kind]} onChange={(e) => setNewCat({ ...newCat, [kind]: e.target.value })} />
        <button type="button" className="btn small" disabled={busy || newCat[kind].trim().length < 2} onClick={() => send({ action: "addCategory", kind, name: newCat[kind] }, () => setNewCat({ ...newCat, [kind]: "" }))}>{t("fin.add")}</button>
      </div>}
      <p className="small muted" style={{ marginBottom: 0 }}>{t("fin.categoriesHint")}</p>
    </section>
  );

  const totalCash = data.accounts.reduce((s, a) => s + a.balanceTiyin, 0);
  const moves = data.entries.filter((e) => e.kind === "TRANSFER" || e.kind === "OPENING");
  const incomes = data.entries.filter((e) => e.kind === "INCOME");
  const expenses = data.entries.filter((e) => e.kind === "EXPENSE");
  type Row = { key: string; date: string; who: React.ReactNode; account: AccountCode; amount: number; entry?: Entry };
  const incomeRows: Row[] = [
    ...data.payments.map((p) => ({ key: "p" + p.id, date: p.date, account: p.account, amount: p.amountTiyin,
      who: p.advance
        ? <><span className={`badge ${p.advance === "IN" ? "ok" : "warn"}`}>{t(p.advance === "IN" ? "adv.finIn" : "adv.finRefund")}</span> <Link href={`/internal/customers/${p.orgId}`}>{p.orgName}</Link></>
        : <><span className="badge ok">{t("fin.customerPayment")}</span> <Link href={`/internal/orders/${p.orderId}`}>{p.orderCode}</Link> · {p.orgName}</> })),
    ...incomes.map((e) => ({ key: "e" + e.id, date: e.date, account: e.account, amount: e.amountTiyin, entry: e,
      who: <><span className="badge">{e.categoryName}</span>{e.note ? <> · {e.note}</> : null}</> })),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  return (
    <>
      <FinanceTabs tab={tab} from={data.range.from} to={data.range.to} />
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}

      {tab === "cash" && (<>
        <div className="fin-accounts">
          {data.accounts.map((a) => (
            <section key={a.code} className="card fin-acc">
              <div className="small muted">{accName(a.code)}</div>
              <div className={`fin-balance${a.balanceTiyin < 0 ? " owed" : ""}`}>{money(a.balanceTiyin)}</div>
              {a.hasOpening
                ? <div className="small muted">{t("fin.openingWas", { sum: money(a.openingTiyin ?? 0) })}</div>
                : canManage && <button type="button" className="btn small secondary" onClick={() => openForm("opening", { account: a.code })}>{t("fin.enterOpening")}</button>}
            </section>
          ))}
          <section className="card fin-acc fin-total">
            <div className="small">{t("fin.totalCash")}</div>
            <div className="fin-balance">{money(totalCash)}</div>
          </section>
        </div>
        <p className="small muted">{t("fin.cashHint")}</p>
        {cashExtra}
        {canManage && !form && <div className="fin-actions"><button type="button" className="btn" onClick={() => openForm("transfer")}>{t("fin.form.transfer")}</button></div>}
        {form && formCard}
        <h2>{t("fin.moves")}</h2>
        {period}
        {moves.length === 0 ? <div className="card muted">{t("fin.empty")}</div> : (
          <div className="table-wrap"><table className="stack stack-title fin-table">
            <thead><tr><th>{t("fin.what")}</th><th>{t("fin.date")}</th><th className="num">{t("fin.amount")}</th><th>{t("fin.by")}</th><th /></tr></thead>
            <tbody>{moves.map((e) => (
              <tr key={e.id} className={e.voidedAt ? "voided" : ""}>
                <td data-label={t("fin.what")}><strong>{e.kind === "OPENING" ? t("fin.opening", { acc: accName(e.account) }) : `${accName(e.account)} → ${accName(e.toAccount)}`}</strong>{e.note && <div className="small muted">{e.note}</div>}</td>
                <td data-label={t("fin.date")} className="nowrap">{formatDate(e.date)}</td>
                <td data-label={t("fin.amount")} className="num"><strong>{money(e.amountTiyin)}</strong></td>
                <td data-label={t("fin.by")} className="small muted">{e.by}</td>
                <td className="col-actions">{voidCell(e)}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </>)}

      {tab === "income" && (<>
        {period}
        <div className="fin-totals">
          <div className="card"><div className="small muted">{t("fin.incomeTotal")}</div><div className="fin-balance">{money(data.totals.incomeTiyin)}</div></div>
          <div className="card"><div className="small muted">{t("fin.fromCustomers")}</div><div className="fin-sum">{money(data.totals.paymentsTiyin)}</div></div>
          <div className="card"><div className="small muted">{t("fin.otherIncome")}</div><div className="fin-sum">{money(data.totals.otherIncomeTiyin)}</div></div>
        </div>
        <p className="small muted">{t("fin.incomeHint")}</p>
        {canManage && !form && <div className="fin-actions"><button type="button" className="btn" onClick={() => openForm("income")}>+ {t("fin.form.income")}</button></div>}
        {form && formCard}
        {incomeRows.length === 0 ? <div className="card muted">{t("fin.empty")}</div> : (
          <div className="table-wrap"><table className="stack stack-title fin-table">
            <thead><tr><th>{t("fin.what")}</th><th>{t("fin.date")}</th><th>{t("fin.kassa")}</th><th className="num">{t("fin.amount")}</th><th /></tr></thead>
            <tbody>{incomeRows.map((r) => (
              <tr key={r.key} className={r.entry?.voidedAt ? "voided" : ""}>
                <td data-label={t("fin.what")}>{r.who}</td>
                <td data-label={t("fin.date")} className="nowrap">{formatDate(r.date)}</td>
                <td data-label={t("fin.kassa")}>{accName(r.account)}</td>
                <td data-label={t("fin.amount")} className="num"><strong>{money(r.amount)}</strong></td>
                <td className="col-actions">{r.entry ? voidCell(r.entry) : null}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </>)}

      {tab === "expense" && (<>
        {period}
        <div className="fin-totals">
          <div className="card"><div className="small muted">{t("fin.expenseTotal")}</div><div className="fin-balance owed">{money(data.totals.expenseTiyin)}</div></div>
          {data.totals.byCategory.length > 0 && (
            <div className="card fin-bycat">
              <div className="small muted">{t("fin.byCategory")}</div>
              {data.totals.byCategory.map((c) => <div key={c.name} className="fin-bycat-row"><span>{c.name}</span><strong>{money(c.tiyin)}</strong></div>)}
            </div>
          )}
        </div>
        {canManage && !form && <div className="fin-actions"><button type="button" className="btn" onClick={() => openForm("expense")}>+ {t("fin.form.expense")}</button></div>}
        {form && formCard}
        {expenses.length === 0 ? <div className="card muted">{t("fin.empty")}</div> : (
          <div className="table-wrap"><table className="stack stack-title fin-table">
            <thead><tr><th>{t("fin.category")}</th><th>{t("fin.date")}</th><th>{t("fin.paidFrom")}</th><th className="num">{t("fin.amount")}</th><th>{t("fin.by")}</th><th /></tr></thead>
            <tbody>{expenses.map((e) => (
              <tr key={e.id} className={e.voidedAt ? "voided" : ""}>
                <td data-label={t("fin.category")}><strong>{e.categoryName}</strong>{e.note && <div className="small muted">{e.note}</div>}</td>
                <td data-label={t("fin.date")} className="nowrap">{formatDate(e.date)}</td>
                <td data-label={t("fin.paidFrom")}>{accName(e.account)}</td>
                <td data-label={t("fin.amount")} className="num"><strong>{money(e.amountTiyin)}</strong></td>
                <td data-label={t("fin.by")} className="small muted">{e.by}</td>
                <td className="col-actions">{voidCell(e)}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </>)}

      {tab === "types" && <div className="fin-types">{categoriesCard("EXPENSE")}{categoriesCard("INCOME")}</div>}
    </>
  );
}
