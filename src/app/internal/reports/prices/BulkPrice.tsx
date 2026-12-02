"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";
import { bulkNewPrice, marginOf, ROUNDINGS } from "@/lib/priceBulk";
import type { PriceCheckRow } from "@/lib/services/bookCost";
import type { PriceChange } from "@/lib/services/priceChanges";

type Scope = "all" | "weak" | "subject";

/** 068: «Narxlarni bir yo‘la o‘zgartirish» — a percent, rounding and which books; the table before «Tasdiqlash»; the latest changes */
export default function BulkPrice({ rows, changes, minMarginPct, canEdit, telegram }: { rows: PriceCheckRow[]; changes: PriceChange[]; minMarginPct: number; canEdit: boolean; telegram: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pct, setPct] = useState("");
  const [round, setRound] = useState<number>(100);
  const [scope, setScope] = useState<Scope>("all");
  const subjects = useMemo(() => [...new Set(rows.map((r) => r.subject))].sort(), [rows]);
  const [subject, setSubject] = useState(subjects[0] ?? "");
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const p = Number(pct.replace(",", "."));
  const valid = pct.trim() !== "" && Number.isFinite(p) && p !== 0 && p >= -50 && p <= 100;
  const chosen = rows.filter((r) => scope === "all" || (scope === "weak" ? r.level === "LOSS" || r.level === "LOW" : r.subject === subject));
  const preview = valid ? chosen.map((r) => {
    const next = bulkNewPrice(r.priceTiyin, p, round);
    return { r, next, margin: r.complete ? marginOf(next, r.costTiyin) : null, on: !off.has(r.bookId) && next !== r.priceTiyin };
  }) : [];
  const picked = preview.filter((x) => x.on);
  const loss = picked.filter((x) => x.margin != null && x.margin < 0).length;

  async function send(body: Record<string, unknown>, ok: (d: Record<string, number>) => string, done?: () => void) {
    setBusy(true); setMsg(null);
    const r = await callApi<Record<string, number>>("/api/v1/internal/price-bulk", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: ok(r.data) }); done?.(); router.refresh();
  }
  const toggle = (id: string) => setOff((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <section className="card bulk-card">
      <div className="bulk-head">
        <div><h2 style={{ margin: 0 }}>{t("bulk.title")}</h2><p className="small muted" style={{ margin: "4px 0 0" }}>{t("bulk.hint")}</p></div>
        {canEdit && !open && <button type="button" className="btn small" onClick={() => { setOpen(true); setMsg(null); }}>{t("bulk.open")}</button>}
      </div>
      {msg && <p className={`small ${msg.kind === "error" ? "warn-text" : "ok-text"}`} role={msg.kind === "error" ? "alert" : "status"}>{msg.text}</p>}
      {open && (
        <>
          <div className="rec-form">
            <label>{t("bulk.pct")}<span className="discount-row"><input inputMode="decimal" maxLength={6} placeholder="+8" value={pct} aria-label={t("bulk.pct")}
              onChange={(e) => { setPct(e.target.value.replace(/[^\d.,+-]/g, "")); setOff(new Set()); }} /><span>%</span></span></label>
            <label>{t("bulk.round")}<select value={round} onChange={(e) => setRound(Number(e.target.value))}>{ROUNDINGS.map((r) => <option key={r} value={r}>{t("bulk.roundTo", { n: formatUZS(r * 100) })}</option>)}</select></label>
            <label>{t("bulk.which")}<select value={scope} onChange={(e) => { setScope(e.target.value as Scope); setOff(new Set()); }}>
              <option value="all">{t("bulk.all", { n: rows.length })}</option>
              <option value="weak">{t("bulk.weak", { p: minMarginPct })}</option>
              <option value="subject">{t("bulk.bySubject")}</option>
            </select></label>
            {scope === "subject" && <label>{t("bulk.subject")}<select value={subject} onChange={(e) => { setSubject(e.target.value); setOff(new Set()); }}>{subjects.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>}
            <span className="rec-pay-btns"><button type="button" className="btn small secondary" disabled={busy} onClick={() => { setOpen(false); setPct(""); setOff(new Set()); }}>{t("rec.cancel")}</button></span>
          </div>
          {!valid && pct.trim() !== "" && <p className="small warn-text">{t("bulk.badPct")}</p>}
          {valid && (
            <>
              <div className="table-wrap"><table className="stack stack-title bulk-table">
                <thead><tr><th /><th>{t("bulk.book")}</th><th className="num">{t("bulk.old")}</th><th className="num">{t("bulk.new")}</th><th className="num">{t("pc.cost")}</th><th className="num">{t("bulk.newMargin")}</th></tr></thead>
                <tbody>{preview.map(({ r, next, margin, on }) => (
                  <tr key={r.bookId} className={`${on ? "" : "bulk-off"}${margin != null && margin < 0 ? " bulk-loss" : margin != null && margin < minMarginPct ? " bulk-low" : ""}`}>
                    <td><input type="checkbox" aria-label={r.title} checked={on} disabled={next === r.priceTiyin} onChange={() => toggle(r.bookId)} /></td>
                    <td data-label={t("bulk.book")}><strong>{r.title}</strong><div className="small muted">{r.subject}</div></td>
                    <td data-label={t("bulk.old")} className="num">{formatUZS(r.priceTiyin)}</td>
                    <td data-label={t("bulk.new")} className="num"><strong>{formatUZS(next)}</strong></td>
                    <td data-label={t("pc.cost")} className="num">{r.complete ? formatUZS(r.costTiyin) : "—"}</td>
                    <td data-label={t("bulk.newMargin")} className="num">{margin == null ? "—" : `${margin}%`}{r.marginPct != null && margin != null ? <span className="small muted"> ({r.marginPct}%)</span> : null}</td>
                  </tr>
                ))}</tbody>
              </table></div>
              {loss > 0 && <p className="small warn-text">{t("bulk.lossWarn", { n: loss })}</p>}
              <div className="bulk-confirm">
                <button type="button" className="btn" disabled={busy || picked.length === 0}
                  onClick={() => send({ action: "apply", pct: p, round, lines: picked.map((x) => ({ bookId: x.r.bookId, oldTiyin: x.r.priceTiyin })) },
                    (d) => t("bulk.done", { n: d.changed ?? 0 }), () => { setOpen(false); setPct(""); setOff(new Set()); })}>
                  {t("bulk.confirm", { n: picked.length })}
                </button>
                <span className="small muted">{t("bulk.ordersSafe")}</span>
              </div>
            </>
          )}
        </>
      )}
      {changes.length > 0 && (
        <div className="bulk-history">
          <h3>{t("bulk.history2")}</h3>
          <ul>{changes.map((c) => (
            <li key={c.id} className={c.undoneAt ? "muted" : ""}>
              <span><strong>{c.pct > 0 ? "+" : ""}{c.pct}%</strong> · {t("bulk.nBooks", { n: c.books })} · {formatDateTime(c.at)}{c.by ? ` · ${c.by}` : ""}
                {c.undoneAt && <> · {t("bulk.undone")}</>}{c.notifiedAt && <> · {t("bulk.notified")}</>}</span>
              {canEdit && !c.undoneAt && (
                <span className="bulk-actions">
                  {telegram && !c.notifiedAt && <button type="button" className="btn small secondary" disabled={busy}
                    onClick={() => confirm(t("bulk.notifyAsk")) && send({ action: "notify", id: c.id }, (d) => t("bulk.notifyDone", { n: d.customers ?? 0 }))}>{t("bulk.notify")}</button>}
                  {c.canUndo && <button type="button" className="btn small secondary" disabled={busy}
                    onClick={() => confirm(t("bulk.undoAsk")) && send({ action: "undo", id: c.id }, (d) => t("bulk.undoDone", { n: d.reverted ?? 0 }) + (d.skipped ? " " + t("bulk.undoSkipped", { s: d.skipped }) : ""))}>{t("bulk.undo")}</button>}
                </span>
              )}
            </li>
          ))}</ul>
        </div>
      )}
    </section>
  );
}
