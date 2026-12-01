"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";

/** 061: «Oylik hisob-kitob» — on/off and the months sent */
export default function StatementCard({ isEnabled, runs }: { isEnabled: boolean; runs: { month: string; recipients: number; failed: number; at: string }[] }) {
  const router = useRouter();
  const [on, setOn] = useState(isEnabled);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function save(v: boolean) {
    setBusy(true); setMsg(null); setOn(v);
    const r = await callApi("/api/v1/internal/monthly-statement", { isEnabled: v });
    setBusy(false);
    if (!r.ok) { setOn(!v); return setMsg(r.error.message); }
    setMsg(t("books.saved")); router.refresh();
  }
  return (
    <section className="card term-card">
      <h2 style={{ marginTop: 0 }}>📄 {t("mstmt.title")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("mstmt.hint")}</p>
      <label className="check"><input type="checkbox" checked={on} disabled={busy} onChange={(e) => save(e.target.checked)} /> {t("mstmt.enabled")}</label>
      {msg && <div className="alert ok" role="status">{msg}</div>}
      <div className="small muted" style={{ marginBottom: -4 }}>{t("mstmt.sampleLabel")}</div>
      <pre className="mstmt-sample small">{t("mstmt.sample")}</pre>
      {runs.length > 0 && <ul className="term-stats">{runs.map((r) => <li key={r.month} className="small">{r.month}: {t("mstmt.sent", { n: r.recipients, f: r.failed })} · {formatDateTime(r.at)}</li>)}</ul>}
    </section>
  );
}
