"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/**
 * One-step status button for the production queue (uses the existing status API; the server checks everything).
 * PO 27.11.2026: before «Tayyor», stages nobody was given are listed — the head may go on anyway (warn, never stop).
 */
export default function QueueAction({ orderId, from, to, label, unassigned = [] }: { orderId: string; from: string; to: string; label: string; unassigned?: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  async function go() {
    setBusy(true); setError(null); setAsking(false);
    const r = await callApi<{ warnings?: string[] }>(`/api/v1/internal/orders/${orderId}/status`, { from, to });
    setBusy(false);
    if (!r.ok) setError(r.error.message);
    else setWarnings(r.data.warnings ?? []); // PO 19.11.2026: short paper is reported, printing is not stopped
    router.refresh();
  }
  return (
    <>
      {!asking && <button type="button" className="btn no-print" disabled={busy} onClick={() => (unassigned.length ? setAsking(true) : go())}>{label}</button>}
      {asking && (
        <div className="alert dev no-print ready-ask" role="alertdialog">
          <strong>{t("tasks.readyAsk.title")}</strong>
          <ul>{unassigned.map((u, k) => <li key={k}>{u}</li>)}</ul>
          <div className="small">{t("tasks.readyAsk.hint")}</div>
          <div className="wh-btns" style={{ justifyContent: "flex-start", marginTop: 8 }}>
            <button type="button" className="btn small" disabled={busy} onClick={go}>{t("tasks.readyAsk.yes")}</button>
            <button type="button" className="btn small secondary" disabled={busy} onClick={() => setAsking(false)}>{t("tasks.readyAsk.no")}</button>
          </div>
        </div>
      )}
      {error && <div className="small owed" role="alert">{error}</div>}
      {warnings.map((w, k) => <div key={k} className="alert dev" role="status" style={{ margin: "8px 0 0" }}>{w}</div>)}
    </>
  );
}
