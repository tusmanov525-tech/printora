"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { OwnerReportSettings } from "@/lib/services/ownerReport";

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6); // 06 … 22

/** 033 (PO 27.11.2026): the Owner's daily Telegram report — on/off and the hour; «send me now» to see it. */
export default function OwnerReportCard({ s }: { s: OwnerReportSettings }) {
  const router = useRouter();
  const [on, setOn] = useState(s.isEnabled);
  const [hour, setHour] = useState(s.hour);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function send(body: Record<string, unknown>, ok: (d: { sent?: boolean }) => string) {
    setBusy(true); setMsg(null);
    const r = await callApi<{ sent?: boolean }>("/api/v1/internal/owner-report", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.error.message });
    setMsg({ kind: r.data.sent === false ? "error" : "ok", text: ok(r.data) });
    router.refresh();
  }
  const changed = on !== s.isEnabled || hour !== s.hour;
  return (
    <section className="card owner-report">
      <h2 style={{ marginTop: 0 }}>{t("ownerReport.cardTitle")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("ownerReport.cardHint")}</p>
      {!s.configured ? <div className="alert info">{t("msg.notConfigured")}</div>
        : !s.linked && <div className="alert dev">{t("ownerReport.notLinked")}</div>}
      <div className="owner-report-row">
        <label className="check"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> {t("ownerReport.enabled")}</label>
        <label className="field-inline">{t("ownerReport.hour")}
          <select value={hour} onChange={(e) => setHour(Number(e.target.value))} disabled={!on}>
            {HOURS.map((h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
          </select></label>
        <button type="button" className="btn small" disabled={busy || !changed} onClick={() => send({ action: "save", isEnabled: on, hour }, () => t("ownerReport.saved"))}>{t("ownerReport.save")}</button>
        <button type="button" className="btn small secondary" disabled={busy || !s.linked} onClick={() => send({ action: "sendNow" }, (d) => (d.sent ? t("ownerReport.sentNow") : t("ownerReport.notLinked")))}>{t("ownerReport.sendNow")}</button>
      </div>
      {s.lastSent && <div className="small muted">{t("ownerReport.lastSent", { date: formatDate(s.lastSent) })}</div>}
      {msg && <div className={`alert ${msg.kind}`} role="status" style={{ marginTop: 8 }}>{msg.text}</div>}
    </section>
  );
}
