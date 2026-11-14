import Link from "next/link";
import OrdersTable from "@/components/OrdersTable";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { listOrders, ORDER_STATUSES, type OrderStatus } from "@/lib/services/orders";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
export default async function InternalOrdersPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const s = await requireInternal();
  const sp = await searchParams;
  const status = (ORDER_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as OrderStatus) : undefined;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const all = await listOrders({ zone: "internal", userId: s.userId }, { status });
  // demo: search by order number, customer name or phone (in the loaded list)
  const needle = q.toLowerCase();
  const digits = q.replace(/\D/g, "");
  const rows = !q ? all : all.filter((o) => o.code.toLowerCase().includes(needle) || o.orgName.toLowerCase().includes(needle) || (digits.length >= 3 && (o.orgPhone ?? "").includes(digits)));
  const href = (st?: string) => { const p = new URLSearchParams(); if (st) p.set("status", st); if (q) p.set("q", q); const x = p.toString(); return "/internal/orders" + (x ? "?" + x : ""); };
  return (
    <>
      <div className="page-head">
        <div><h1>{t("orders.title")}</h1><div className="muted small">{t("admin.orders.found", { n: rows.length })}</div></div>
        <div className="head-actions">
          <a className="btn secondary" href={"/api/v1/internal/export/orders" + href(status).replace("/internal/orders", "")}>{t("exportX.button")}</a>
          {hasPermission(s.internalRole, "orders.manage") && <Link className="btn" href="/internal/orders/new"><Icon name="plus" size={18} />{t("orders.new")}</Link>}
        </div>
      </div>
      <div className="toolbar">
        <form action="/internal/orders" role="search" className="search-box">
          {status && <input type="hidden" name="status" value={status} />}
          <Icon name="search" size={18} />
          <input type="search" name="q" defaultValue={q} placeholder={t("admin.orders.search")} aria-label={t("admin.orders.search")} />
        </form>
      </div>
      {/* step 3: filter by status */}
      <nav className="chips" aria-label={t("orders.status")}>
        <Link className={`chip${status ? "" : " active"}`} href={href()}>{t("orders.allStatuses")}</Link>
        {ORDER_STATUSES.map((st) => (
          <Link key={st} className={`chip${status === st ? " active" : ""}`} href={href(st)}>{t(`orders.statusLabels.${st}`)}</Link>
        ))}
      </nav>
      {(status || q) && !rows.length ? <div className="card muted">{t("orders.filterEmpty")}</div> : <OrdersTable rows={rows} base="/internal/orders" showOrg />}
    </>
  );
}
