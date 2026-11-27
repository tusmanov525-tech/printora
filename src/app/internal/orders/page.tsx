import Link from "next/link";
import OrdersTable from "@/components/OrdersTable";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { ORDER_STATUSES, pageOrders, type OrderStatus } from "@/lib/services/orders";
import Pager from "@/components/Pager";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
export default async function InternalOrdersPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string }> }) {
  const s = await requireInternal("orders.view");
  const sp = await searchParams;
  const status = (ORDER_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as OrderStatus) : undefined;
  const q = (sp.q ?? "").trim().slice(0, 100);
  // review 27.11.2026: searched in the database, shown 50 to a page
  const pg = await pageOrders({ zone: "internal", userId: s.userId }, { status, q, page: Number(sp.page) || 1 });
  const rows = pg.rows;
  const href = (st?: string, page?: number) => { const p = new URLSearchParams(); if (st) p.set("status", st); if (q) p.set("q", q); if (page && page > 1) p.set("page", String(page)); const x = p.toString(); return "/internal/orders" + (x ? "?" + x : ""); };
  return (
    <>
      <div className="page-head">
        <div><h1>{t("orders.title")}</h1><div className="muted small">{t("admin.orders.found", { n: pg.total })}</div></div>
        <div className="head-actions">
          <a className="btn secondary" href={"/api/v1/internal/export/orders" + href(status).replace("/internal/orders", "")}>{t("exportX.button")}</a>
          {hasPermission(s, "orders.manage") && <Link className="btn" href="/internal/orders/new"><Icon name="plus" size={18} />{t("orders.new")}</Link>}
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
      {(status || q) && !rows.length ? <div className="card muted">{t("orders.filterEmpty")}</div> : <><OrdersTable rows={rows} base="/internal/orders" showOrg /><Pager page={pg.page} pages={pg.pages} href={(n) => href(status, n)} /></>}
    </>
  );
}
