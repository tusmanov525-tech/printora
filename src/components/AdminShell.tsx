import { Suspense } from "react";
import AdminNav, { type NavGroup, type NavItem } from "./AdminNav";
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
  // PO 18.11.2026: five sections; each opens to show its pages (only those this position may open)
  const item = (href: string, label: string, icon: string, perm: Permission | null, extra: Partial<NavItem> = {}) => ({ href, label, icon, perm, ...extra });
  const groups: NavGroup[] = [
    { key: "home", label: t("nav.dashboard"), icon: "dashboard", items: [item("/internal", t("nav.dashboard"), "dashboard", "dashboard.view", { exact: true })] },
    // PO 25.11.2026: every staff member sees their own pay — no permission needed
    { key: "me", label: t("tasks.nav"), icon: "check", items: [
      item("/internal/my-tasks", t("tasks.nav"), "check", null),
      item("/internal/my-pay", t("myPay.nav"), "wallet", null),
    ] },
    { key: "sales", label: t("admin.sections.sales"), icon: "cart", items: [
      item("/internal/orders", t("nav.orders"), "orders", "orders.view"),
      item("/internal/delivery", t("delivery2.nav"), "send", "orders.view"), // 045 (PO 30.11.2026)
      item("/internal/complaints", t("cmp.nav"), "inbox", "orders.view"), // 056 (PO 30.11.2026)
      item("/internal/files", t("files.nav"), "box", "orders.view"), // 074 (PO 17.12.2026)
      item("/internal/customers", t("nav.customers"), "users", "customers.view"),
      item("/internal/quiet-customers", t("quiet.nav"), "users", "customers.view"), // 049 (PO 30.11.2026)
      item("/internal/pricing", t("calc.nav"), "calc", "prices.view"),
    ] },
    { key: "production", label: t("admin.sections.production"), icon: "printer", items: [
      item("/internal/production", t("admin.sections.queue"), "printer", "production.view"),
      item("/internal/tasks", t("tasks.board.nav"), "check", "production.assign"), // PO 25.11.2026
      item("/internal/equipment", t("eq.nav"), "printer", "production.view"), // 067 (PO 02.12.2026)
      item("/internal/books", t("nav.books"), "book", "books.view"),
      item("/internal/requests", t("requests.nav"), "inbox", "books.manage"),
    ] },
    { key: "warehouse", label: t("wh.nav"), icon: "box", items: [
      item("/internal/warehouse", t("wh.tabMaterials"), "box", "warehouse.view", { tab: "" }),
      item("/internal/warehouse?tab=books", t("wh.tabBooks"), "book", "warehouse.view", { tab: "books" }),
      item("/internal/warehouse?tab=debts", t("wh.tabDebts"), "wallet", "warehouse.view", { tab: "debts" }),
      item("/internal/warehouse?tab=check", t("check.tab"), "chart", "warehouse.view", { tab: "check" }),
      item("/internal/purchase-plan", t("plan.nav"), "calc", "warehouse.view"), // PO 30.11.2026
      item("/internal/purchase-orders", t("po.nav"), "inbox", "warehouse.view"), // 058 (PO 30.11.2026)
    ] },
    { key: "money", label: t("fin.nav"), icon: "wallet", items: [
      item("/internal/finance", t("fin.tabCash"), "wallet", "finance.view", { tab: "" }),
      item("/internal/finance?tab=income", t("fin.tabIncome"), "plus", "finance.view", { tab: "income" }),
      item("/internal/finance?tab=expense", t("fin.tabExpense"), "minus", "finance.view", { tab: "expense" }),
      item("/internal/debts", t("nav.debts"), "inbox", "debts.view"),
      item("/internal/reports", t("nav.reports"), "chart", "reports.view"),
    ] },
    { key: "manage", label: t("admin.sections.manage"), icon: "users", items: [
      item("/internal/staff", t("staff.nav"), "users", "staff.manage"),
      item("/internal/payroll", t("pay.nav"), "wallet", "payroll.view"),
      item("/internal/attendance", t("att.nav"), "check", "payroll.view"), // 055 (PO 30.11.2026)
      item("/internal/messages", t("msg.nav"), "send", "messages.manage"),
      item("/internal/backup", t("backup.nav"), "inbox", "staff.manage"), // 034 (PO 27.11.2026): the Owner only
      item("/internal/site", t("site.nav"), "home", "staff.manage"), // 038 (PO 27.11.2026): the landing page, the Owner only
    ] },
  ].map((g) => ({ ...g, items: g.items.filter((i) => i.perm === null || permissions.includes(i.perm)).map(({ perm: _perm, ...i }) => i) })).filter((g) => g.items.length > 0);
  return (
    <div className="admin">
      <aside className="admin-side">
        <a className="admin-logo" href={staffHome({ permissions })}><img src="/brand/printora-logo-color.svg" alt={t("app.name")} width={121} height={40} /></a>
        <Suspense fallback={null}><AdminNav groups={groups} label={t("admin.menu")} /></Suspense>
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
