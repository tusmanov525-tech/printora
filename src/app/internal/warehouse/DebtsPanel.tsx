"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import Icon from "@/components/Icon";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { DebtRecord, Supplier } from "@/lib/services/warehouse";

type Data = { suppliers: Supplier[]; records: DebtRecord[]; debtTotalTiyin: number; expenseCategories: { id: string; name: string }[] };
type Form = { type: "pay"; s: Supplier } | { type: "add" } | { type: "edit"; s: Supplier } | null;
const som = (tiyin: number) => (tiyin / 100).toLocaleString("ru-RU").replace(/ /g, " ");

/** PO 18.11.2026 (024): «Mahsulotdan qarzlar» — what PRINTORA owes suppliers; pay in full or in part (goes to «Moliya»). */
export default function DebtsPanel({ data, canManage, canFinance, today, canDelete = canManage }: { data: Data; canManage: boolean; canFinance: boolean; today: string; canDelete?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [form, setForm] = useState<Form>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [voiding, setVoiding] = useState<{ id: string; reason: string } | null>(null);
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  const open = (x: Form) => {
    setForm(x); setMsg(null);
    if (x?.type === "pay") setF({ amount: som(x.s.debtTiyin), date: today, account: "CASH", categoryId: "", note: "" });
    else if (x?.type === "edit") setF({ name: x.s.name, phone: x.s.phone ?? "", note: x.s.note ?? "", isActive: x.s.isActive ? "1" : "" });
    else setF({ name: "", phone: "", note: "" });
  };
  async function send(body: Record<string, unknown>, after?: () => void) {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/warehouse", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") });
    after?.();
    router.refresh();
  }
  const input = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={`d-${k}`}>{label}</label><input id={`d-${k}`} type="text" value={f[k] ?? ""} onChange={(e) => set(k, e.target.value)} {...props} /></div>
  );
  const owing = data.suppliers.filter((s) => s.debtTiyin > 0).length;

  return (
    <>
      <p className="small muted" style={{ marginTop: -6 }}>{t("wh.debtsHint")}</p>
      <div className="fin-totals">
        <div className="card"><div className="small muted">{t("wh.debtTotal")}</div><div className={`fin-balance${data.debtTotalTiyin > 0 ? " owed" : ""}`}>{formatUZS(data.debtTotalTiyin)}</div>
          <div className="small muted">{t("wh.debtSuppliers", { n: owing })}</div></div>
      </div>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {canManage && !form && <div className="fin-actions"><button type="button" className="btn secondary" onClick={() => open({ type: "add" })}>+ {t("wh.newSupplier")}</button></div>}

      {form && (
        <section className="card fin-form">
          <h2>{form.type === "pay" ? t("wh.payTitle", { who: form.s.name }) : form.type === "add" ? t("wh.newSupplier") : form.s.name}</h2>
          {form.type === "pay" && <p className="small muted" style={{ marginTop: 0 }}>{t("wh.payHint", { debt: formatUZS(form.s.debtTiyin) })}</p>}
          <div className="fin-form-row">
            {form.type === "pay" ? <>
              {input("amount", t("fin.amount"), { inputMode: "decimal", autoFocus: true })}
              {input("date", t("fin.date"), { type: "date", max: today })}
              <div className="field"><label htmlFor="d-acc">{t("fin.paidFrom")}</label>
                <select id="d-acc" value={f.account} onChange={(e) => set("account", e.target.value)}>
                  {(["CASH", "BANK", "CARD"] as const).map((a) => <option key={a} value={a}>{t(`fin.acc.${a}`)}</option>)}
                </select></div>
              <div className="field"><label htmlFor="d-cat">{t("fin.category")}</label>
                <select id="d-cat" value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                  <option value="">{t("fin.chooseCategory")}</option>
                  {data.expenseCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select></div>
            </> : <>
              {input("name", t("wh.supplierName"), { maxLength: 120, placeholder: t("wh.supplierPh"), autoFocus: true })}
              {input("phone", t("admin.customers.phone"), { type: "tel", maxLength: 30, placeholder: "90 123 45 67" })}
            </>}
          </div>
          {input("note", t("fin.note"), { maxLength: form.type === "pay" ? 500 : 300 })}
          {form.type === "edit" && <label className="switch"><input type="checkbox" checked={!!f.isActive} onChange={(e) => set("isActive", e.target.checked ? "1" : "")} /><span>{t("wh.supplierActive")}</span></label>}
          <div className="status-buttons">
            <button type="button" className="btn" disabled={busy} onClick={() => form.type === "pay"
              ? send({ action: "paySupplier", supplierId: form.s.id, amount: f.amount, date: f.date, account: f.account, categoryId: f.categoryId, note: f.note || undefined }, () => setForm(null))
              : form.type === "add" ? send({ action: "addSupplier", name: f.name, phone: f.phone || undefined, note: f.note || undefined }, () => setForm(null))
              : send({ action: "editSupplier", id: form.s.id, name: f.name, phone: f.phone || undefined, note: f.note || undefined, isActive: !!f.isActive }, () => setForm(null))}>
              {busy ? "…" : form.type === "pay" ? t("wh.payYes") : t("books.save")}</button>
            <button type="button" className="btn secondary" onClick={() => setForm(null)}>{t("orders.cancelBack")}</button>
          </div>
        </section>
      )}

      {data.suppliers.length === 0 ? <div className="card muted">{t("wh.noSuppliers")}</div> : (
        <div className="table-wrap"><table className="stack stack-title wh-table">
          <thead><tr><th>{t("wh.supplier")}</th><th className="num">{t("wh.credited")}</th><th className="num">{t("wh.paid")}</th><th className="num">{t("wh.debt")}</th><th /></tr></thead>
          <tbody>{data.suppliers.map((s) => (
            <tr key={s.id} className={s.isActive ? "" : "muted"}>
              <td data-label={t("wh.supplier")}><strong>{s.name}</strong>{s.phone && <div className="small muted">{s.phone}</div>}{s.note && <div className="small muted">{s.note}</div>}</td>
              <td data-label={t("wh.credited")} className="num">{formatUZS(s.creditTiyin)}</td>
              <td data-label={t("wh.paid")} className="num">{formatUZS(s.paidTiyin)}</td>
              <td data-label={t("wh.debt")} className={`num${s.debtTiyin > 0 ? " owed" : ""}`}><strong>{formatUZS(s.debtTiyin)}</strong></td>
              <td className="col-actions"><span className="wh-btns">
                {canManage && canFinance && s.debtTiyin > 0 && <button type="button" className="btn small" onClick={() => open({ type: "pay", s })}>{t("wh.pay")}</button>}
                {canManage && <button type="button" className="icon-btn edit" title={t("wh.act.edit")} aria-label={t("wh.act.edit")} onClick={() => open({ type: "edit", s })}><Icon name="edit" size={16} /></button>}
              </span></td>
            </tr>))}</tbody>
        </table></div>
      )}
      {canManage && !canFinance && data.debtTotalTiyin > 0 && <p className="small muted">{t("wh.payNeedsFinance")}</p>}

      <h2>{t("wh.history")}</h2>
      {data.records.length === 0 ? <div className="card muted">{t("fin.empty")}</div> : (
        <div className="table-wrap"><table className="stack stack-title fin-table">
          <thead><tr><th>{t("wh.supplier")}</th><th>{t("fin.date")}</th><th>{t("wh.what")}</th><th className="num">{t("fin.amount")}</th><th>{t("fin.by")}</th><th /></tr></thead>
          <tbody>{data.records.map((r) => (
            <tr key={r.type + r.id} className={r.voidedAt ? "voided" : ""}>
              <td data-label={t("wh.supplier")}><strong>{r.supplierName}</strong> <span className={`badge ${r.type === "PAYMENT" ? "ok" : "danger-soft"}`}>{t(`wh.rec.${r.type}`)}</span></td>
              <td data-label={t("fin.date")} className="nowrap">{formatDate(r.date)}</td>
              <td data-label={t("wh.what")} className="small">{r.type === "CREDIT" ? r.what : t("wh.paidFrom", { acc: t(`fin.acc.${r.account}`) })}{r.note && <> · {r.note}</>}</td>
              <td data-label={t("fin.amount")} className="num"><strong>{r.type === "PAYMENT" ? "−" : "+"}{formatUZS(r.amountTiyin)}</strong></td>
              <td data-label={t("fin.by")} className="small muted">{r.by}</td>
              <td className="col-actions">{r.voidedAt ? <span className="small muted">{t("fin.voided")}: {r.voidReason}</span>
                : r.type === "CREDIT" ? <span className="small muted">{t("wh.voidInWarehouse")}</span>
                : canDelete && canFinance && (voiding?.id === r.id
                  ? <span className="fin-void">
                      <input type="text" autoFocus maxLength={500} placeholder={t("fin.voidReason")} value={voiding.reason} onChange={(e) => setVoiding({ id: r.id, reason: e.target.value })} />
                      <button type="button" className="btn small danger" disabled={busy || voiding.reason.trim().length < 3} onClick={() => send({ action: "voidPayment", id: r.id, reason: voiding.reason }, () => setVoiding(null))}>{t("fin.voidYes")}</button>
                      <button type="button" className="btn small secondary" onClick={() => setVoiding(null)}>{t("orders.cancelBack")}</button>
                    </span>
                  : <button type="button" className="icon-btn" title={t("fin.void")} aria-label={t("fin.void")} onClick={() => setVoiding({ id: r.id, reason: "" })}><Icon name="trash" size={16} /></button>)}</td>
            </tr>))}</tbody>
        </table></div>
      )}
    </>
  );
}
