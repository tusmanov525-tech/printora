"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { AdvanceRow } from "@/lib/services/advances";

const METHODS = ["CASH", "BANK_TRANSFER", "CARD"] as const;
/** 054 (PO 30.11.2026): the customer's advance — what is left, take more, give back, the history */
export default function AdvancePanel({ orgId, left, rows, canManage, canVoid, today }: { orgId: string; left: number; rows: AdvanceRow[]; canManage: boolean; canVoid: boolean; today: string }) {
  const router = useRouter();
  const [form, setForm] = useState<null | "in" | "refund">(null);
  const [f, setF] = useState({ amount: "", method: "CASH", paidOn: today, note: "" });
  const [voiding, setVoiding] = useState<{ id: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function send(body: Record<string, unknown>) {
    setBusy(true); setMsg(null);
    const r = await callApi<{ leftTiyin: number }>(`/api/v1/internal/customers/${orgId}/advance`, body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setForm(null); setVoiding(null); setF({ amount: "", method: "CASH", paidOn: today, note: "" });
    setMsg({ kind: "ok", text: t("adv.saved", { left: formatUZS(r.data.leftTiyin) }) }); router.refresh();
  }
  return (
    <div className="card adv-card">
      <h2 style={{ marginTop: 0 }}>{t("adv.title")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("adv.hint")}</p>
      <div className="adv-left">{t("adv.left")}: <strong className={left > 0 ? "ok-text" : ""}>{formatUZS(left)}</strong></div>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {canManage && !form && (
        <div className="status-buttons">
          <button type="button" className="btn small" onClick={() => setForm("in")}>+ {t("adv.add")}</button>
          {left > 0 && <button type="button" className="btn small secondary" onClick={() => setForm("refund")}>{t("adv.refund")}</button>}
        </div>
      )}
      {form && (
        <div className="adv-form">
          <label className="field"><span>{form === "in" ? t("adv.amount") : t("adv.refundAmount", { max: formatUZS(left) })}</span>
            <input inputMode="decimal" autoFocus placeholder="5 000 000" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          <label className="field"><span>{t("adv.method")}</span>
            <select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{METHODS.map((m) => <option key={m} value={m}>{t(`payments.methods.${m}`)}</option>)}</select></label>
          <label className="field"><span>{t("adv.date")}</span><input type="date" max={today} value={f.paidOn} onChange={(e) => setF({ ...f, paidOn: e.target.value })} /></label>
          <label className="field grow"><span>{form === "in" ? t("adv.note") : t("adv.reason")}</span>
            <input maxLength={500} value={f.note} placeholder={form === "in" ? t("adv.notePh") : t("adv.reasonPh")} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          <div className="status-buttons">
            <button type="button" className="btn small" disabled={busy || !f.amount || (form === "refund" && f.note.trim().length < 3)} onClick={() => send({ action: form, ...f })}>{busy ? "…" : t("adv.save")}</button>
            <button type="button" className="btn small secondary" disabled={busy} onClick={() => setForm(null)}>{t("adv.cancel")}</button>
          </div>
        </div>
      )}
      {rows.length > 0 && (
        <ul className="adv-list">{rows.map((r) => (
          <li key={r.id} className={r.voidedAt ? "voided" : ""}>
            <span>{formatDate(r.date)} · {r.kind === "IN" ? "➕ " + t("adv.kIn") : r.kind === "CREDIT" ? "🎁 " + t("adv.kCredit") : r.kind === "REFUND" ? "↩️ " + t("adv.kRefund") : "➖ " + t("adv.kUsed", { code: r.orderCode ?? "" })}
              {r.method && <span className="small muted"> · {t(`payments.methods.${r.method}`)}</span>}
              {r.note && <span className="small muted"> · {r.note}</span>}
              {r.voidedAt && <span className="small owed"> · {t("fin.voided")}{r.voidReason ? `: ${r.voidReason}` : ""}</span>}</span>
            <strong className={r.kind === "IN" || r.kind === "CREDIT" ? "ok-text" : ""}>{r.kind === "IN" || r.kind === "CREDIT" ? "+" : "−"}{formatUZS(r.amountTiyin)}</strong>
            {canVoid && !r.voidedAt && r.kind !== "USED" && (voiding?.id === r.id
              ? <span className="adv-void"><input autoFocus placeholder={t("adv.voidPh")} value={voiding.reason} onChange={(e) => setVoiding({ id: r.id, reason: e.target.value })} />
                  <button type="button" className="btn small danger" disabled={busy || voiding.reason.trim().length < 3} onClick={() => send({ action: "void", id: r.id, reason: voiding.reason })}>{t("adv.void")}</button>
                  <button type="button" className="btn small secondary" onClick={() => setVoiding(null)}>{t("adv.cancel")}</button></span>
              : <button type="button" className="link-btn small" onClick={() => setVoiding({ id: r.id, reason: "" })}>{t("adv.void")}</button>)}
          </li>
        ))}</ul>
      )}
    </div>
  );
}
