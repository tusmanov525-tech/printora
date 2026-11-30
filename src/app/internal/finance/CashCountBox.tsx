"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS, parseSomToTiyin } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/date";
import { t } from "@/i18n";
import type { CashCount } from "@/lib/services/cashCount";

const sign = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + formatUZS(Math.abs(n));
/** 046 (PO 30.11.2026): «Kassani yopish» — count the cash in the box at the end of the day. */
export default function CashCountBox({ expected, counts, canManage, today }: { expected: number; counts: CashCount[]; canManage: boolean; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<CashCount | null>(null);
  const c = counted.trim() === "" ? null : /^0+$/.test(counted.replace(/\s/g, "")) ? 0 : parseSomToTiyin(counted);
  const diff = c == null ? null : c - expected;
  const last = counts[0];
  const todayDone = last && last.date === today ? last : null;
  async function save() {
    setBusy(true); setError(null);
    const r = await callApi<CashCount>("/api/v1/internal/cash-count", { counted, note });
    setBusy(false);
    if (!r.ok) return setError([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setDone(r.data); setOpen(false); setCounted(""); setNote(""); router.refresh();
  }
  return (
    <section className="card cash-count">
      <div className="cash-count-head">
        <div>
          <h2 style={{ margin: 0 }}>{t("cash.title")}</h2>
          <div className="small muted">{t("cash.hint")}</div>
        </div>
        {todayDone
          ? <span className={`cash-state ${todayDone.diffTiyin === 0 ? "ok" : "bad"}`}>{todayDone.diffTiyin === 0 ? t("cash.todayOk") : t("cash.todayDiff", { sum: sign(todayDone.diffTiyin) })}</span>
          : <span className="cash-state none">{t("cash.todayNone")}</span>}
      </div>
      {done && <div className={`alert ${done.diffTiyin === 0 ? "ok" : "error"}`} role="status">{done.diffTiyin === 0 ? t("cash.savedOk") : t("cash.savedDiff", { sum: sign(done.diffTiyin) })}</div>}
      {canManage && !open && <button type="button" className="btn" onClick={() => { setOpen(true); setDone(null); }}>{todayDone ? t("cash.recount") : t("cash.close")}</button>}
      {open && (
        <div className="cash-form">
          <div className="cash-expected">{t("cash.expected")}: <strong>{formatUZS(expected)}</strong></div>
          <label className="field"><span>{t("cash.counted")}</span>
            <input inputMode="decimal" autoFocus placeholder="1 250 000" value={counted} onChange={(e) => setCounted(e.target.value)} /></label>
          {diff != null && <div className={`cash-diff ${diff === 0 ? "ok" : "bad"}`}>{diff === 0 ? "✅ " + t("cash.match") : "⚠️ " + (diff < 0 ? t("cash.short", { sum: formatUZS(-diff) }) : t("cash.over", { sum: formatUZS(diff) }))}</div>}
          {diff != null && diff !== 0 && <label className="field"><span>{t("cash.reason")}</span>
            <input maxLength={500} placeholder={t("cash.reasonPh")} value={note} onChange={(e) => setNote(e.target.value)} /></label>}
          {error && <div className="alert error" role="alert">{error}</div>}
          <div className="status-buttons">
            <button type="button" className="btn" disabled={busy || c == null || (diff !== 0 && note.trim().length < 3)} onClick={save}>{busy ? "…" : t("cash.save")}</button>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>{t("cash.cancel")}</button>
          </div>
        </div>
      )}
      {counts.length > 0 && (
        <details className="cash-history">
          <summary>{t("cash.history")} ({counts.length})</summary>
          <div className="table-wrap"><table className="stack fin-table">
            <thead><tr><th>{t("fin.date")}</th><th className="num">{t("cash.expectedCol")}</th><th className="num">{t("cash.countedCol")}</th><th className="num">{t("cash.diffCol")}</th><th>{t("fin.by")}</th></tr></thead>
            <tbody>{counts.map((x) => (
              <tr key={x.id} className={x.diffTiyin ? "cash-bad-row" : ""}>
                <td data-label={t("fin.date")} className="nowrap">{formatDate(x.date)}<div className="small muted">{formatDateTime(x.at).slice(-5)}</div></td>
                <td data-label={t("cash.expectedCol")} className="num">{formatUZS(x.expectedTiyin)}</td>
                <td data-label={t("cash.countedCol")} className="num">{formatUZS(x.countedTiyin)}</td>
                <td data-label={t("cash.diffCol")} className={`num ${x.diffTiyin ? "owed" : "ok-text"}`}>{x.diffTiyin ? sign(x.diffTiyin) : "✓"}{x.note && <div className="small muted">{x.note}</div>}</td>
                <td data-label={t("fin.by")} className="small">{x.by ?? "—"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </details>
      )}
    </section>
  );
}
