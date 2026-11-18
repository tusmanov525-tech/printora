"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";
import type { OrderStatus } from "@/lib/services/orders";

/**
 * Step 3: PRINTORA staff move an order forward one step, or cancel it (before printing) with a reason.
 * PO 13.11.2026: "Delivered" asks how staff know the books arrived (the customer may also confirm herself).
 */
export default function OrderStatusActions({ orderId, status, next }: { orderId: string; status: OrderStatus; next: readonly OrderStatus[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [form, setForm] = useState<null | "CANCELLED" | "DELIVERED">(null);
  const [reason, setReason] = useState("");
  const forward = next.filter((s) => s !== "CANCELLED");
  const canCancel = next.includes("CANCELLED");

  async function change(to: OrderStatus, note?: string) {
    setBusy(true); setError(null);
    const r = await callApi<{ warnings?: string[] }>(`/api/v1/internal/orders/${orderId}/status`, { from: status, to, note });
    setBusy(false);
    if (!r.ok) {
      const d = r.error.details && r.error.code === "validation" ? Object.values(r.error.details).flat()[0] : null;
      return setError(d ?? r.error.message);
    }
    setForm(null); setReason("");
    setWarnings(r.data.warnings ?? []); // PO 19.11.2026: short paper is reported, printing is not stopped
    // drop "?created=1" (the "order received" notice) and reload the server data
    router.replace(window.location.pathname);
    router.refresh();
  }

  if (!next.length) return <p className="small muted" style={{ margin: 0 }}>{t("orders.statusFinal")}</p>;

  const delivering = form === "DELIVERED";
  return (
    <div className="status-actions">
      <h2>{t("orders.statusTitle")}</h2>
      {error && <div className="alert error" role="alert">{error}</div>}
      {warnings.map((w, k) => <div key={k} className="alert dev" role="status">{w}</div>)}
      {!form && (
        <div className="status-buttons">
          {forward.map((s) => (
            <button key={s} type="button" className="btn" disabled={busy}
              onClick={() => (s === "DELIVERED" ? (setForm("DELIVERED"), setError(null)) : change(s))}>{t(`orders.statusActions.${s}`)}</button>
          ))}
          {canCancel && (
            <button type="button" className="btn secondary danger" disabled={busy} onClick={() => { setForm("CANCELLED"); setError(null); }}>
              {t("orders.statusActions.CANCELLED")}
            </button>
          )}
        </div>
      )}
      {form && (
        <form onSubmit={(e) => { e.preventDefault(); change(form, reason); }} noValidate>
          <div className="field">
            <label htmlFor="status-reason">{delivering ? t("receipt.staffReason") : t("orders.cancelReason")}</label>
            <textarea id="status-reason" value={reason} maxLength={500} autoFocus onChange={(e) => setReason(e.target.value)}
              placeholder={delivering ? t("receipt.staffPh") : t("orders.cancelPlaceholder")} />
          </div>
          <div className="status-buttons">
            <button className={delivering ? "btn" : "btn danger"} disabled={busy || reason.trim().length < (delivering ? 3 : 1)}>
              {delivering ? t("receipt.staffConfirm") : t("orders.cancelConfirm")}
            </button>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => { setForm(null); setError(null); }}>{t("orders.cancelBack")}</button>
          </div>
        </form>
      )}
      {next.includes("DELIVERED") && !form && <p className="small muted">{t("receipt.staffHint")}</p>}
      {!canCancel && <p className="small muted" style={{ marginBottom: 0 }}>{t("orders.cancelNote")}</p>}
    </div>
  );
}
