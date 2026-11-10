"use client";
import { setQty, useCart } from "./cart";
import { t } from "@/i18n";

export default function AddToCart({ orgId, bookId, title }: { orgId: string; bookId: string; title: string }) {
  const cart = useCart(orgId);
  const q = cart[bookId] ?? 0;
  if (!q) return <button className="btn secondary block" onClick={() => setQty(orgId, bookId, 1)} aria-label={`${t("cart.add")}: ${title}`}>{t("cart.add")}</button>;
  return <Stepper value={q} onChange={(n) => setQty(orgId, bookId, n)} label={title} />;
}

export function Stepper({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="stepper" role="group" aria-label={`${t("cart.qty")}: ${label}`}>
      <button type="button" onClick={() => onChange(value - 1)} aria-label="−1">−</button>
      <input type="text" inputMode="numeric" value={value} aria-label={t("cart.qty")}
        onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, "") || "0", 10); onChange(n); }} />
      <button type="button" onClick={() => onChange(value + 1)} aria-label="+1">+</button>
    </div>
  );
}
