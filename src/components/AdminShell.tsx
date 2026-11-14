import NavLink from "./NavLink";
import LogoutButton from "./LogoutButton";
import Icon from "./Icon";
import { t } from "@/i18n";
import { localTestMode } from "@/lib/testMode";

/** Presentation demo (PO 10.11.2026): PRINTORA admin layout — left sidebar, top header. */
export default function AdminShell({ who, children }: { who: { name: string; role: string }; children: React.ReactNode }) {
  const groups = [
    { title: t("admin.sections.sales"), links: [
      { href: "/internal", label: t("nav.dashboard"), icon: "dashboard", exact: true },
      { href: "/internal/orders", label: t("nav.orders"), icon: "orders" },
      { href: "/internal/production", label: t("prod.nav"), icon: "printer" },
      { href: "/internal/books", label: t("nav.books"), icon: "book" },
      { href: "/internal/customers", label: t("nav.customers"), icon: "users" },
      { href: "/internal/requests", label: t("requests.nav"), icon: "inbox" },
      { href: "/internal/pricing", label: t("calc.nav"), icon: "calc" },
    ] },
    { title: t("admin.sections.manage"), links: [
      { href: "/internal/debts", label: t("nav.debts"), icon: "wallet" },
      { href: "/internal/reports", label: t("nav.reports"), icon: "chart" },
      { href: "/internal/messages", label: t("msg.nav"), icon: "send" },
    ] },
  ];
  return (
    <div className="admin">
      <aside className="admin-side">
        <a className="admin-logo" href="/internal"><img src="/brand/printora-logo-color.svg" alt={t("app.name")} width={121} height={40} /></a>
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
