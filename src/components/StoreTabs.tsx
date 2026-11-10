"use client";
import NavLink from "./NavLink";
import Icon from "./Icon";
import { useCart } from "./cart";
import { t } from "@/i18n";

/** Customer store navigation: bottom tab bar on phones, inline menu on wide screens. */
export default function StoreTabs({ orgId }: { orgId: string }) {
  const cart = useCart(orgId);
  const copies = Object.values(cart).reduce((a, b) => a + b, 0);
  const tabs = [
    { href: "/workspace", label: t("store.tabs.home"), icon: "home", exact: true },
    { href: "/workspace/catalog", label: t("store.tabs.catalog"), icon: "grid" },
    { href: "/workspace/cart", label: t("store.tabs.cart"), icon: "cart", badge: copies },
    { href: "/workspace/orders", label: t("store.tabs.orders"), icon: "orders" },
    { href: "/workspace/balance", label: t("store.tabs.balance"), icon: "wallet" },
  ];
  return (
    <nav className="tabbar" aria-label={t("admin.menu")}>
      {tabs.map((x) => (
        <NavLink key={x.href} href={x.href} exact={x.exact} className="tab">
          <span className="tab-icon"><Icon name={x.icon} size={22} />{x.badge ? <span className="tab-badge" aria-label={t("cart.inCart", { n: x.badge })}>{x.badge > 999 ? "999+" : x.badge}</span> : null}</span>
          <span className="tab-label">{x.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
