import NavLink from "./NavLink";
import LogoutButton from "./LogoutButton";
import Icon from "./Icon";
import { t } from "@/i18n";
import { localTestMode } from "@/lib/testMode";
import { staffHome, type Permission } from "@/lib/auth/permissions";

/**
 * PRINTORA admin layout — left sidebar, top header (presentation demo, PO 10.11.2026).
 * 018 (PO 14.11.2026): the menu shows only the sections this person's position may open.
 */
export default function AdminShell({ who, permissions, children }: { who: { name: string; role: string }; permissions: Permission[]; children: React.ReactNode }) {
  const link = (href: string, label: string, icon: string, perm: Permission, exact = false) => ({ href, label, icon, perm, exact });
  const groups = [
    { title: t("admin.sections.sales"), links: [
      link("/internal", t("nav.dashboard"), "dashboard", "dashboard.view", true),
      link("/internal/orders", t("nav.orders"), "orders", "orders.view"),
      link("/internal/production", t("prod.nav"), "printer", "production.view"),
      link("/internal/books", t("nav.books"), "book", "books.view"),
      link("/internal/customers", t("nav.customers"), "users", "customers.view"),
      link("/internal/requests", t("requests.nav"), "inbox", "books.manage"),
      link("/internal/pricing", t("calc.nav"), "calc", "prices.view"),
    ] },
    { title: t("admin.sections.manage"), links: [
      link("/internal/finance", t("fin.nav"), "wallet", "finance.view"),
      link("/internal/debts", t("nav.debts"), "wallet", "debts.view"),
      link("/internal/reports", t("nav.reports"), "chart", "reports.view"),
      link("/internal/messages", t("msg.nav"), "send", "messages.manage"),
      link("/internal/staff", t("staff.nav"), "users", "staff.manage"),
    ] },
  ].map((g) => ({ ...g, links: g.links.filter((l) => permissions.includes(l.perm)) })).filter((g) => g.links.length > 0);
  return (
    <div className="admin">
      <aside className="admin-side">
        <a className="admin-logo" href={staffHome({ permissions })}><img src="/brand/printora-logo-color.svg" alt={t("app.name")} width={121} height={40} /></a>
        <nav className="admin-nav" aria-label={t("admin.menu")}>
          {groups.map((g) => (
            <div key={g.title} className="admin-nav-group">
              <div className="admin-nav-title">{g.title}</div>
              {g.links.map((l) => <NavLink key={l.href} href={l.href} exact={l.exact}><Icon name={l.icon} /><span>{l.label}</span></NavLink>)}
            </div>
          ))}
        </nav>
        <div className="admin-side-foot small muted">{t("app.tagline")}</div>
      </aside>
      <div className="admin-main">
        <header className="admin-top">
          <div className="admin-top-title">{t("admin.title")}</div>
          {localTestMode() && <span className="pill demo">{t("admin.demoPill")}</span>}
          <div className="admin-who">
            <span className="avatar" aria-hidden>{who.name.trim().charAt(0).toUpperCase()}</span>
            <span className="admin-who-text"><strong>{who.name}</strong><span className="small muted">{who.role}</span></span>
            <LogoutButton />
          </div>
        </header>
        <main className="admin-page">{children}</main>
      </div>
    </div>
  );
}
