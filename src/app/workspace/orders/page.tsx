import Link from "next/link";
import StatusBadge from "@/components/StatusBadge";
import { requireWorkspace } from "@/lib/auth/server";
import { pageOrders } from "@/lib/services/orders";
import Pager from "@/components/Pager";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** Customer orders as cards (mobile-first; presentation demo, PO 10.11.2026). */
export default async function MyOrdersPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const s = await requireWorkspace();
  const pg = await pageOrders({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId }, { orgId: s.activeOrgId, page: Number((await searchParams).page) || 1 }, 20);
  const rows = pg.rows;
  return (
    <>
      <div className="page-head"><div><h1>{t("orders.myTitle")}</h1><div className="muted small">{pg.total}</div></div></div>
      {rows.length === 0 ? (
        <div className="card empty-card"><p className="muted" style={{ marginTop: 0 }}>{t("store.orders.empty")}</p><Link className="btn" href="/workspace/catalog">{t("store.orders.start")}</Link></div>
      ) : (
        <ul className="order-cards">
          {rows.map((o) => (
            <li key={o.id}>
              <Link href={`/workspace/orders/${o.id}`} className="order-card">
                <div className="oc-top"><strong className="oc-code">{o.code}</strong><StatusBadge status={o.status} /></div>
                <div className="oc-mid small muted">{formatDate(o.createdAt)} · {t("orders.copies", { lines: o.lines, copies: o.copies })}</div>
                <div className="oc-bottom"><strong>{formatUZS(o.totalTiyin)}</strong>{o.remainingTiyin > 0 && <span className="small owed">{t("store.orders.owed", { sum: formatUZS(o.remainingTiyin) })}</span>}</div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pager page={pg.page} pages={pg.pages} href={(n) => `/workspace/orders${n > 1 ? `?page=${n}` : ""}`} />
    </>
  );
}
