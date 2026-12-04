"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { payReminderText } from "@/lib/payReminderText";
import { PAY_TERM_DAYS } from "@/lib/payTerm";
import { t } from "@/i18n";
import type { PayReminderAdmin } from "@/lib/services/payReminders";

const TERM = PAY_TERM_DAYS;

/** 072 (PO 04.12.2026): «To‘lov eslatmasi» — on/off, when, the two texts, a sample, who got what, who is left out */
export default function PayReminderCard({ s, log, optout }: PayReminderAdmin) {
  const router = useRouter();
  const [f, setF] = useState({ isEnabled: s.isEnabled, daysBefore: String(s.daysBefore), repeatDays: String(s.repeatDays), textSoon: s.textSoon, textLate: s.textLate });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function save() {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/pay-reminder", { action: "settings", ...f });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") }); router.refresh();
  }
  const today = new Date().toISOString().slice(0, 10);
  const plus = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const sample = payReminderText({ orgName: "Bilim Plus maktabi", lead: f.textLate, today, lines: [
    { code: "BLP-12", kind: "LATE", dueOn: plus(-4), remainingTiyin: 120_000_000 },
    { code: "BLP-15", kind: "SOON", dueOn: plus(2), remainingTiyin: 45_000_000 }] });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <section className="card term-card">
      <h2 style={{ marginTop: 0 }}>🔔 {t("prem.title")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("prem.hint", { term: TERM })}</p>
      <label className="check"><input type="checkbox" checked={f.isEnabled} onChange={(e) => setF({ ...f, isEnabled: e.target.checked })} /> {t("prem.enabled")}</label>
      <div className="prem-nums">
        <div className="field"><label htmlFor="prem-before">{t("prem.daysBefore")}</label>
          <input id="prem-before" inputMode="numeric" value={f.daysBefore} onChange={(e) => setF({ ...f, daysBefore: e.target.value.replace(/\D/g, "") })} /></div>
        <div className="field"><label htmlFor="prem-repeat">{t("prem.repeatDays")}</label>
          <input id="prem-repeat" inputMode="numeric" value={f.repeatDays} onChange={(e) => setF({ ...f, repeatDays: e.target.value.replace(/\D/g, "") })} /></div>
      </div>
      <div className="field"><label htmlFor="prem-soon">{t("prem.textSoon")}</label>
        <textarea id="prem-soon" rows={2} maxLength={400} value={f.textSoon} onChange={set("textSoon")} /></div>
      <div className="field"><label htmlFor="prem-late">{t("prem.textLate")}</label>
        <textarea id="prem-late" rows={2} maxLength={400} value={f.textLate} onChange={set("textLate")} />
        <div className="small muted">{t("prem.textHint")}</div></div>
      <details className="prem-preview"><summary>{t("prem.preview")}</summary><pre>{sample}</pre><span className="btn small secondary" aria-hidden>{t("prem.tgButton")}</span></details>
      <div className="status-buttons"><button type="button" className="btn" disabled={busy} onClick={save}>{busy ? "…" : t("books.save")}</button></div>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}

      <h3>{t("prem.optoutTitle")}</h3>
      {optout.length === 0 ? <p className="small muted">{t("prem.optoutNone")}</p>
        : <ul className="prem-list">{optout.map((o) => <li key={o.orgId}><Link href={`/internal/customers/${o.orgId}`}>{o.orgName}</Link></li>)}</ul>}
      <p className="small muted">{t("prem.optoutHint")}</p>

      <h3>{t("prem.log")}</h3>
      {log.length === 0 ? <p className="small muted">{t("prem.logEmpty")}</p> : (
        <ul className="prem-list">{log.map((r, k) => (
          <li key={k}><span className="small muted">{formatDate(r.sentOn)}</span> <Link href={`/internal/customers/${r.orgId}`}>{r.orgName}</Link>
            <div className="small">{t("prem.logLine", { code: r.code, sum: formatUZS(r.remainingTiyin), due: formatDate(r.dueOn), kind: t(`prem.kind.${r.kind}`) })} · {t("prem.chats", { n: r.chats })}</div></li>
        ))}</ul>
      )}
    </section>
  );
}
