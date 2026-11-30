"use client";
import { useEffect } from "react";
import { setQty } from "@/components/cart";
import { reorderLines } from "@/lib/reorder";
import { t } from "@/i18n";

/** PO 14.11.2026: puts the books of an old order into the cart (same quantities) and opens the cart. */
export default function ReorderButton({ orgId, code, items, availableIds, auto = false }: {
  orgId: string; code: string; items: { bookId: string; quantity: number }[]; availableIds: string[];
  /** 053: opened from the term reminder («?reorder=1») — fill the cart and open it at once */
  auto?: boolean;
}) {
  const { lines, skipped } = reorderLines(items, availableIds);
  function go() {
    for (const l of lines) setQty(orgId, l.bookId, l.quantity);
    window.location.href = `/workspace/cart?from=${encodeURIComponent(code)}${skipped ? `&skipped=${skipped}` : ""}`;
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (auto && lines.length) go(); }, []);
  if (!lines.length) return <span className="small muted">{t("reorder.none")}</span>;
  return <button type="button" className="btn secondary" onClick={go}>{t("reorder.button")}</button>;
}
