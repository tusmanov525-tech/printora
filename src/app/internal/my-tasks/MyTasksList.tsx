"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { MyTask } from "@/lib/services/payroll";

const PRINTED = ["PRINTING", "READY", "DELIVERED"];

export default function MyTasksList({ open, approved }: { open: MyTask[]; approved: MyTask[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function send(action: "taskDone" | "taskUndo", taskId: string) {
    setBusy(taskId); setError(null);
    const r = await callApi("/api/v1/internal/my-tasks", { action, taskId });
    setBusy(null);
    if (!r.ok) return setError(r.error.message);
    router.refresh();
  }
  const head = (x: MyTask) => (
    <div>
      <div><strong>{t(`pay.stage.${x.stage}`)}</strong> · {x.orderCode}</div>
      <div className="small">{x.title} · {x.format} · {x.copies} × {x.pages ?? "?"} {t("wh.pages")}</div>
      <div className="small muted">{formatDate(x.assignedAt.slice(0, 10))}{x.assignedBy ? ` · ${t("tasks.givenBy", { who: x.assignedBy })}` : ""}</div>
    </div>
  );
  return (
    <>
      {error && <div className="alert error" role="alert">{error}</div>}
      <h2>{t("tasks.open")} <span className="tab-count">{open.length}</span></h2>
      {open.length === 0 ? <div className="card muted">{t("tasks.none")}</div> : (
        <div className="task-list">
          {open.map((x) => (
            <article key={x.id} className={`card task-card${x.status === "DONE" ? " said-done" : ""}`}>
              {head(x)}
              <div className="task-actions">
                {x.status === "ASSIGNED" ? (<>
                  {!PRINTED.includes(x.orderStatus) && <span className="small muted">{t("tasks.notStarted")}</span>}
                  <button type="button" className="btn" disabled={busy === x.id} onClick={() => send("taskDone", x.id)}>✓ {t("tasks.done")}</button>
                </>) : (<>
                  <span className="small">⏳ {t("tasks.waiting")}</span>
                  <button type="button" className="btn small secondary" disabled={busy === x.id} onClick={() => send("taskUndo", x.id)}>{t("tasks.undo")}</button>
                </>)}
              </div>
            </article>
          ))}
        </div>
      )}
      <h2>{t("tasks.approved")}</h2>
      {approved.length === 0 ? <div className="card muted">{t("tasks.noneApproved")}</div> : (
        <div className="task-list">
          {approved.map((x) => (
            <article key={x.id} className="card task-card approved">
              {head(x)}
              <div className="task-actions"><span className="ok-text">✓ {t("tasks.status.APPROVED")}</span>{x.amountTiyin != null && <strong>{formatUZS(x.amountTiyin)}</strong>}</div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
