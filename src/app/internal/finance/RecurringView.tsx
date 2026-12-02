"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { RecurringItem } from "@/lib/services/recurring";

type Acc = "CASH" | "BANK" | "CARD";
const ACCS: Acc[] = ["CASH", "BANK", "CARD"];
interface Form { name: string; categoryId: string; amount: string; account: Acc; day: string }
const blank: Form = { name: "", categoryId: "", amount: "", account: "CASH", day: "5" };

/** 066: «Doimiy xarajatlar» — the list, this month's state of each, «To‘landi», add / change / stop */
export default function RecurringView({ items, categories, canManage, today }: { items: RecurringItem[]; categories: { id: string; name: string }[]; canManage: boolean; today: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; mode: "pay" | "prev" | "edit" } | null>(null);
  const [adding, setAdding] = useState(false);

  async function send(body: Record<string, unknown>, done?: () => void) {
    setBusy(true); setErr(null);
    const res = await callApi("/api/v1/internal/recurring", body);
    setBusy(false);
    if (!res.ok) return setErr([res.error.message, ...Object.values(res.error.details ?? {}).flat()].join(" · "));
    done?.(); router.refresh();
  }
  const due = items.filter((i) => i.status === "TODAY" || i.status === "LATE" || i.prevUnpaid);
  const monthTotal = items.filter((i) => i.isActive && i.status !== "LATER").reduce((s, i) => s + (i.paid?.amountTiyin ?? i.amountTiyin), 0);
  const paidTotal = items.reduce((s, i) => s + (i.paid?.amountTiyin ?? 0), 0);

  return (
    <section className="card budget-card">
      <div className="budget-head">
        <div><h2 style={{ margin: 0 }}>{t("rec.title")}</h2><p className="small muted" style={{ margin: "4px 0 0" }}>{t("rec.hint")}</p></div>
        {canManage && !adding && <button type="button" className="btn small" onClick={() => { setAdding(true); setOpen(null); setErr(null); }}>+ {t("rec.add")}</button>}
      </div>
      {due.length > 0 && <p className="rec-alert">{t("rec.dueNow", { n: due.length })}</p>}
      {err && <p className="small warn-text" role="alert">{err}</p>}
      {adding && <EditForm start={blank} categories={categories} busy={busy} submit={t("rec.add")}
        onCancel={() => setAdding(false)} onSave={(f) => send({ action: "add", ...f }, () => setAdding(false))} />}
      {items.length === 0 ? <p className="muted">{t("rec.empty")}</p> : (
        <div className="table-wrap"><table className="stack stack-title rec-table">
          <thead><tr><th>{t("rec.name")}</th><th className="num">{t("rec.amount")}</th><th>{t("rec.day")}</th><th>{t("rec.state")}</th>{canManage && <th />}</tr></thead>
          <tbody>{items.map((i) => (
            <tr key={i.id} className={`rec-${i.status.toLowerCase()}`}>
              <td data-label={t("rec.name")}><strong>{i.name}</strong><div className="small muted">{i.categoryName} · {t(`fin.acc.${i.account}`)}</div></td>
              <td data-label={t("rec.amount")} className="num">{formatUZS(i.amountTiyin)}</td>
              <td data-label={t("rec.day")}>{t("rec.everyMonth", { d: i.day })}</td>
              <td data-label={t("rec.state")}>
                <StateText i={i} />
                {i.prevUnpaid && <div className="rec-state late">🔴 {t("rec.prevUnpaid", { m: formatDate(i.prevUnpaid.dueDate) })}</div>}
                {open?.id === i.id && open.mode === "prev" && i.prevUnpaid && (
                  <PayForm i={i} today={today} min={i.prevUnpaid.month} busy={busy} onCancel={() => setOpen(null)}
                    onPay={(p) => send({ action: "pay", id: i.id, ...p, forPrev: true }, () => setOpen(null))} />
                )}
                {open?.id === i.id && open.mode === "pay" && (
                  <PayForm i={i} today={today} busy={busy} onCancel={() => setOpen(null)}
                    onPay={(p) => send({ action: "pay", id: i.id, ...p }, () => setOpen(null))} />
                )}
              </td>
              {canManage && <td className="rec-actions">
                {i.isActive && !i.paid && i.status !== "LATER" && open?.id !== i.id &&
                  <button type="button" className="btn small" disabled={busy} onClick={() => { setOpen({ id: i.id, mode: "pay" }); setErr(null); }}>{t("rec.pay")}</button>}
                {i.prevUnpaid && open?.id !== i.id &&
                  <button type="button" className="btn small" disabled={busy} onClick={() => { setOpen({ id: i.id, mode: "prev" }); setErr(null); }}>{t("rec.payPrev")}</button>}
                {open?.id !== i.id && <button type="button" className="btn small secondary" disabled={busy} onClick={() => { setOpen({ id: i.id, mode: "edit" }); setAdding(false); setErr(null); }}>{t("rec.edit")}</button>}
              </td>}
            </tr>
          ))}</tbody>
          <tfoot><tr><td>{t("rec.total")}</td><td className="num">{formatUZS(monthTotal)}</td><td colSpan={canManage ? 3 : 2} className="small muted">{t("rec.paidTotal", { sum: formatUZS(paidTotal) })}</td></tr></tfoot>
        </table></div>
      )}
      {open?.mode === "edit" && (() => {
        const i = items.find((x) => x.id === open.id);
        if (!i) return null;
        return (
          <div className="rec-editbox">
            <h3 style={{ margin: "0 0 8px" }}>{i.name}</h3>
            <EditForm start={{ name: i.name, categoryId: i.categoryId, amount: String(i.amountTiyin / 100), account: i.account, day: String(i.day) }}
              categories={categories.some((c) => c.id === i.categoryId) ? categories : [{ id: i.categoryId, name: i.categoryName }, ...categories]}
              busy={busy} submit={t("books.save")} onCancel={() => setOpen(null)}
              onSave={(f) => send({ action: "edit", id: i.id, ...f }, () => setOpen(null))} />
            <button type="button" className="btn small secondary" style={{ marginTop: 8 }} disabled={busy}
              onClick={() => send({ action: "toggle", id: i.id, isActive: !i.isActive }, () => setOpen(null))}>{i.isActive ? t("rec.stop") : t("rec.resume")}</button>
            {i.isActive && <p className="small muted" style={{ margin: "6px 0 0" }}>{t("rec.stopHint")}</p>}
          </div>
        );
      })()}
    </section>
  );
}

