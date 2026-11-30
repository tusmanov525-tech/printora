"use client";
import { useState } from "react";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** PO 1.12.2026: «Qayta yuborish» — one person or everyone */
export default function SendSlip({ month, userId, label }: { month: string; userId?: string; label: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go() {
    setBusy(true); setMsg(null);
    const r = await callApi<{ sent: number; skipped: number }>("/api/v1/internal/payslips", { month, ...(userId ? { userId } : {}) });
    setBusy(false);
    setMsg(r.ok ? t("slip.sentN", { n: r.data.sent, s: r.data.skipped }) : r.error.message);
  }
  return <span className="no-print slip-send"><button type="button" className="btn small secondary" disabled={busy} onClick={go}>📨 {label}</button>{msg && <span className="small muted"> {msg}</span>}</span>;
}
