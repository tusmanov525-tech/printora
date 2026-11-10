import StatusBadge from "./StatusBadge";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";
import type { OrderStatus } from "@/lib/services/orders";

interface Ev { from: OrderStatus; to: OrderStatus; note: string | null; at: Date; by: string | null }

/** Step 3: status history (written by the database trigger; customers do not see staff names). */
export default function OrderHistory({ createdAt, history }: { createdAt: Date; history: Ev[] }) {
  return (
    <div className="history">
      <h2>{t("orders.history")}</h2>
      <ol className="timeline">
        <li>
          <StatusBadge status="NEW" />
          <div><div>{t("orders.historyCreated")}</div><div className="small muted">{formatDateTime(createdAt)}</div></div>
        </li>
        {history.map((e, k) => (
          <li key={k}>
            <StatusBadge status={e.to} />
            <div>
              <div className="small muted">
                {formatDateTime(e.at)}{e.by ? ` · ${t("orders.historyBy", { name: e.by })}` : ""}
              </div>
              {e.note && <div className="small">{e.note}</div>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
