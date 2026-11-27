"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatDate, formatDateTime } from "@/lib/date";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import { DateField } from "@/components/DateField";

interface P {
  id: string; amountTiyin: number; method: "CASH" | "BANK_TRANSFER" | "CARD"; paidOn: string; note: string | null; createdAt: Date | string;
  by: string | null; voidedAt: Date | string | null; voidReason: string | null; voidedBy: string | null;
}
const METHODS = ["CASH", "BANK_TRANSFER", "CARD"] as const;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());

/**
 * Step 4 (D-41): payments of one order with paid / remaining. PRINTORA staff with payments.manage can add a payment
 * (never above the remaining amount) and void a wrong one with a reason; customers see the same figures read-only.
 */
export default function PaymentsPanel({ orderId, status, totalTiyin, inDebt, paidTiyin, remainingTiyin, payments, canManage, canVoid = canManage }: {
  orderId: string; status: string; totalTiyin: number; inDebt: boolean; paidTiyin: number; remainingTiyin: number; payments: P[]; canManage: boolean; /** 036: voiding is the «O‘chirish» right */ canVoid?: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState({ amount: "", method: "CASH", paidOn: today(), note: "" });
  const [voiding, setVoiding] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  async function addPayment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setErrors({});
    const r = await callApi(`/api/v1/internal/orders/${orderId}/payments`, form);
    setBusy(false);
    if (!r.ok) { setErrors(r.error.details ?? {}); return setError(r.error.message); }
    setForm({ amount: "", method: "CASH", paidOn: today(), note: "" });
    router.refresh();
  }
  async function voidIt(e: React.FormEvent) {
    e.preventDefault();
    if (!voiding) return;
    setBusy(true); setError(null);
    const r = await callApi(`/api/v1/internal/payments/${voiding}/void`, { reason });
    setBusy(false);
    if (!r.ok) { const d = r.error.details ? Object.values(r.error.details).flat()[0] : null; return setError(d ?? r.error.message); }
    setVoiding(null); setReason("");
    router.refresh();
  }

  return (
    <div className="payments">
      <h2>{t("payments.title")}</h2>
      <dl className="kv money">
        <dt>{t("payments.total")}</dt><dd>{formatUZS(totalTiyin)}</dd>
        <dt>{t("payments.paid")}</dt><dd>{formatUZS(paidTiyin)}</dd>
        <dt>{t("payments.remaining")}</dt>
        <dd className={inDebt && remainingTiyin > 0 ? "owed" : ""}><strong>{formatUZS(remainingTiyin)}</strong>{inDebt && remainingTiyin === 0 && <span className="badge ok" style={{ marginLeft: 8 }}>{t("payments.fullyPaid")}</span>}</dd>
      </dl>
      {!inDebt && <p className="small muted">{status === "CANCELLED" ? t("payments.cancelledNote") : t("payments.notInDebt")}</p>}

      {payments.length === 0 ? <p className="small muted">{t("payments.empty")}</p> : (
        <ul className="pay-list">
          {payments.map((p) => (
            <li key={p.id} className={p.voidedAt ? "voided" : ""}>
              <div className="pay-row">
                <strong>{formatUZS(p.amountTiyin)}</strong>
                <span className="small muted">{formatDate(p.paidOn)} · {t(`payments.methods.${p.method}`)}</span>
                {canVoid && !p.voidedAt && voiding !== p.id && (
                  <button type="button" className="btn ghost small-btn" disabled={busy} onClick={() => { setVoiding(p.id); setReason(""); setError(null); }}>{t("payments.void")}</button>
                )}
              </div>
              {(p.note || p.by) && <div className="small muted">{[p.note, p.by && t("payments.by", { name: p.by })].filter(Boolean).join(" · ")}</div>}
              {p.voidedAt && (
                <div className="small"><span className="badge st-cancel">{t("payments.voided")}</span> {formatDateTime(p.voidedAt)}{p.voidedBy ? ` · ${p.voidedBy}` : ""}{p.voidReason ? ` — ${p.voidReason}` : ""}</div>
              )}
              {voiding === p.id && (
                <form onSubmit={voidIt} noValidate className="void-form">
                  <div className="field">
                    <label htmlFor={`vr-${p.id}`}>{t("payments.voidReason")}</label>
                    <textarea id={`vr-${p.id}`} value={reason} maxLength={500} autoFocus onChange={(e) => setReason(e.target.value)} placeholder={t("payments.voidPlaceholder")} />
                  </div>
                  <div className="status-buttons">
                    <button className="btn danger" disabled={busy || reason.trim().length < 3 /* MIN_VOID_REASON, same as API and DB */}>{t("payments.voidConfirm")}</button>
                    <button type="button" className="btn secondary" disabled={busy} onClick={() => setVoiding(null)}>{t("payments.voidBack")}</button>
                  </div>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      {error && <div className="alert error" role="alert">{error}</div>}

      {canManage && inDebt && remainingTiyin > 0 && (
        <form onSubmit={addPayment} noValidate className="pay-form">
          <h2>{t("payments.add")}</h2>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="pay-amount">{t("payments.amount")}</label>
              <input id="pay-amount" type="text" inputMode="decimal" value={form.amount} aria-invalid={!!errors.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder={formatUZS(remainingTiyin).replace(" so‘m", "")} />
              <span className="hint">{t("payments.maxHint", { max: formatUZS(remainingTiyin) })}</span>
              {errors.amount && <span className="err">{errors.amount[0]}</span>}
            </div>
            <div className="field">
              <label htmlFor="pay-method">{t("payments.method")}</label>
              <select id="pay-method" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                {METHODS.map((m) => <option key={m} value={m}>{t(`payments.methods.${m}`)}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pay-date">{t("payments.paidOn")}</label>
              <DateField id="pay-date" value={form.paidOn} max={today()} aria-invalid={!!errors.paidOn}
                onChange={(v) => setForm({ ...form, paidOn: v })} />
              {errors.paidOn && <span className="err">{errors.paidOn[0]}</span>}
            </div>
            <div className="field">
              <label htmlFor="pay-note">{t("payments.note")}</label>
              <input id="pay-note" type="text" maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder={t("payments.notePlaceholder")} />
            </div>
          </div>
          <button className="btn block" disabled={busy || !form.amount.trim()}>{t("payments.save")}</button>
          <p className="small muted" style={{ marginBottom: 0 }}>{t("payments.localNote")}</p>
        </form>
      )}
    </div>
  );
}
