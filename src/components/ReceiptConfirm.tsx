"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** PO 13.11.2026: the customer confirms in their cabinet that the books arrived (READY orders). */
export default function ReceiptConfirm({ orderId, defaultName }: { orderId: string; defaultName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(defaultName);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await callApi(`/api/v1/workspace/orders/${orderId}/receive`, { name, note });
    setBusy(false);
    if (!r.ok) return setError([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    router.replace(window.location.pathname);
    router.refresh();
  }

  return (
    <div className="receipt-box">
      <h2>{t("receipt.customerTitle")}</h2>
      <p className="small muted" style={{ marginTop: 0 }}>{t("receipt.customerHint")}</p>
      {!open ? (
        <button type="button" className="btn block big" onClick={() => setOpen(true)}>{t("receipt.customerButton")}</button>
      ) : (
        <form onSubmit={confirm} noValidate>
          {error && <div className="alert error" role="alert">{error}</div>}
          <div className="field"><label htmlFor="r-name">{t("receipt.name")}</label>
            <input id="r-name" type="text" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label htmlFor="r-note">{t("receipt.note")}</label>
            <input id="r-note" type="text" value={note} maxLength={500} placeholder={t("receipt.notePh")} onChange={(e) => setNote(e.target.value)} /></div>
          <div className="status-buttons">
            <button className="btn" disabled={busy || name.trim().length < 2}>{t("receipt.confirm")}</button>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => setOpen(false)}>{t("orders.cancelBack")}</button>
          </div>
        </form>
      )}
    </div>
  );
}
