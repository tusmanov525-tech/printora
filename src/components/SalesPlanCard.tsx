"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import type { SalesPlan } from "@/lib/services/salesTarget";

const MONTHS = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
const mName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** 069: «Savdo rejasi» on the dashboard — the month's target, sold so far, a day's need, the pace, last month */
export default function SalesPlanCard({ p }: { p: SalesPlan }) {
  const router = useRouter();
  const [edit, setEdit] = useState<string | null>(null);   // the month being edited
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hist, setHist] = useState(false);
  const open = (m: string, cur: number | null) => { setEdit(m); setV(cur ? String(cur / 100) : ""); setErr(null); };
  async function save() {
    setBusy(true); setErr(null);
    const r = await callApi("/api/v1/internal/sales-target", { month: edit, target: v.replace(/\s/g, "") || "0" });
    setBusy(false);
    if (!r.ok) return setErr([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setEdit(null); router.refresh();
  }
  const ok = p.forecastTiyin != null && p.targetTiyin != null && p.forecastTiyin >= p.targetTiyin;
  const diffPrev = p.soldTiyin - p.prevSameDayTiyin;
  return (
    <section className="card plan-card">
      <div className="plan-head">
        <h2>🎯 {t("plan2.title", { m: mName(p.month) })}</h2>
        {edit === null && (
          <span className="plan-btns">
            <button type="button" className="btn small secondary" onClick={() => open(p.month, p.targetTiyin)}>{p.targetTiyin ? t("plan2.change") : t("plan2.set")}</button>
            <button type="button" className="btn small secondary" onClick={() => open(p.nextMonth, p.nextTargetTiyin)}>{t("plan2.next", { m: mName(p.nextMonth) })}{p.nextTargetTiyin ? ` · ${formatUZS(p.nextTargetTiyin)}` : ""}</button>
          </span>
        )}
      </div>
      {edit !== null && (
        <div className="rec-form">
          <label>{t("plan2.targetFor", { m: mName(edit) })}<input type="text" inputMode="numeric" maxLength={18} placeholder={t("plan2.ph")} value={v} onChange={(e) => setV(e.target.value.replace(/[^\d\s]/g, ""))} /></label>
          <span className="rec-pay-btns">
            <button type="button" className="btn small" disabled={busy} onClick={save}>{t("books.save")}</button>
            <button type="button" className="btn small secondary" disabled={busy} onClick={() => setEdit(null)}>{t("rec.cancel")}</button>
          </span>
          <span className="small muted" style={{ flexBasis: "100%" }}>{t("plan2.zero")}</span>
          {err && <span className="small warn-text" role="alert">{err}</span>}
        </div>
      )}
      {p.targetTiyin ? (
        <>
          <div className="plan-figures"><strong>{formatUZS(p.soldTiyin)}</strong> <span className="muted">/ {formatUZS(p.targetTiyin)}</span> <span className={`plan-pct${p.pct! >= 100 ? " done" : ""}`}>{p.pct}%</span></div>
          <div className="budget-track plan-track"><div className={`budget-fill${p.pct! >= 100 ? "" : ok ? "" : " plan-behind"}`} style={{ width: `${Math.min(100, p.pct!)}%` }} />
            <div className="plan-today" style={{ left: `${Math.min(100, (p.day / p.days) * 100)}%` }} title={t("plan2.todayMark")} /></div>
          <ul className="plan-lines">
            {p.pct! >= 100 ? <li className="ok-text">✅ {t("plan2.done")}</li>
              : <li>{t("plan2.need", { sum: formatUZS(p.needPerDayTiyin ?? 0), n: p.daysLeft })}</li>}
            {p.forecastTiyin != null && p.pct! < 100 && (
              <li className={ok ? "ok-text" : "warn-text"}>{ok ? "✅ " + t("plan2.paceOk", { sum: formatUZS(p.forecastTiyin) })
                : "⚠️ " + t("plan2.paceShort", { sum: formatUZS(p.forecastTiyin), miss: formatUZS(p.targetTiyin - p.forecastTiyin) })}</li>
            )}
            <li className="muted">{t("plan2.prev", { sum: formatUZS(p.prevSameDayTiyin), d: p.day })}{p.prevSameDayTiyin > 0 ? ` (${diffPrev >= 0 ? "+" : "−"}${formatUZS(Math.abs(diffPrev))})` : ""}</li>
          </ul>
        </>
      ) : (
        <p className="muted" style={{ margin: "6px 0 0" }}>{t("plan2.none", { sum: formatUZS(p.soldTiyin), prev: formatUZS(p.prevTotalTiyin) })}</p>
      )}
      {p.history.length > 0 && (
        <>
          <button type="button" className="link-btn small" onClick={() => setHist(!hist)}>{hist ? "▾" : "▸"} {t("plan2.history")}</button>
          {hist && <table className="plan-history"><tbody>{p.history.map((h) => (
            <tr key={h.month}><td>{mName(h.month)}</td><td className="num">{formatUZS(h.soldTiyin)} / {formatUZS(h.targetTiyin)}</td>
              <td className={`num ${h.pct >= 100 ? "ok-text" : "warn-text"}`}>{h.pct >= 100 ? "✅" : "⚠️"} {h.pct}%</td></tr>
          ))}</tbody></table>}
        </>
      )}
    </section>
  );
}
