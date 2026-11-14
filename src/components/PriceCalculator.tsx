"use client";
import { useState } from "react";
import { calculatePrice, type TariffItem, type TariffRule } from "@/lib/pricing";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

/** PO 14.11.2026: book price calculator — pages per page type, per-copy services, copies → price. */
export default function PriceCalculator({ items, rules }: { items: TariffItem[]; rules: TariffRule[] }) {
  const [pages, setPages] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<string[]>([]);
  const [copies, setCopies] = useState("100");
  const num = (s: string | undefined) => parseInt((s ?? "").replace(/\D/g, "") || "0", 10);
  const r = calculatePrice(items, rules, { pages: Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, num(v)])), chosen, copies: num(copies) });
  const pageItems = items.filter((i) => i.kind === "PAGE");
  const copyItems = items.filter((i) => i.kind !== "PAGE");
  const noPrice = <span className="small muted"> — {t("calc.noPrice")}</span>;

  return (
    <div className="calc">
      <div className="calc-inputs">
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
