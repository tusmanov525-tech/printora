import Link from "next/link";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getReadyUnassigned, getTaskBoard, LATE_DAYS } from "@/lib/services/payroll";
import StageBoxes from "@/app/internal/production/StageBoxes";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import TaskBoardList from "./TaskBoardList";

export const dynamic = "force-dynamic";
/** PO 25.11.2026: «Ish taqsimoti» — one page for the head: open work by worker, what waits for approval, what is late. */
export default async function TaskBoardPage({ searchParams }: { searchParams: Promise<{ who?: string; late?: string }> }) {
  const s = await requireInternal("production.assign");
  const sp = await searchParams;
  const d = await getTaskBoard({ zone: "internal", userId: s.userId });
  const ready = await getReadyUnassigned({ zone: "internal", userId: s.userId });
  const waiting = d.tasks.filter((x) => x.status === "DONE").length;
  const late = d.tasks.filter((x) => x.late).length;
  const shown = d.tasks.filter((x) => (!sp.who || x.workerId === sp.who) && (!sp.late || x.late));
  const q = (who?: string, l?: boolean) => `/internal/tasks?${new URLSearchParams({ ...(who ? { who } : {}), ...(l ? { late: "1" } : {}) })}`;
  return (
    <>
      <div className="page-head">
        <div><h1 className="staff-h1"><Icon name="check" size={26} />{t("tasks.board.title")}</h1><div className="muted small">{t("tasks.board.subtitle")}</div></div>
        <Link className="btn secondary" href="/internal/production">{t("tasks.board.toQueue")}</Link>
      </div>
      <section className="kpis kpis-4">
        <div className="kpi"><span className="kpi-label">{t("tasks.board.waiting")}</span><span className={`kpi-value${waiting ? " warn" : ""}`}>{waiting}</span></div>
        <div className="kpi"><span className="kpi-label">{t("tasks.board.open")}</span><span className="kpi-value">{d.tasks.length - waiting}</span></div>
        <div className="kpi"><span className="kpi-label">{t("tasks.board.late", { n: LATE_DAYS })}</span><span className={`kpi-value${late ? " owed" : ""}`}>{late}</span></div>
        <div className="kpi"><span className="kpi-label">{t("tasks.board.approvedToday")}</span><span className="kpi-value">{d.approvedToday}</span></div>
      </section>
      {d.people.length > 0 && (
        <div className="chips board-people" aria-label={t("tasks.board.people")}>
          <Link className={`chip${!sp.who && !sp.late ? " active" : ""}`} href="/internal/tasks">{t("tasks.board.all")}</Link>
          {late > 0 && <Link className={`chip late${sp.late ? " active" : ""}`} href={q(undefined, true)}>{t("tasks.board.filterLate")} · {late}</Link>}
          {d.people.map((p) => (
            <Link key={p.id} className={`chip${sp.who === p.id ? " active" : ""}${p.late ? " late" : ""}`} href={q(p.id)}>
              {p.name} · {p.open + p.waiting}{p.waiting ? ` (⏳ ${p.waiting})` : ""}
            </Link>
          ))}
        </div>
      )}
      <TaskBoardList tasks={shown} canApproveOwn={hasPermission(s, "payroll.manage")} me={s.userId} empty={d.tasks.length === 0} />

      {/* PO 27.11.2026: made «Tayyor» with stages nobody was given — give them or mark who did them, so no pay is lost */}
      <h2 style={{ marginTop: 22 }}>{t("tasks.board.readyTitle")} <span className={`tab-count${ready.orders.length ? " warn" : ""}`}>{ready.orders.length}</span></h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("tasks.board.readyHint", { n: 30 })}</p>
      {ready.orders.length === 0 ? <div className="card muted">{t("tasks.board.readyEmpty")}</div> : ready.orders.map((o) => (
        <article key={o.id} className="card prod-card">
          <div className="prod-head">
            <div><Link href={`/internal/orders/${o.id}`} className="code-link"><strong>{o.code}</strong></Link><div className="small muted">{o.orgName}</div></div>
            <div className="prod-meta"><span className="small muted">{t(`orders.statusLabels.${o.status}`)} · {formatDate(o.readyAt.slice(0, 10))}</span></div>
          </div>
          <StageBoxes lines={ready.lines.filter((l) => l.orderId === o.id)} staff={ready.staff} canMark canUndo={hasPermission(s, "production.unassign")} />
        </article>
      ))}
    </>
  );
}
