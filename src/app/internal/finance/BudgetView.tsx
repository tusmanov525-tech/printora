"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import type { Budget, BudgetRow } from "@/lib/services/budget";

/** 065: «Xarajat rejasi» — a limit for each expense type and how much of it is spent this month */
export default function BudgetView({ b, canManage, months }: { b: Budget; canManage: boolean; months: { key: string; label: string }[] }) {
  return (
    <section className="card budget-card">
      <div className="budget-head">
        <div><h2 style={{ margin: 0 }}>{t("budget.title")}</h2><p className="small muted" style={{ margin: "4px 0 0" }}>{t("budget.hint")}</p></div>
        <span className="chips" style={{ margin: 0 }}>{months.map((m) => <Link key={m.key} className={`chip${m.key === b.month ? " active" : ""}`} href={`/internal/finance?tab=budget&month=${m.key}`}>{m.label}</Link>)}</span>
      </div>
      <div className="table-wrap"><table className="stack stack-title budget-table">
        <thead><tr><th>{t("budget.type")}</th><th className="num">{t("budget.limit")}</th><th className="num">{t("budget.spent")}</th><th>{t("budget.progress")}</th></tr></thead>
        <tbody>{b.rows.map((r) => <Row key={r.categoryId} r={r} canManage={canManage} current={b.current} />)}</tbody>
        <tfoot><tr><td>{t("budget.total")}</td><td className="num">{formatUZS(b.totals.limitTiyin)}</td><td className="num">{formatUZS(b.totals.spentTiyin)}</td><td className="small muted">{t("budget.totalHint")}</td></tr></tfoot>
      </table></div>
    </section>
  );
}

function Row({ r, canManage, current }: { r: BudgetRow; canManage: boolean; current: boolean }) {
  const router = useRouter();
  const start = r.limitTiyin ? String(r.limitTiyin / 100) : "";
  const [v, setV] = useState(start);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setBusy(true); setErr(null);
    const res = await callApi("/api/v1/internal/budget", { categoryId: r.categoryId, limit: v.replace(/\s/g, "") || "0" });
    setBusy(false);
    if (!res.ok) return setErr([res.error.message, ...Object.values(res.error.details ?? {}).flat()].join(" · "));
    router.refresh();
  }
  const width = r.pct == null ? 0 : Math.min(100, r.pct);
  return (
    <tr className={`budget-${r.level.toLowerCase()}`}>
      <td data-label={t("budget.type")}><strong>{r.name}</strong>{!r.isActive && <span className="small muted"> · {t("budget.hidden")}</span>}</td>
      <td data-label={t("budget.limit")} className="num">
        {canManage ? (
          <span className="budget-edit">
            <input type="text" inputMode="numeric" aria-label={t("budget.limitOf", { name: r.name })} placeholder={t("budget.noLimit")} value={v} maxLength={16}
              onChange={(e) => setV(e.target.value.replace(/[^\d\s]/g, ""))} />
            {v !== start && <button type="button" className="btn small" disabled={busy} onClick={save}>{t("books.save")}</button>}
          </span>
        ) : r.limitTiyin ? formatUZS(r.limitTiyin) : <span className="muted">{t("budget.noLimit")}</span>}
        {err && <div className="small warn-text">{err}</div>}
      </td>
      <td data-label={t("budget.spent")} className="num">{formatUZS(r.spentTiyin)}</td>
      <td data-label={t("budget.progress")}>
        {r.pct == null ? <span className="small muted">—</span> : (
          <div className="budget-meter" role="img" aria-label={t("budget.pct", { p: r.pct })}>
            <div className="budget-track"><div className="budget-fill" style={{ width: `${width}%` }} /></div>
            <span className="small"><strong>{r.pct}%</strong>{r.level === "OVER" ? " · " + t("budget.over", { sum: formatUZS(r.spentTiyin - r.limitTiyin) }) : r.level === "WARN" ? " · " + t("budget.near") : ""}</span>
          </div>
        )}
        {current && r.forecastTiyin != null && r.limitTiyin > 0 && r.forecastTiyin > r.limitTiyin && r.level !== "OVER" &&
          <div className="small warn-text">{t("budget.forecast", { sum: formatUZS(r.forecastTiyin) })}</div>}
      </td>
    </tr>
  );
}
