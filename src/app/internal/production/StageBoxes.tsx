"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";
import type { LineWork, Stage, StaffMember } from "@/lib/services/payroll";

const STAGES: Stage[] = ["PRINT", "COVER", "BIND", "CUT"];
const PRINTED = ["PRINTING", "READY", "DELIVERED"];

/**
 * PO 25.11.2026: the four stages of a book line. The head gives each stage to a worker (031); the worker says
 * «Bajardim» on their own page; the head approves — then the pay is written from the owner's rates. The head can
 * still mark a stage done right away («Kim bajardi?»), change the worker or take the work back before approval.
 */
export default function StageBoxes({ lines, staff, canMark, canUndo = canMark }: { lines: LineWork[]; staff: StaffMember[]; canMark: boolean; /** 036: take back / undo */ canUndo?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ item: string; stage: Stage } | null>(null);
  const [worker, setWorker] = useState("");
  const [undo, setUndo] = useState<{ id: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send(body: Record<string, unknown>, after: () => void) {
    setBusy(true); setError(null);
    const r = await callApi("/api/v1/internal/payroll", body);
    setBusy(false);
    if (!r.ok) return setError([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    after();
    router.refresh();
  }
  const lastWorker = (l: LineWork) => STAGES.map((s) => l.tasks[s]?.workerId ?? staff.find((x) => x.name === l.done[s]?.worker)?.id).filter(Boolean).pop() ?? "";
  const close = () => setOpen(null);
  return (
    <div className="stages">
      {error && <div className="small owed" role="alert">{error}</div>}
      {lines.map((l) => {
        const printed = PRINTED.includes(l.status);
        return (
          <div key={l.orderItemId} className="stage-line">
            <div className="small"><strong>{l.title}</strong> · {l.format} · {l.pages ?? "?"} {t("wh.pages")} × {l.copies}</div>
            <div className="stage-row">
              {STAGES.map((s) => {
                const d = l.done[s];
                const k = l.tasks[s];
                const isOpen = open?.item === l.orderItemId && open.stage === s;
                const toggle = () => { setUndo(null); setOpen(isOpen ? null : { item: l.orderItemId, stage: s }); setWorker(k?.workerId ?? lastWorker(l)); };
                return (
                  <div key={s} className={`stage${d ? " done" : k ? (k.status === "DONE" ? " said-done" : " given") : ""}`}>
                    {d ? (
                      <button type="button" className="stage-btn done" title={t("pay.undo")} disabled={!canUndo || busy}
                        onClick={() => { setOpen(null); setUndo(undo?.id === d.id ? null : { id: d.id, reason: "" }); }}>
                        ✓ {t(`pay.stage.${s}`)}<span className="small">{d.worker}</span>
                      </button>
                    ) : k ? (
                      <button type="button" className={`stage-btn ${k.status === "DONE" ? "said-done" : "given"}`} disabled={!canMark || busy} onClick={toggle}>
                        {k.status === "DONE" ? "⏳" : "→"} {t(`pay.stage.${s}`)}
                        <span className="small">{k.worker} · {k.status === "DONE" ? t("tasks.saidDone") : t("tasks.assigned")}</span>
                      </button>
                    ) : (
                      <button type="button" className="stage-btn" disabled={!canMark || busy} onClick={toggle}>☐ {t(`pay.stage.${s}`)}</button>
                    )}
                    {isOpen && !d && (
                      <div className="stage-pop">
                        {k?.status === "DONE" && (
                          <div className="stage-pop-row">
                            <button type="button" className="btn small" disabled={busy || !printed} title={printed ? "" : t("tasks.notStarted")}
                              onClick={() => send({ action: "approveTask", taskId: k.id }, close)}>✓ {t("tasks.approve")}</button>
                            <button type="button" className="btn small secondary" disabled={busy} onClick={() => send({ action: "returnTask", taskId: k.id }, close)}>{t("tasks.sendBack")}</button>
                          </div>
                        )}
                        <select aria-label={t("tasks.giveTo")} value={worker} onChange={(e) => setWorker(e.target.value)}>
                          <option value="">{k ? t("tasks.giveTo") : t("pay.who")}</option>
                          {staff.map((x) => <option key={x.id} value={x.id}>{x.name}{x.position ? ` · ${x.position}` : ""}</option>)}
                        </select>
                        <div className="stage-pop-row">
                          <button type="button" className="btn small" disabled={busy || !worker || worker === k?.workerId}
                            onClick={() => send({ action: "assignTask", orderItemId: l.orderItemId, stage: s, workerId: worker }, close)}>{k ? t("tasks.change") : t("tasks.give")}</button>
                          {printed && (
                            <button type="button" className="btn small secondary" disabled={busy || !worker}
                              onClick={() => send({ action: "markStage", orderItemId: l.orderItemId, stage: s, workerId: worker }, close)}>{t("tasks.markNow")}</button>
                          )}
                          {k && canUndo && <button type="button" className="btn small danger" disabled={busy} onClick={() => send({ action: "cancelTask", taskId: k.id }, close)}>{t("tasks.remove")}</button>}
                        </div>
                      </div>
                    )}
                    {d && undo?.id === d.id && (
                      <div className="stage-pop">
                        <input type="text" autoFocus maxLength={500} placeholder={t("fin.voidReason")} value={undo.reason} onChange={(e) => setUndo({ id: d.id, reason: e.target.value })} />
                        <button type="button" className="btn small danger" disabled={busy || undo.reason.trim().length < 3}
                          onClick={() => send({ action: "unmarkStage", workId: d.id, reason: undo.reason }, () => setUndo(null))}>{t("pay.undoYes")}</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
