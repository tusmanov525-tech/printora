"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import type { PriceCheckRow } from "@/lib/services/bookCost";

/** PO 30.11.2026: «Narxlarni tekshirish» — the rows, the suggested price button and the wanted margin */
export default function PriceRows({ rows, minMarginPct, canEdit }: { rows: PriceCheckRow[]; minMarginPct: number; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [margin, setMargin] = useState(String(minMarginPct));
  async function send(key: string, body: Record<string, unknown>, ok: string) {
    setBusy(key); setMsg(null);
    const r = await callApi("/api/v1/internal/price-check", body);
    setBusy(null);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: ok }); router.refresh();
  }
  return (
    <>
      <div className="card price-margin">
        <label htmlFor="pc-margin"><strong>{t("pc.margin")}</strong></label>
        {canEdit ? (
          <span className="discount-row">
            <input id="pc-margin" inputMode="decimal" maxLength={5} value={margin} onChange={(e) => setMargin(e.target.value.replace(/[^\d.,]/g, "").replace(",", "."))} />
            <span>%</span>
            <button type="button" className="btn small" disabled={busy !== null || margin === String(minMarginPct) || !margin} onClick={() => send("margin", { action: "setMargin", minMarginPct: margin }, t("books.saved"))}>{t("books.save")}</button>
          </span>
        ) : <strong> {minMarginPct}%</strong>}
        <span className="small muted">{t("pc.marginHint")}</span>
      </div>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      <div className="table-wrap card"><table className="stack stack-title price-table">
        <thead><tr><th>{t("orders.book")}</th><th className="num">{t("pc.price")}</th><th className="num">{t("pc.cost")}</th><th className="num">{t("pc.marginCol")}</th><th>{t("pc.suggest")}</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.bookId} className={`pc-${r.level.toLowerCase()}`}>
            <td data-label={t("orders.book")}><strong>{r.title}</strong><div className="small muted">{r.subject}{r.pages ? ` · ${t("pc.pages", { n: r.pages })}` : ""}</div></td>
            <td data-label={t("pc.price")} className="num">{formatUZS(r.priceTiyin)}</td>
            <td data-label={t("pc.cost")} className="num">{r.complete ? formatUZS(r.costTiyin) : "—"}
              {r.complete && <div className="small muted">{t("pc.split", { m: formatUZS(r.materialsTiyin), p: formatUZS(r.payTiyin) })}</div>}</td>
            <td data-label={t("pc.marginCol")} className="num"><span className={`pc-badge ${r.level.toLowerCase()}`}>{r.marginPct == null ? t("pc.unknown") : `${t(`pc.level.${r.level}`)} ${r.marginPct}%`}</span></td>
            <td data-label={t("pc.suggest")}>
              {r.level === "UNKNOWN" ? <span className="small muted">{t("pc.noRecipe")}</span>
                : r.suggestedTiyin != null && r.suggestedTiyin > r.priceTiyin ? (
                  <span className="pc-suggest"><strong>{formatUZS(r.suggestedTiyin)}</strong>
                    {canEdit && <button type="button" className="btn small" disabled={busy !== null}
                      onClick={() => send(r.bookId, { action: "setPrice", bookId: r.bookId, priceTiyin: r.suggestedTiyin }, t("pc.priceSet", { title: r.title, sum: formatUZS(r.suggestedTiyin!) }))}>{busy === r.bookId ? "…" : t("pc.apply")}</button>}</span>
                ) : <span className="small ok-text">✓</span>}
            </td>
          </tr>
        ))}</tbody>
      </table></div>
    </>
  );
}
