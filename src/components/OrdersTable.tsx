import Link from "next/link";
import StatusBadge from "./StatusBadge";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { t } from "@/i18n";
import { paymentState, type OrderRow } from "@/lib/services/orders";

export function PaymentBadge({ o }: { o: Pick<OrderRow, "status" | "paidTiyin" | "remainingTiyin"> }) {
  const st = paymentState(o);
  if (st === "NONE") return <span className="muted">—</span>;
  return <span className={`badge pay-${st.toLowerCase()}`}>{t(`admin.orders.pay.${st}`)}</span>;
}

export default function OrdersTable({ rows, base, showOrg }: { rows: OrderRow[]; base: string; showOrg?: boolean }) {
  if (!rows.length) return <div className="card muted">{t("orders.empty")}</div>;
  return (
    <div className="table-wrap">
      <table className="stack">
        <thead><tr>
          <th>{t("orders.number")}</th>{showOrg && <th>{t("orders.customer")}</th>}{showOrg && <th>{t("admin.orders.phone")}</th>}<th>{t("orders.date")}</th>
          <th>{t("admin.orders.copies")}</th><th className="num">{t("orders.total")}</th>
          {showOrg ? <th>{t("admin.orders.payment")}</th> : <th className="num">{t("payments.remaining")}</th>}
          <th>{t("orders.status")}</th>
        </tr></thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id} className="clickable">
              <td data-label={t("orders.number")}><Link className="code-link" href={`${base}/${o.id}`}><strong>{o.code}</strong></Link>{showOrg && <div className="small muted">{o.placedVia === "PRINTORA" ? t("orders.viaPrintora") : t("orders.viaWorkspace")}</div>}</td>
              {showOrg && <td data-label={t("orders.customer")}><Link className="row-link" href={`/internal/customers/${o.orgId}`}>{o.orgName}</Link></td>}
              {showOrg && <td data-label={t("admin.orders.phone")} className="small nowrap">{o.orgPhone ? formatPhone(o.orgPhone) : "—"}</td>}
              <td data-label={t("orders.date")} className="small nowrap">{formatDate(o.createdAt)}</td>
              <td data-label={t("admin.orders.copies")} className="small">{t("orders.copies", { lines: o.lines, copies: o.copies })}</td>
              <td data-label={t("orders.total")} className="num"><strong>{formatUZS(o.totalTiyin)}</strong></td>
              {showOrg
                ? <td data-label={t("admin.orders.payment")}><PaymentBadge o={o} /></td>
                : <td data-label={t("payments.remaining")} className={`num${o.remainingTiyin > 0 ? " owed" : " muted"}`}>{o.remainingTiyin > 0 ? formatUZS(o.remainingTiyin) : "—"}</td>}
              <td data-label={t("orders.status")}><StatusBadge status={o.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
