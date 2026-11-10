"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";
import type { OrderStatus } from "@/lib/services/orders";

/** Step 3: PRINTORA staff move an order forward one step, or cancel it (before printing) with a reason. */
export default function OrderStatusActions({ orderId, status, next, deliveryAllowed }: {
  orderId: string; status: OrderStatus; next: readonly OrderStatus[];
  /** K-23: DELIVERED only in local testing until D-55 (QR + e-signature) exists; the server checks it again. */
  deliveryAllowed: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const forward = next.filter((s) => s !== "CANCELLED" && (s !== "DELIVERED" || deliveryAllowed));
  const deliveryBlocked = next.includes("DELIVERED") && !deliveryAllowed;
  const canCancel = next.includes("CANCELLED");

  async function change(to: OrderStatus, note?: string) {
    setBusy(true); setError(null);
    const r = await callApi(`/api/v1/internal/orders/${orderId}/status`, { from: status, to, note });
    setBusy(false);
    if (!r.ok) {
      const d = r.error.details && r.error.code === "validation" ? Object.values(r.error.details).flat()[0] : null;
      return setError(d ?? r.error.message);
    }
    setCancelling(false); setReason("");
    // drop "?created=1" (the "order received" notice) and reload the server data
    router.replace(window.location.pathname);
    router.refresh();
  }

  if (!next.length) return <p className="small muted" style={{ margin: 0 }}>{t("orders.statusFinal")}</p>;

  return (
    <div className="status-actions">
      <h2>{t("orders.statusTitle")}</h2>
      {error && <div className="alert error" role="alert">{error}</div>}
      {!cancelling && (
        <div className="status-buttons">
          {forward.map((s) => (
            <button key={s} type="button" className="btn" disabled={busy} onClick={() => change(s)}>{t(`orders.statusActions.${s}`)}</button>
          ))}
          {canCancel && (
            <button type="button" className="btn secondary danger" disabled={busy} onClick={() => { setCancelling(true); setError(null); }}>
              {t("orders.statusActions.CANCELLED")}
            </button>
          )}
        </div>
      )}
      {cancelling && (
        <form onSubmit={(e) => { e.preventDefault(); change("CANCELLED", reason); }} noValidate>
          <div className="field">
            <label htmlFor="cancel-reason">{t("orders.cancelReason")}</label>
            <textarea id="cancel-reason" value={reason} maxLength={500} autoFocus onChange={(e) => setReason(e.target.value)} placeholder={t("orders.cancelPlaceholder")} />
          </div>
          <div className="status-buttons">
            <button className="btn danger" disabled={busy || !reason.trim()}>{t("orders.cancelConfirm")}</button>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => { setCancelling(false); setError(null); }}>{t("orders.cancelBack")}</button>
          </div>
        </form>
      )}
      {deliveryBlocked && <div className="alert info" style={{ marginBottom: 8 }}>{t("orders.deliveryBlocked")}</div>}
      {deliveryAllowed && next.includes("DELIVERED") && <p className="small muted">{t("orders.deliveryTestOnly")}</p>}
      {!canCancel && <p className="small muted" style={{ marginBottom: 0 }}>{t("orders.cancelNote")}</p>}
    </div>
  );
}
