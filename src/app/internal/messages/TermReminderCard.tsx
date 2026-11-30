"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatDate, formatDateTime } from "@/lib/date";
import { t } from "@/i18n";
import type { TermSettings, TermStats } from "@/lib/services/termReminders";

/** 053 (PO 30.11.2026): «Chorak oldidan eslatma» — settings and how the last one went */
export default function TermReminderCard({ s, stats }: { s: TermSettings; stats: TermStats }) {
  const router = useRouter();
  const [f, setF] = useState({ isEnabled: s.isEnabled, termStarts: s.termStarts.map((x) => x.split("-").reverse().join(".")).join(", "), daysBefore: String(s.daysBefore) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function save() {
    setBusy(true); setMsg(null);
    // «02.09, 10.11» → ["09-02", "11-10"]
    const termStarts = f.termStarts.split(/[,;\s]+/).filter(Boolean).map((x) => { const [d, m] = x.split(/[./-]/); return `${(m ?? "").padStart(2, "0")}-${(d ?? "").padStart(2, "0")}`; });
    const r = await callApi("/api/v1/internal/term-reminder", { isEnabled: f.isEnabled, termStarts, daysBefore: f.daysBefore });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") }); router.refresh();
  }
  return (
    <section className="card term-card">
      <h2 style={{ marginTop: 0 }}>📚 {t("term2.title")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("term2.hint")}</p>
      <label className="check"><input type="checkbox" checked={f.isEnabled} onChange={(e) => setF({ ...f, isEnabled: e.target.checked })} /> {t("term2.enabled")}</label>
      <div className="field"><label htmlFor="term-dates">{t("term2.dates")}</label>
        <input id="term-dates" value={f.termStarts} placeholder="02.09, 10.11, 12.01, 30.03" onChange={(e) => setF({ ...f, termStarts: e.target.value })} />
        <div className="small muted">{t("term2.datesHint")}</div></div>
      <div className="field"><label htmlFor="term-days">{t("term2.days")}</label>
        <input id="term-days" inputMode="numeric" style={{ maxWidth: 120 }} value={f.daysBefore} onChange={(e) => setF({ ...f, daysBefore: e.target.value.replace(/\D/g, "") })} /></div>
      <div className="status-buttons"><button type="button" className="btn" disabled={busy} onClick={save}>{busy ? "…" : t("books.save")}</button></div>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {stats.termStart && (
        <details className="term-stats" open>
          <summary>{t("term2.last", { d: formatDate(stats.termStart), sent: stats.sent, ordered: stats.ordered })}</summary>
          <ul>{stats.rows.map((r) => (
            <li key={r.orgName}>{r.orderedAt ? "✅" : "⏳"} {r.orgName} <span className="small muted">— {t("term2.sentAt", { d: formatDateTime(r.sentAt) })}{r.orderedAt ? ` · ${t("term2.orderedAt", { d: formatDateTime(r.orderedAt) })}` : ""}</span></li>
          ))}</ul>
        </details>
      )}
    </section>
  );
}
