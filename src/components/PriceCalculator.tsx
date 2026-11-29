"use client";
import { useState } from "react";
import { calculatePrice, type TariffItem, type TariffRule } from "@/lib/pricing";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

export interface CalcPaper { id: string; name: string; perPageTiyin: number; isDefault: boolean; formatId: string }
export interface CalcFormat { id: string; code: string; coverItemId: string | null; isDefault: boolean }

/**
 * PO 14.11.2026: book price calculator — pages per page type, per-copy services, copies → price.
 * PO 19.11.2026: also the format (it ticks its cover) and the paper type (its per-page surcharge) — for customers
 * who do not order on the site themselves.
 */
export default function PriceCalculator({ items, rules, papers = [], formats = [] }: { items: TariffItem[]; rules: TariffRule[]; papers?: CalcPaper[]; formats?: CalcFormat[] }) {
  const fmts = formats.filter((f) => papers.some((p) => p.formatId === f.id));
  const firstFmt = fmts.find((f) => f.isDefault) ?? fmts[0] ?? null;
  const defPaper = (fid: string | undefined) => papers.find((p) => p.formatId === fid && p.isDefault) ?? papers.find((p) => p.formatId === fid) ?? null;
  const [pages, setPages] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<string[]>(firstFmt?.coverItemId && items.some((i) => i.id === firstFmt.coverItemId && i.priceTiyin != null) ? [firstFmt.coverItemId] : []);
  const [copies, setCopies] = useState("100");
  const [fmtId, setFmtId] = useState(firstFmt?.id ?? "");
  const [paperId, setPaperId] = useState(defPaper(firstFmt?.id)?.id ?? "");
  const num = (s: string | undefined) => parseInt((s ?? "").replace(/\D/g, "") || "0", 10);
  const paper = papers.find((p) => p.id === paperId) ?? null;
  // 041 (PO 29.11.2026): only the chosen format's page prices (and those for any format) can be filled in
  const fmtCode = fmts.find((f) => f.id === fmtId)?.code ?? null;
  const fits = (i: TariffItem) => !fmtCode || !i.formatCode || i.formatCode === fmtCode;
  // PO 29.11.2026: «A4 tanlasa, faqat A3 muqova chiqadi va A5 tanlasa faqat A4 muqova» — a cover that belongs to a
  // format shows only with that format; covers of no format (e.g. a spiral binding) stay for every format
  const formatCovers = new Set(fmts.map((f) => f.coverItemId).filter(Boolean) as string[]);
  const myCover = fmts.find((f) => f.id === fmtId)?.coverItemId ?? null;
  const shown = (i: TariffItem) => i.kind === "PAGE" ? fits(i) : !formatCovers.has(i.id) || i.id === myCover;
  const r = calculatePrice(items, rules, { pages: Object.fromEntries(Object.entries(pages).filter(([k]) => { const it = items.find((x) => x.id === k); return !it || fits(it); }).map(([k, v]) => [k, num(v)])), chosen: chosen.filter((id) => { const it = items.find((x) => x.id === id); return !it || shown(it); }), copies: num(copies),
    paper: paper ? { name: `${t("paper.label")}: ${paper.name}`, perPageTiyin: paper.perPageTiyin } : null });
  // switching the format ticks its cover (and unticks the other format's cover) and picks its default paper
  const pickFormat = (id: string) => {
    const old = fmts.find((f) => f.id === fmtId)?.coverItemId, next = fmts.find((f) => f.id === id)?.coverItemId;
    let c = chosen.filter((x) => x !== old);
    if (next && items.some((i) => i.id === next && i.priceTiyin != null) && !c.includes(next)) c = [...c, next];
    setChosen(c); setFmtId(id); setPaperId(defPaper(id)?.id ?? "");
  };
  const pageItems = items.filter((i) => i.kind === "PAGE" && fits(i));
  const copyItems = items.filter((i) => i.kind !== "PAGE" && shown(i));
  const noPrice = <span className="small muted"> — {t("calc.noPrice")}</span>;

  return (
    <div className="calc">
      <div className="calc-inputs">
        {fmts.length > 0 && (<>
          <h3>{t("calc.paperTitle")}</h3>
          {fmts.length > 1 && (
            <div className="calc-row"><label htmlFor="cp-fmt">{t("fmt.label")}</label>
              <select id="cp-fmt" value={fmtId} onChange={(e) => pickFormat(e.target.value)}>
                {fmts.map((f) => <option key={f.id} value={f.id}>{f.code}</option>)}
              </select></div>
          )}
          <div className="calc-row"><label htmlFor="cp-paper">{t("paper.choose")}</label>
            <select id="cp-paper" value={paperId} onChange={(e) => setPaperId(e.target.value)}>
              {papers.filter((p) => p.formatId === fmtId).map((p) => <option key={p.id} value={p.id}>{p.name}{p.perPageTiyin > 0 ? ` (+${formatUZS(p.perPageTiyin)} / ${t("calc.page")})` : ""}</option>)}
            </select></div>
        </>)}
        <h3>{t("calc.pages")}</h3>
        {pageItems.length === 0 && <p className="small muted">{t("calc.empty")}</p>}
        {pageItems.map((i) => (
          <div className="calc-row" key={i.id}>
            <label htmlFor={`cp-${i.id}`}>{i.name}{i.priceTiyin == null ? noPrice : <span className="small muted"> · {formatUZS(i.priceTiyin)}</span>}</label>
            <input id={`cp-${i.id}`} type="text" inputMode="numeric" placeholder="0" disabled={i.priceTiyin == null}
              value={pages[i.id] ?? ""} onChange={(e) => setPages({ ...pages, [i.id]: e.target.value.replace(/\D/g, "").slice(0, 4) })} />
          </div>
        ))}
        {copyItems.length > 0 && <h3>{t("calc.perCopy")}</h3>}
        {copyItems.map((i) => (
          <label className="check" key={i.id}>
            <input type="checkbox" disabled={i.priceTiyin == null} checked={chosen.includes(i.id)}
              onChange={(e) => setChosen(e.target.checked ? [...chosen, i.id] : chosen.filter((x) => x !== i.id))} />
            <span>{i.name}{i.priceTiyin == null ? noPrice : <span className="small muted"> · {formatUZS(i.priceTiyin)}</span>}</span>
          </label>
        ))}
        <h3>{t("calc.copies")}</h3>
        <div className="calc-row">
          <label htmlFor="cp-copies">{t("calc.copiesLabel")}</label>
          <input id="cp-copies" type="text" inputMode="numeric" value={copies} onChange={(e) => setCopies(e.target.value.replace(/\D/g, "").slice(0, 7))} />
        </div>
      </div>
      <div className="calc-result" aria-live="polite">
        <h3>{t("calc.result")}</h3>
        {r.lines.length === 0 ? <p className="small muted">{t("calc.hint")}</p> : (
          <>
            <ul className="sum-lines">
              {r.lines.map((l, k) => <li key={k}><span>{l.name}{l.qty > 1 ? ` × ${l.qty}` : ""}</span><span className="num">{formatUZS(l.totalTiyin)}</span></li>)}
            </ul>
            <div className="sum-row total-row"><span>{t("calc.oneCopy")}</span><strong>{formatUZS(r.perCopyTiyin)}</strong></div>
            <div className="sum-row"><span>{t("calc.subtotal", { n: r.copies })}</span><span>{formatUZS(r.subtotalTiyin)}</span></div>
            {r.discountPercent > 0 && <div className="sum-row ok-text"><span>{t("calc.discount", { p: r.discountPercent })}</span><span>−{formatUZS(r.discountTiyin)}</span></div>}
            <div className="sum-row total-row"><span>{t("orders.total")}</span><span className="total">{formatUZS(r.totalTiyin)}</span></div>
            {r.discountPercent > 0 && <div className="sum-row small muted"><span>{t("calc.oneCopyAfter")}</span><span>{formatUZS(r.perCopyAfterDiscountTiyin)}</span></div>}
            {r.notes.map((n, k) => <div className="alert ok" style={{ margin: "10px 0 0" }} key={k}>✓ {n}</div>)}
          </>
        )}
      </div>
    </div>
  );
}