function StateText({ i }: { i: RecurringItem }) {
  switch (i.status) {
    case "PAID": return <span className="rec-state ok">✅ {t("rec.paid", { sum: formatUZS(i.paid!.amountTiyin), date: formatDate(i.paid!.date) })}</span>;
    case "TODAY": return <span className="rec-state warn">🟡 {t("rec.today")}</span>;
    case "LATE": return <span className="rec-state late">🔴 {t("rec.late", { n: i.lateDays, date: formatDate(i.dueDate) })}</span>;
    case "UPCOMING": return <span className="rec-state">{t("rec.upcoming", { date: formatDate(i.dueDate) })}</span>;
    case "LATER": return <span className="rec-state muted">{t("rec.later")}</span>;
    default: return <span className="rec-state muted">{t("rec.stopped")}</span>;
  }
}

function PayForm({ i, today, min, busy, onPay, onCancel }: { i: RecurringItem; today: string; min?: string; busy: boolean; onPay: (p: { amount: string; account: Acc; date: string }) => void; onCancel: () => void }) {
  const [amount, setAmount] = useState(String(i.amountTiyin / 100));
  const [account, setAccount] = useState<Acc>(i.account);
  const [date, setDate] = useState(today);
  return (
    <div className="rec-pay">
      <label>{t("rec.amount")}<input type="text" inputMode="numeric" maxLength={16} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d\s]/g, ""))} /></label>
      <label>{t("rec.account")}<select value={account} onChange={(e) => setAccount(e.target.value as Acc)}>{ACCS.map((a) => <option key={a} value={a}>{t(`fin.acc.${a}`)}</option>)}</select></label>
      <label>{t("rec.date")}<input type="date" value={date} min={min ?? today.slice(0, 8) + "01"} max={today} onChange={(e) => setDate(e.target.value)} /></label>
      <span className="rec-pay-btns">
        <button type="button" className="btn small" disabled={busy || !amount.trim()} onClick={() => onPay({ amount, account, date })}>{t("rec.confirm")}</button>
        <button type="button" className="btn small secondary" disabled={busy} onClick={onCancel}>{t("rec.cancel")}</button>
      </span>
      <span className="small muted">{t("rec.payHint")}</span>
    </div>
  );
}

function EditForm({ start, categories, busy, submit, onSave, onCancel }: { start: Form; categories: { id: string; name: string }[]; busy: boolean; submit: string; onSave: (f: Form) => void; onCancel: () => void }) {
  const [f, setF] = useState<Form>(start);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const ok = f.name.trim().length >= 2 && f.categoryId && f.amount.trim() && Number(f.day) >= 1 && Number(f.day) <= 31;
  return (
    <div className="rec-form">
      <label>{t("rec.name")}<input type="text" maxLength={60} placeholder={t("rec.namePh")} value={f.name} onChange={set("name")} /></label>
      <label>{t("rec.type")}<select value={f.categoryId} onChange={set("categoryId")}>
        <option value="">{t("fin.chooseCategory")}</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <label>{t("rec.amountSom")}<input type="text" inputMode="numeric" maxLength={16} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d\s]/g, "") })} /></label>
      <label>{t("rec.dayLabel")}<input type="number" min={1} max={31} value={f.day} onChange={set("day")} /></label>
      <label>{t("rec.account")}<select value={f.account} onChange={set("account")}>{ACCS.map((a) => <option key={a} value={a}>{t(`fin.acc.${a}`)}</option>)}</select></label>
      <span className="rec-pay-btns">
        <button type="button" className="btn small" disabled={busy || !ok} onClick={() => onSave({ ...f, amount: f.amount.replace(/\s/g, "") })}>{submit}</button>
        <button type="button" className="btn small secondary" disabled={busy} onClick={onCancel}>{t("rec.cancel")}</button>
      </span>
    </div>
  );
}
