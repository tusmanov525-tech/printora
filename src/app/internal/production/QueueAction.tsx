"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";

/** One-step status button for the production queue (uses the existing status API; the server checks everything). */
export default function QueueAction({ orderId, from, to, label }: { orderId: string; from: string; to: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  async function go() {
    setBusy(true); setError(null);
    const r = await callApi<{ warnings?: string[] }>(`/api/v1/internal/orders/${orderId}/status`, { from, to });
    setBusy(false);
    if (!r.ok) setError(r.error.message);
    else setWarnings(r.data.warnings ?? []); // PO 19.11.2026: short paper is reported, printing is not stopped
    router.refresh();
  }
  return (
    <>
      <button type="button" className="btn no-print" disabled={busy} onClick={go}>{label}</button>
      {error && <div className="small owed" role="alert">{error}</div>}
      {warnings.map((w, k) => <div key={k} className="alert dev" role="status" style={{ margin: "8px 0 0" }}>{w}</div>)}
    </>
  );
}
