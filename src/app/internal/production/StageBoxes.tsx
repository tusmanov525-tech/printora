"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";
import type { LineWork, Stage, StaffMember } from "@/lib/services/payroll";

const STAGES: Stage[] = ["PRINT", "COVER", "BIND", "CUT"];

/**
 * PO 25.11.2026: the four stages of a book line, each with who did it. Marking a stage asks for the worker
 * (the last one used is offered first); the pay is written by the server from the owner's rates.
 */
export default function StageBoxes({ lines, staff, canMark }: { lines: LineWork[]; staff: StaffMember[]; canMark: boolean }) {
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
  const lastWorker = (l: LineWork) => STAGES.map((s) => l.done[s]?.worker).filter(Boolean).pop();
  return (
    <div className="stages">
      {error && <div className="small owed" role="alert">{error}</div>}
      {lines.map((l) => (
        <div key={l.orderItemId} className="stage-line">
          <div className="small"><strong>{l.title}</strong> · {l.format} · {l.pages ?? "?"} {t("wh.pages")} × {l.copies}</div>
          <div className="stage-row">
            {STAGES.map((s) => {
              const d = l.done[s];
              const isOpen = open?.item === l.orderItemId && open.stage === s;
              return (
                <div key={s} className={`stage${d ? " done" : ""}`}>
                  {d ? (
                    <button type="button" className="stage-btn done" title={t("pay.undo")} disabled={!canMark || busy}
                      onClick={() => setUndo(undo?.id === d.id ? null : { id: d.id, reason: "" })}>
                      ✓ {t(`pay.stage.${s}`)}<span className="small">{d.worker}</span>
                    </button>
                  ) : (
                    <button type="button" className="stage-btn" disabled={!canMark || busy}
                      onClick={() => { setOpen(isOpen ? null : { item: l.orderItemId, stage: s }); setWorker(staff.find((x) => x.name === lastWorker(l))?.id ?? ""); }}>
                      ☐ {t(`pay.stage.${s}`)}
                    </button>
                  )}
                  {isOpen && (
                    <div className="stage-pop">
                      <select aria-label={t("pay.who")} value={worker} onChange={(e) => setWorker(e.target.value)}>
                        <option value="">{t("pay.who")}</option>
                        {staff.map((x) => <option key={x.id} value={x.id}>{x.name}{x.position ? ` · ${x.position}` : ""}</option>)}
                      </select>
                      <button type="button" className="btn small" disabled={busy || !worker}
                        onClick={() => send({ action: "markStage", orderItemId: l.orderItemId, stage: s, workerId: worker }, () => setOpen(null))}>{t("pay.done")}</button>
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
      ))}
    </div>
  );
}
