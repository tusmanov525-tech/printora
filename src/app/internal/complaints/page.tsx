import Link from "next/link";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { listComplaints } from "@/lib/services/complaints";
import { formatUZS } from "@/lib/money";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";
import ComplaintActions from "./ComplaintActions";

export const dynamic = "force-dynamic";
/** 056 (PO 30.11.2026): «Shikoyatlar» — open first, each decided with one button. */
export default async function ComplaintsPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const s = await requireInternal("orders.view");
  const all = (await searchParams).all === "1";
  const rows = await listComplaints({ zone: "internal", userId: s.userId }, { openOnly: !all });
  const canDecide = hasPermission(s, "orders.manage");
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="inbox" size={26} />{t("cmp.title")}</h1><div className="muted small">{t("cmp.subtitle")}</div></div></div>
      <div className="staff-tabs" role="tablist">
        <Link role="tab" aria-selected={!all} className={`tab-btn${!all ? " active" : ""}`} href="/internal/complaints">{t("cmp.tabOpen")}</Link>
        <Link role="tab" aria-selected={all} className={`tab-btn${all ? " active" : ""}`} href="/internal/complaints?all=1">{t("cmp.tabAll")}</Link>
      </div>
      {rows.length === 0 ? <div className="card muted">{all ? t("cmp.noneAll") : t("cmp.none")}</div> : rows.map((c) => (
        <article key={c.id} className={`card cmp-card ${c.status.toLowerCase()}`}>
          <div className="cmp-head">
            <div><Link href={`/internal/orders/${c.orderId}`} className="code-link"><strong>{c.orderCode}</strong></Link> · {c.orgName}
              <div className="small muted">{formatDateTime(c.createdAt)} · {t(`cmp.via.${c.via}`)}{c.status === "OPEN" && c.ageDays > 0 ? ` · ${t("cmp.age", { n: c.ageDays })}` : ""}</div></div>
            <span className={`cmp-status ${c.status.toLowerCase()}`}>{t(`cmp.status.${c.status}`)}{c.status === "REPRINT" && c.reprintDone ? " ✓" : ""}</span>
          </div>
          <div><strong>{c.title}</strong> · {c.qty} {t("cmp.pcs")}</div>
          <p className="note-text" style={{ margin: "4px 0" }}>«{c.body}»</p>
          {c.compensationTiyin != null && <div className="small ok-text">{t("cmp.compensated", { sum: formatUZS(c.compensationTiyin) })}</div>}
          {c.decisionNote && <div className="small muted">{c.decisionNote}</div>}
          {canDecide && <ComplaintActions id={c.id} status={c.status} reprintDone={c.reprintDone} canPay={hasPermission(s, "payments.manage")} />}
        </article>
      ))}
    </>
  );
}
