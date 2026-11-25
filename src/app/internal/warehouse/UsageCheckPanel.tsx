"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";
import type { UsageCheck } from "@/lib/services/bookCost";
import { DateField } from "@/components/DateField";

const fq = (x: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(x).replace(/ /g, " ");

/** PO 19.11.2026 (cost, 2nd step): expected use by recipes vs actual use in the warehouse, with a suggested rule. */
export default function UsageCheckPanel({ data, canManage, today, months, hideFilter = false }: {
  data: UsageCheck; canManage: boolean; today: string; months: { label: string; from: string; to: string }[]; hideFilter?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function apply(itemId: string, basis: string, y: number) {
    setBusy(itemId); setMsg(null);
    const r = await callApi("/api/v1/internal/warehouse", { action: "setRule", id: itemId, usageBasis: basis, usageYield: String(y) });
    setBusy(null);
    if (!r.ok) return setMsg({ kind: "error", text: r.error.message });
    setMsg({ kind: "ok", text: t("check.applied") });
    router.refresh();
  }
  return (
    <>
      <p className="small muted" style={{ marginTop: -6 }}>{t("check.hint")}</p>
      {!hideFilter && (<>
      <section className="card report-filter">
        <form action="/internal/warehouse" className="report-form">
          <input type="hidden" name="tab" value="check" />
          <div className="field"><label htmlFor="uc-from">{t("rep.from")}</label><DateField id="uc-from" name="from" defaultValue={data.from} max={today} /></div>
          <div className="field"><label htmlFor="uc-to">{t("rep.to")}</label><DateField id="uc-to" name="to" defaultValue={data.to} max={today} /></div>
          <button className="btn">{t("rep.show")}</button>
        </form>
        <div className="report-quick">
          {months.map((m) => <Link key={m.from} className={`chip${data.from === m.from && data.to === m.to ? " active" : ""}`} href={`/internal/warehouse?tab=check&from=${m.from}&to=${m.to}`}>{m.label}</Link>)}
        </div>
      </section>
      </>)}
      <div className="fin-totals">
        <div className="card"><div className="small muted">{t("check.copies")}</div><div className="fin-balance">{fq(data.copies)}</div><div className="small muted">{t("check.pages", { n: fq(data.pages) })}</div></div>
      </div>
      {data.booksNoRecipe > 0 && <div className="alert dev">{t("check.noRecipe", { n: data.booksNoRecipe })}</div>}
      {data.booksNoPages > 0 && <div className="alert dev">{t("check.noPages", { n: data.booksNoPages })}</div>}
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {data.rows.length === 0 ? <div className="card muted">{t("check.empty")}</div> : (
        <div className="table-wrap"><table className="stack stack-title wh-table">
          <thead><tr><th>{t("wh.name")}</th><th className="num">{t("check.expected")}</th><th className="num">{t("check.actual")}</th><th className="num">{t("check.diff")}</th><th className="num">{t("check.stock")}</th><th>{t("check.suggestion")}</th></tr></thead>
          <tbody>{data.rows.map((r) => {
            const big = r.diffPct != null && Math.abs(r.diffPct) >= 0.1;
            return (
              <tr key={r.itemId}>
                <td data-label={t("wh.name")}><strong>{r.name}</strong>
                  {r.basis && r.yieldQty != null && <div className="small muted">1 {r.unit} ≈ {fq(r.yieldQty)} {t(r.basis === "PAGE" ? "wh.pages" : "wh.books")}</div>}</td>
                <td data-label={t("check.expected")} className="num">{fq(r.expected)} {r.unit}</td>
                <td data-label={t("check.actual")} className="num">{fq(r.actual)} {r.unit}</td>
                <td data-label={t("check.diff")} className={`num${big ? " owed" : ""}`}>
                  {r.diffPct == null ? "—" : `${r.diffPct > 0 ? "+" : ""}${Math.round(r.diffPct * 100)}%`}</td>
                <td data-label={t("check.stock")} className={`num${r.stock < 0 ? " owed" : ""}`}>{fq(r.stock)} {r.unit}</td>
                <td data-label={t("check.suggestion")} className="small">
                  {r.expected === 0 ? <span className="muted">{t(r.isPaper ? "check.paperNotStarted" : "check.notInRecipes")}</span>
                    : r.isPaper && r.actual < r.expected && big ? <span className="owed">{t("check.paperShort", { n: fq(r.expected - r.actual), unit: r.unit })}</span>
                    : r.actual === 0 ? <span className="muted">{t("check.noMoves")}</span>
                    : !big ? <span className="ok-text">{t("check.ok")}</span>
                    : r.suggestedYield && r.basis ? <span className="wh-btns" style={{ justifyContent: "flex-start" }}>
                        {t("check.suggest", { unit: r.unit, n: fq(r.suggestedYield), what: t(r.basis === "PAGE" ? "wh.pages" : "wh.books") })}
                        {canManage && <button type="button" className="btn small" disabled={busy === r.itemId} onClick={() => apply(r.itemId, r.basis!, r.suggestedYield!)}>{busy === r.itemId ? "…" : t("check.apply")}</button>}
                      </span>
                    : <span className="muted">{t(r.expected === 0 ? "check.notInRecipes" : "check.checkFactor")}</span>}
                </td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
    </>
  );
}
