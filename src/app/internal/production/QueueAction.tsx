"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";

/** One-step status button for the production queue (uses the existing status API; the server checks everything). */
export default function QueueAction({ orderId, from, to, label }: { orderId: string; from: string; to: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true); setError(null);
    const r = await callApi(`/api/v1/internal/orders/${orderId}/status`, { from, to });
    setBusy(false);
    if (!r.ok) setError(r.error.message);
    router.refresh();
  }
  return (
    <>
      <button type="button" className="btn no-print" disabled={busy} onClick={go}>{label}</button>
      {error && <div className="small owed" role="alert">{error}</div>}
    </>
  );
}
