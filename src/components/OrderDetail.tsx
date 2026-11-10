import Link from "next/link";
import StatusBadge from "./StatusBadge";
import OrderHistory from "./OrderHistory";
import Icon from "./Icon";
import { formatUZS } from "@/lib/money";
import { formatDateTime } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { t } from "@/i18n";
import type { getOrder } from "@/lib/services/orders";

type O = NonNullable<Awaited<ReturnType<typeof getOrder>>>;
export default function OrderDetail({ order, back, created, showOrg, actions, payments }: {
  order: O; back: string; created?: boolean; showOrg?: boolean; actions?: React.ReactNode;
  /** Step 4 (D-41): payments panel */
  payments?: React.ReactNode;
}) {
  const copies = order.items.reduce((a, i) => a + i.quantity, 0);
  return (
    <>
      <p className="small back-link"><Link href={back}>← {t("orders.back")}</Link></p>
      {created && (
        <div className="success-card" role="status">
          <span className="success-icon"><Icon name="check" size={28} /></span>
          <div className="success-title">{showOrg ? t("orders.created") : t("store.success.title")}</div>
          <div className="success-number"><span className="small">{t("store.success.number")}</span><strong>{order.code}</strong></div>
          <div className="success-meta">{t("store.success.status")}: <StatusBadge status={order.status} /> · {t("store.checkout.items", { lines: order.items.length, copies })} · <strong>{formatUZS(order.totalTiyin)}</strong></div>
          {!showOrg && <p className="small">{t("store.success.next")}</p>}
          {!showOrg && <div className="success-actions"><Link className="btn" href="/workspace/orders">{t("store.success.toOrders")}</Link><Link className="btn secondary" href="/workspace">{t("store.success.toHome")}</Link></div>}
        </div>
      )}
      <div className="page-head"><div><h1>{t("orders.detail", { n: order.code })}</h1><div className="muted small">{formatDateTime(order.createdAt)}</div></div><StatusBadge status={order.status} /></div>
      <div className="split">
        <div className="main-col">
          <div className="table-wrap">
            <table className="stack">
              <thead><tr><th>{t("orders.book")}</th><th className="num">{t("orders.unit")}</th><th className="num">{t("orders.qty")}</th><th className="num">{t("orders.sum")}</th></tr></thead>
              <tbody>
                {order.items.map((i, k) => (
                  <tr key={k}>
                    <td data-label={t("orders.book")}>{i.title.replace(/\s*\(TEST\)$/, "")}</td>
                    <td data-label={t("orders.unit")} className="num">{formatUZS(i.unitTiyin)}</td>
                    <td data-label={t("orders.qty")} className="num">{i.quantity}</td>
                    <td data-label={t("orders.sum")} className="num">{formatUZS(i.totalTiyin)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>{t("orders.total")}</td><td className="num">{formatUZS(order.totalTiyin)}</td></tr></tfoot>
            </table>
          </div>
          {(showOrg || order.note) && (
            <div className="card">
              {showOrg && (<>
                <div className="card-head"><h2>{t("admin.orders.customerCard")}</h2><Link className="small" href={`/internal/customers/${order.orgId}`}>{t("admin.orders.profile")}</Link></div>
                <dl className="kv">
                  <dt>{t("orders.customer")}</dt><dd><strong>{order.orgName}</strong></dd>
                  <dt>{t("admin.orders.phone")}</dt><dd>{order.orgPhone ? <a href={`tel:${order.orgPhone}`}>{formatPhone(order.orgPhone)}</a> : "—"}</dd>
                  <dt>{t("admin.orders.address")}</dt><dd>{order.orgAddress ?? "—"}</dd>
                </dl>
              </>)}
              {order.note && (<>
                <h2 style={{ marginTop: showOrg ? 16 : 0 }}>{t("admin.orders.delivery")}</h2>
                <p className="note-text">{order.note}</p>
              </>)}
            </div>
          )}
        </div>
        <div className="side">
        {actions && <div className="card">{actions}</div>}
        {payments && <div className="card">{payments}</div>}
        <div className="card">
          <dl className="kv">
            <dt>{t("orders.via")}</dt><dd>{order.placedVia === "PRINTORA" ? t("orders.viaPrintora") : t("orders.viaWorkspace")}</dd>
            {order.creator && (<><dt>{t("orders.createdBy")}</dt><dd>{order.creator}</dd></>)}
          </dl>
          <p className="small muted" style={{ marginBottom: 0 }}>{t("orders.snapshotNote")}</p>
        </div>
        <div className="card"><OrderHistory createdAt={order.createdAt} history={order.history} /></div>
        </div>
      </div>
    </>
  );
}
