import Link from "next/link";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { MIN_ORDERS, MIN_QUIET_DAYS, quietCustomers } from "@/lib/services/quietCustomers";
import { formatUZS } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { t } from "@/i18n";
import CallNote from "./CallNote";

export const dynamic = "force-dynamic";
/** 049 (PO 30.11.2026): regular customers who went quiet — call them before they are lost. */
export default async function QuietCustomersPage() {
  const s = await requireInternal("customers.view");
  const list = await quietCustomers({ zone: "internal", userId: s.userId });
  const toCall = list.filter((c) => !c.calledRecently).length;
  return (
    <>
      <div className="page-head">
        <div><h1 className="staff-h1"><Icon name="users" size={26} />{t("quiet.title")}</h1>
          <div className="muted small">{t("quiet.subtitle", { n: MIN_ORDERS, d: MIN_QUIET_DAYS })}</div></div>
      </div>
      <section className="kpis kpis-4">
        <div className="kpi"><span className="kpi-label">{t("quiet.kpiQuiet")}</span><span className={`kpi-value${list.length ? " warn" : ""}`}>{list.length}</span></div>
        <div className="kpi"><span className="kpi-label">{t("quiet.kpiToCall")}</span><span className={`kpi-value${toCall ? " owed" : ""}`}>{toCall}</span></div>
      </section>
      {list.length === 0 ? <div className="card muted">{t("quiet.empty")}</div> : list.map((c) => (
        <article key={c.orgId} className={`card quiet-card${c.calledRecently ? " called" : ""}`}>
          <div className="quiet-head">
            <div>
              <Link href={`/internal/customers/${c.orgId}`} className="code-link"><strong>{c.name}</strong></Link>
              {c.lastRating != null && c.lastRating <= 2 && <span className="quiet-warn"> ⚠️ {t("quiet.lowRating", { n: c.lastRating })}</span>}
              <div className="small muted">{t("quiet.rhythm", { gap: c.usualGap, since: c.daysSince })}</div>
            </div>
            {c.phone && <a className="btn small secondary" href={`tel:${c.phone}`}>{formatPhone(c.phone)}</a>}
          </div>
          <div className="quiet-info small">
            <span>{t("quiet.last", { d: formatDate(c.lastOrder) })}</span>
            <span>{t("quiet.orders", { n: c.orders })}</span>
            <span>{t("quiet.avg", { sum: formatUZS(c.avgOrderTiyin) })}</span>
            {c.lastRating != null && <span>{t("quiet.rating", { n: c.lastRating })}</span>}
          </div>
          {c.lastCall && <div className="quiet-call small">📞 {formatDateTime(c.lastCall.at)}{c.lastCall.by ? ` · ${c.lastCall.by}` : ""}: «{c.lastCall.note}»</div>}
          <CallNote orgId={c.orgId} />
        </article>
      ))}
    </>
  );
}
