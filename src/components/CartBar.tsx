"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart } from "./cart";
import { t } from "@/i18n";

export default function CartBar({ orgId }: { orgId: string }) {
  const cart = useCart(orgId);
  const path = usePathname();
  const lines = Object.keys(cart).length;
  if (!lines || path.startsWith("/workspace/cart")) return null;
  const copies = Object.values(cart).reduce((a, b) => a + b, 0);
  return (
    <div className="cartbar">
      <div className="cartbar-inner">
        <span>{t("cart.bar", { lines, copies })}</span>
        <Link className="btn" href="/workspace/cart">{t("cart.open")}</Link>
      </div>
    </div>
  );
}
