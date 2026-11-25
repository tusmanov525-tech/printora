"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { BoardTask } from "@/lib/services/payroll";

const PRINTED = ["PRINTING", "READY", "DELIVERED"];

export default function TaskBoardList({ tasks, canApproveOwn, me, empty }: { tasks: BoardTask[]; canApproveOwn: boolean; me: string; empty: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function send(action: string, taskId: string) {
    setBusy(taskId); setError(null);
    const r = await callApi("/api/v1/internal/payroll", { action, taskId });
    setBusy(null);
    if (!r.ok) return setError(r.error.message);
    router.refresh();
  }
  if (empty) return <div className="card muted">{t("tasks.board.empty")}</div>;
  return (
    <>
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="table-wrap card"><table className="stack stack-title board-table">
        <thead><tr><th>{t("staff.colName")}</th><th>{t("pay.stageCol")}</th><th>{t("orders.book")}</th><th>{t("fin.date")}</th><th></th></tr></thead>
        <tbody>{tasks.map((x) => {
          const printed = PRINTED.includes(x.orderStatus);
          const own = x.workerId === me && !canApproveOwn;
          return (
            <tr key={x.id} className={x.status === "DONE" ? "said-done" : x.late ? "late" : ""}>
              <td data-label={t("staff.colName")}><strong>{x.worker}</strong></td>
              <td data-label={t("pay.stageCol")}>{t(`pay.stage.${x.stage}`)}
                <div className="small">{x.status === "DONE" ? <span className="warn-text">⏳ {t("tasks.status.DONE")}</span> : x.late ? <span className="owed">{t("tasks.board.lateTag")} · {t("tasks.board.lateN", { n: x.ageDays })}</span> : <span className="muted">{t("tasks.status.ASSIGNED")}</span>}</div></td>
              <td data-label={t("orders.book")} className="small"><Link href={`/internal/orders/${x.orderId}`}>{x.orderCode}</Link> · {x.title} · {x.format} · {x.copies} × {x.pages ?? "?"} {t("wh.pages")}
                {!printed && <div className="muted">{t("tasks.notStarted")}</div>}</td>
              <td data-label={t("fin.date")} className="small nowrap">{t("tasks.board.given", { d: formatDate(x.assignedAt.slice(0, 10)) })}
                {x.doneAt && <div>{t("tasks.board.saidAt", { d: formatDate(x.doneAt.slice(0, 10)) })}</div>}</td>
              <td className="col-actions">
                {x.status === "DONE" && (
                  <span className="wh-btns">
                    <button type="button" className="btn small" disabled={busy === x.id || !printed || own} title={!printed ? t("tasks.notStarted") : ""}
                      onClick={() => send("approveTask", x.id)}>✓ {t("tasks.approve")}</button>
                    <button type="button" className="btn small secondary" disabled={busy === x.id} onClick={() => send("returnTask", x.id)}>{t("tasks.sendBack")}</button>
                  </span>
                )}
              </td>
            </tr>
          );
        })}</tbody>
      </table></div>
    </>
  );
}
