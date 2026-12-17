import Link from "next/link";
import DueBadge from "@/components/DueBadge";
import StatusBadge from "./StatusBadge";
import OrderHistory from "./OrderHistory";
import Icon from "./Icon";
import { formatUZS } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { t } from "@/i18n";
import type { getOrder } from "@/lib/services/orders";

type O = NonNullable<Awaited<ReturnType<typeof getOrder>>>;
export default function OrderDetail({ order, back, created, showOrg, actions, payments, deliveryEditor, headExtra, dueEditor, dispatchTools, files }: {
  /** 042: staff-only editor for the due date */
  dueEditor?: React.ReactNode;
  dispatchTools?: React.ReactNode; // 045
  /** extra button next to "Hisob" (e.g. the customer's "Qayta buyurtma") */
  headExtra?: React.ReactNode;
  order: O; back: string; created?: boolean; showOrg?: boolean; actions?: React.ReactNode;
  /** PO 13.11.2026 (option b): staff-only editor for delivery details */
  deliveryEditor?: React.ReactNode;
  /** Step 4 (D-41): payments panel */
  payments?: React.ReactNode;
  /** 074: the order's PDF files */
  files?: React.ReactNode;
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
      <div className="page-head"><div><h1>{t("orders.detail", { n: order.code })}</h1><div className="muted small">{formatDateTime(order.createdAt)}</div>
        {/* 060 (PO 1.12.2026): the estimated ready day */}
        {order.etaDate && ["CONFIRMED", "PRINTING"].includes(order.status) && <div className="small eta-line">⏱️ {t("eta.order", { d: formatDate(order.etaDate) })}</div>}
        {(order.dueDate || dueEditor) && <div className="due-line"><DueBadge due={order.dueDate} done={["READY", "DELIVERED", "CANCELLED"].includes(order.status)} />{dueEditor}</div>}</div>
        <div className="head-actions"><StatusBadge status={order.status} />{headExtra}<a className="btn secondary" href={`/invoice/${order.id}`}>{t("invoice.open")}</a></div></div>
      <div className="split">
        <div className="main-col">
          <div className="table-wrap">
            <table className="stack">
              <thead><tr><th>{t("orders.book")}</th><th className="num">{t("orders.unit")}</th><th className="num">{t("orders.qty")}</th><th className="num">{t("orders.sum")}</th></tr></thead>
              <tbody>
                {order.items.map((i, k) => (
                  <tr key={k}>
                    <td data-label={t("orders.book")}>{i.title.replace(/\s*\(TEST\)$/, "")}
                      {i.paperName && <div className="small muted">{i.formatCode && <>{t("fmt.label")}: {i.formatCode}{i.formatPct != null && i.formatPct !== 100 ? ` (${i.formatPct}%)` : ""} · </>}{t("paper.label")}: {i.paperName}{i.paperSurchargeTiyin > 0 ? ` (+${formatUZS(i.paperSurchargeTiyin)})` : ""}{i.coverName ? ` · ${i.coverName} (+${formatUZS(i.coverTiyin)})` : ""}</div>}</td>
                    <td data-label={t("orders.unit")} className="num">{formatUZS(i.unitTiyin)}</td>
                    <td data-label={t("orders.qty")} className="num">{i.quantity}</td>
                    <td data-label={t("orders.sum")} className="num">{formatUZS(i.totalTiyin)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {order.discountPct > 0 && <tr className="discount-row-t"><td colSpan={3}>{t("discount.applied", { p: order.discountPct })}</td><td className="num ok-text">−{formatUZS(order.savedTiyin)}</td></tr>}
                <tr><td colSpan={3}>{t("orders.total")}</td><td className="num">{formatUZS(order.totalTiyin)}</td></tr>
              </tfoot>
            </table>
          </div>
          {order.payTerm && order.status !== "CANCELLED" && (
            <div className={`card term-box ${order.payTerm.toLowerCase()}${order.repricedAt ? " late" : ""}`}>
              <div className="card-head"><h2>{t("term.title")}: {order.payTerm === "FAST" ? t("term.fast") : t("term.credit")}</h2></div>
              <p className="small" style={{ margin: 0 }}>
                {order.repricedAt ? t("term.repriced", { d: formatDateTime(order.repricedAt), p: order.creditPct, fast: formatUZS(order.fastTotalTiyin) })
                  : order.payTerm === "CREDIT" ? t("term.creditOrder", { p: order.creditPct, fast: formatUZS(order.fastTotalTiyin) })
                  : order.payDue ? t("term.fastDue", { d: formatDate(order.payDue), p: order.creditPct })
                  : t("term.fastWait", { n: order.payDays ?? 0, p: order.creditPct })}
              </p>
            </div>
          )}
          {order.deliveryMethod && order.status !== "CANCELLED" && (
            <div className={`card dlv-box ${order.deliveryMethod.toLowerCase()}`}>
              <div className="card-head"><h2>{order.deliveryMethod === "PRINTORA" ? "🚚" : "🚕"} {t("delivery2.deliveryBlock")}: {t(`delivery2.method.${order.deliveryMethod}`)}</h2></div>
              {order.dispatch ? (
                <dl className="kv">
                  <dt>{t("orders.status")}</dt><dd><strong>{order.dispatch.taxiPhone ? t("delivery2.customerSentTaxi") : t("delivery2.customerSentOwn")}</strong> · {formatDateTime(order.dispatch.at)}</dd>
                  {order.dispatch.courier && (<><dt>{t("delivery2.by")}</dt><dd>{order.dispatch.courier}</dd></>)}
                  {order.dispatch.taxiPhone && (<><dt>{t("delivery2.driver")}</dt><dd><a href={`tel:${order.dispatch.taxiPhone}`}>{formatPhone(order.dispatch.taxiPhone)}</a></dd></>)}
                  {order.dispatch.taxiCar && (<><dt>{t("delivery2.car")}</dt><dd>{order.dispatch.taxiCar}</dd></>)}
                </dl>
              ) : order.status !== "DELIVERED" && <p className="small muted" style={{ margin: 0 }}>{order.deliveryMethod === "TAXI" ? t("delivery2.customerTaxi") : t("delivery2.customerPrintora")}</p>}
              {dispatchTools}
            </div>
          )}
          {order.receipt && (
            <div className="card receipt-done">
              <div className="card-head"><h2>{t("receipt.title")}</h2></div>
              <dl className="kv">
                <dt>{t("orders.status")}</dt><dd><strong>{order.receipt.via === "CUSTOMER" ? t("receipt.viaCustomer") : t("receipt.viaStaff")}</strong>{order.receipt.by ? ` (${order.receipt.by})` : ""}</dd>
                {order.receipt.name && (<><dt>{t("receipt.name")}</dt><dd>{order.receipt.name}</dd></>)}
                <dt>{t("receipt.at")}</dt><dd>{formatDateTime(order.receipt.at)}</dd>
                {order.receipt.note && (<><dt>{order.receipt.via === "STAFF" ? t("receipt.staffHow") : t("orders.note")}</dt><dd>{order.receipt.note}</dd></>)}
              </dl>
            </div>
          )}
          <div className="card">
            <div className="card-head"><h2>{t("delivery.title")}</h2></div>
            {order.delivery ? (
              <dl className="kv">
                <dt>{t("delivery.recipient")}</dt><dd><strong>{order.delivery.name}</strong></dd>
                <dt>{t("delivery.phone")}</dt><dd><a href={`tel:${order.delivery.phone}`}>{formatPhone(order.delivery.phone)}</a></dd>
                <dt>{t("delivery.address")}</dt><dd>{order.delivery.address}</dd>
              </dl>
            ) : <p className="small muted" style={{ marginTop: 0 }}>{t("delivery.none")}</p>}
            {deliveryEditor}
            {order.deliveryHistory.length > 0 && (
              <div className="delivery-history">
                <h3 className="small">{t("delivery.history")}</h3>
                <ul className="timeline">
                  {order.deliveryHistory.map((h, i) => (
                    <li key={i}>
                      <span className="small muted">{formatDateTime(h.at)}</span>
                      <div className="small">
                        <div>{t("delivery.was")}: {h.before ? `${h.before.name}, ${formatPhone(h.before.phone)}, ${h.before.address}` : t("delivery.empty")}</div>
                        <div>{t("delivery.now")}: <strong>{h.after ? `${h.after.name}, ${formatPhone(h.after.phone)}, ${h.after.address}` : t("delivery.empty")}</strong></div>
                        <div className="muted">«{h.reason}»{h.by ? ` · ${h.by}` : ""}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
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
                <h2 style={{ marginTop: showOrg ? 16 : 0 }}>{t("orders.note")}</h2>
                <p className="note-text">{order.note}</p>
              </>)}
            </div>
          )}
        </div>
        <div className="side">
        {actions && <div className="card">{actions}</div>}
        {files && <div className="card">{files}</div>}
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
