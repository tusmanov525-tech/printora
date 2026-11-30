import Link from "next/link";
import DueBadge from "@/components/DueBadge";
import QueueAction from "./QueueAction";
import DefectButton from "@/components/DefectButton";
import Batches from "./Batches";
import { printBatches } from "@/lib/services/printBatches";
import { listComplaints } from "@/lib/services/complaints";
import StageBoxes from "./StageBoxes";
import { getLineWork, STAGES, type LineWork, type StaffMember } from "@/lib/services/payroll";
import PrintButton from "@/app/invoice/[id]/PrintButton";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getProductionQueue, type BookTotal, type QueueOrder } from "@/lib/services/production";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";

function waitDays(since: Date): number {
  return Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 86400000));
}

function Totals({ rows }: { rows: BookTotal[] }) {
  if (!rows.length) return null;
  return (
    <div className="table-wrap prod-totals">
      <table>
        <thead><tr><th>{t("orders.book")}</th><th className="num">{t("prod.copies")}</th><th className="num">{t("prod.inOrders")}</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.title}><td>{r.title}</td><td className="num"><strong>{r.copies}</strong></td><td className="num">{r.orders}</td></tr>)}</tbody>
        <tfoot><tr><td>{t("orders.total")}</td><td className="num">{rows.reduce((s, r) => s + r.copies, 0)}</td><td></td></tr></tfoot>
      </table>
    </div>
  );
}

/** PO 27.11.2026: stages of each book nobody was given or marked — listed before «Tayyor» */
function unassignedOf(lines: LineWork[]): string[] {
  return lines.flatMap((l) => {
    const left = STAGES.filter((s) => !l.done[s] && !l.tasks[s]);
    return left.length ? [`${l.title}: ${left.map((s) => t(`pay.stage.${s}`)).join(", ")}`] : [];
  });
}

function Card({ o, canManage, canOpen, work }: { o: QueueOrder; canManage: boolean; canOpen: boolean; work?: { lines: LineWork[]; staff: StaffMember[]; canMark: boolean; canUndo: boolean } }) {
  const days = waitDays(o.since);
  return (
    <article className="card prod-card">
      <div className="prod-head">
        <div>
          {canOpen ? <Link href={`/internal/orders/${o.id}`} className="code-link"><strong>{o.code}</strong></Link> : <strong className="code-link">{o.code}</strong>}
          <div className="small muted">{o.orgName}</div>
          {o.dueDate && <DueBadge due={o.dueDate} />}
        </div>
        <div className="prod-meta">
          <strong>{t("prod.copiesN", { n: o.copies })}</strong>
          <span className={`small ${days >= 3 ? "owed" : "muted"}`}>{days === 0 ? t("prod.today") : t("prod.days", { n: days })} · {formatDate(o.since)}</span>
        </div>
      </div>
      <ul className="prod-items">
        {o.items.map((i, k) => <li key={k}><span>{i.title}</span><strong>{i.quantity}</strong></li>)}
      </ul>
      {o.note && <p className="small muted note-text prod-note">{o.note}</p>}
      {o.paperShort.length > 0 && <p className="small owed prod-note">{t("paperOut.short")}: {o.paperShort.join(", ")}</p>}
      {work && work.lines.length > 0 && <StageBoxes lines={work.lines} staff={work.staff} canMark={work.canMark} canUndo={work.canUndo} />}
      {/* 051 (PO 30.11.2026): spoiled copies */}
      {canManage && o.status === "PRINTING" && <DefectButton orderId={o.id} books={o.items.map((i) => ({ bookId: i.bookId, title: i.title }))} />}
      {canManage && (o.status === "CONFIRMED"
        ? <QueueAction orderId={o.id} from="CONFIRMED" to="PRINTING" label={t("orders.statusActions.PRINTING")} />
        : <QueueAction orderId={o.id} from="PRINTING" to="READY" label={t("orders.statusActions.READY")} unassigned={work ? unassignedOf(work.lines) : []} />)}
    </article>
  );
}

/** PO 14.11.2026: production queue for the print shop — what is being printed and what waits, oldest first. */
export default async function ProductionPage() {
  const s = await requireInternal("production.view");
  const q = await getProductionQueue({ zone: "internal", userId: s.userId });
  const canManage = hasPermission(s, "production.manage") || hasPermission(s, "orders.manage");
  const canOpen = hasPermission(s, "orders.view"); // a production-only position sees no order page (amounts)
  // PO 25.11.2026: orders show their four stages — given to whom (031) and who did them
  const lw = await getLineWork({ zone: "internal", userId: s.userId }, [...q.printing, ...q.waiting].map((o) => o.id));
  const canMark = hasPermission(s, "production.assign") || hasPermission(s, "payroll.manage"); // 032
  const canUndo = hasPermission(s, "production.unassign") || hasPermission(s, "payroll.manage"); // 036
  const workOf = (id: string) => ({ lines: lw.lines.filter((l) => l.orderId === id), staff: lw.staff, canMark, canUndo });
  return (
    <>
      <div className="page-head">
        <div><h1>{t("prod.title")}</h1><div className="muted small">{t("prod.subtitle")}</div></div>
        <PrintButton label={t("prod.print")} />
      </div>
      {/* PO 30.11.2026: the same book waiting in several orders — print it once */}
      <Batches rows={await printBatches({ zone: "internal", userId: s.userId })} canOpen={canOpen} />
      {/* 056 (PO 30.11.2026): reprints decided on complaints */}
      {await listComplaints({ zone: "internal", userId: s.userId }, { openOnly: true }).then((l) => l.filter((c) => c.status === "REPRINT")).then((l) => l.length > 0 && (
        <section className="card reprint-card">
          <h2 style={{ marginTop: 0 }}>🖨️ {t("cmp.reprintTitle")} <span className="tab-count warn">{l.length}</span></h2>
          <ul className="cmp-list">{l.map((c) => <li key={c.id}><strong>{c.title}</strong> — {c.qty} {t("cmp.pcs")} · {c.orderCode} · {c.orgName}<div className="small muted">«{c.body}»</div></li>)}</ul>
          <p className="small muted" style={{ margin: 0 }}>{t("cmp.reprintHint")} <a href="/internal/complaints">{t("cmp.nav")} →</a></p>
        </section>
      ))}
      <div className="prod-grid">
        <section>
          <h2>{t("prod.printing")} <span className="badge st-print">{q.printing.length}</span></h2>
          {q.printing.length === 0 ? <div className="card muted">{t("prod.emptyPrinting")}</div> : (<>
            <Totals rows={q.printingTotals} />
            {q.printing.map((o) => <Card key={o.id} o={o} canManage={canManage} canOpen={canOpen} work={workOf(o.id)} />)}
          </>)}
        </section>
        <section>
          <h2>{t("prod.waiting")} <span className="badge st-conf">{q.waiting.length}</span></h2>
          {q.waiting.length === 0 ? <div className="card muted">{t("prod.emptyWaiting")}</div> : (<>
            <Totals rows={q.waitingTotals} />
            {q.waiting.map((o) => <Card key={o.id} o={o} canManage={canManage} canOpen={canOpen} work={workOf(o.id)} />)}
          </>)}
        </section>
      </div>
    </>
  );
}
