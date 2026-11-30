import Link from "next/link";
import Icon from "@/components/Icon";
import DueBadge from "@/components/DueBadge";
import DispatchForm from "@/components/DispatchForm";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { deliveryStaff, listDeliveries, type DeliveryRow } from "@/lib/services/delivery";
import { publicSite } from "@/lib/services/landing";
import { formatDate, formatDateTime } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** 045 (PO 30.11.2026): «Yetkazish» — ready orders to send, and those on the way. */
export default async function DeliveryPage() {
  const s = await requireInternal("orders.view");
  const ctx = { zone: "internal" as const, userId: s.userId };
  const rows = await listDeliveries(ctx);
  const staff = await deliveryStaff(ctx);
  const site = await publicSite();
  const canEdit = hasPermission(s, "orders.manage");
  const toSend = rows.filter((r) => !r.dispatch);
  const onWay = rows.filter((r) => r.dispatch);
  const card = (r: DeliveryRow) => (
    <article key={r.id} className={`card prod-card dlv-card ${(r.method ?? "TAXI").toLowerCase()}`}>
      <div className="prod-head">
        <div><Link href={`/internal/orders/${r.id}`} className="code-link"><strong>{r.code}</strong></Link><div className="small muted">{r.orgName}</div></div>
        <div className="prod-meta">
          <span className={`dlv-tag ${(r.method ?? "TAXI").toLowerCase()}`}>{r.method === "PRINTORA" ? "🚚" : "🚕"} {t(`delivery2.method.${r.method ?? "TAXI"}`)}</span>
          <DueBadge due={r.dueDate} done={false} />
        </div>
      </div>
      <div className="dlv-info small">
        <span>{t("delivery2.copies", { n: r.copies })} · {formatUZS(r.totalTiyin)}</span>
        {(r.recipient || r.phone) && <span>👤 {r.recipient ?? ""}{r.phone ? ` · ${formatPhone(r.phone)}` : ""}</span>}
        {r.address && <span>📍 {r.address}</span>}
        {!r.dispatch && <span className="muted">{t("delivery2.readySince", { d: formatDate(r.readySince.slice(0, 10)) })}</span>}
      </div>
      {r.dispatch && (
        <div className="dlv-sent small">
          <strong>{t("delivery2.sentAt", { d: formatDateTime(r.dispatch.at) })}</strong>
          {r.dispatch.courier && <span> · {t("delivery2.by")}: {r.dispatch.courier}</span>}
          {r.dispatch.taxiPhone && <span> · {t("delivery2.driver")}: {formatPhone(r.dispatch.taxiPhone)}{r.dispatch.taxiCar ? ` · ${r.dispatch.taxiCar}` : ""}</span>}
        </div>
      )}
      {canEdit && <DispatchForm orderId={r.id} method={r.method} status="READY" sent={!!r.dispatch} staff={staff} handover
        sentLabel={r.dispatch?.courier ? t("delivery2.handedOwn", { name: r.dispatch.courier }) : r.dispatch ? t("delivery2.handedTaxi") : undefined} />}
    </article>
  );
  return (
    <>
      <div className="page-head">
        <div><h1 className="staff-h1"><Icon name="send" size={26} />{t("delivery2.title")}</h1><div className="muted small">{t("delivery2.subtitle")}</div></div>
      </div>
      <p className="small muted">{t("delivery2.rule", { n: site.deliveryFreeFrom })}</p>
      <h2>{t("delivery2.toSend")} <span className={`tab-count${toSend.length ? " warn" : ""}`}>{toSend.length}</span></h2>
      {toSend.length === 0 ? <div className="card muted">{t("delivery2.empty")}</div> : toSend.map(card)}
      <h2 style={{ marginTop: 22 }}>{t("delivery2.onWay")} <span className="tab-count">{onWay.length}</span></h2>
      {onWay.length === 0 ? <div className="card muted">{t("delivery2.emptyWay")}</div> : onWay.map(card)}
    </>
  );
}
