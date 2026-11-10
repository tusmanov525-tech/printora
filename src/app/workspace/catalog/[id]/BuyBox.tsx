"use client";
import { useState } from "react";
import Link from "next/link";
import { Stepper } from "@/components/AddToCart";
import { setQty, useCart } from "@/components/cart";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

/** Choose a quantity and add it to the cart (the cart lives in the browser; prices come from the server at ordering). */
export default function BuyBox({ orgId, bookId, title, priceTiyin }: { orgId: string; bookId: string; title: string; priceTiyin: number }) {
  const cart = useCart(orgId);
  const inCart = cart[bookId] ?? 0;
  const [qty, setLocal] = useState(1);
  const [added, setAdded] = useState(false);
  return (
    <div className="buy-box">
      <div className="buy-row">
        <div className="field" style={{ margin: 0 }}>
          <label>{t("store.qty")}</label>
          <Stepper value={qty} onChange={(n) => { setLocal(Math.max(1, Math.min(n, 10000))); setAdded(false); }} label={title} />
        </div>
        <div className="buy-sum"><span className="small muted">{t("orders.total")}</span><strong>{formatUZS(priceTiyin * qty)}</strong></div>
      </div>
      <button className="btn block big" onClick={() => { setQty(orgId, bookId, inCart + qty); setAdded(true); }}>{t("store.addN")}</button>
      {(added || inCart > 0) && (
        <div className="alert ok buy-added" role="status">
          <span>{added ? `${t("store.added")} · ` : ""}{t("store.inCartN", { n: inCart })}</span>
          <Link href="/workspace/cart" className="btn secondary">{t("store.toCart")}</Link>
        </div>
      )}
    </div>
  );
}
