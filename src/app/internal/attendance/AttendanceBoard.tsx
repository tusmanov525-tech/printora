"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";
import type { AttSettings, DayRow } from "@/lib/services/attendance";

/** 055: today's list with corrections, and the work-day setting */
export default function AttendanceBoard({ date, rows, settings, canEdit }: { date: string; rows: DayRow[]; settings: AttSettings; canEdit: boolean }) {
  const router = useRouter();
  const [edit, setEdit] = useState<{ userId: string; checkIn: string; checkOut: string; reason: string } | null>(null);
  const [s, setS] = useState({ workStart: settings.workStart, graceMinutes: String(settings.graceMinutes) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function send(body: Record<string, unknown>) {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/attendance", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setEdit(null); setMsg({ kind: "ok", text: t("books.saved") }); router.refresh();
  }
  return (
    <>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      <div className="table-wrap card"><table className="stack stack-title att-table">
        <thead><tr><th>{t("staff.colName")}</th><th>{t("att.came")}</th><th>{t("att.left")}</th><th className="num">{t("att.hours")}</th><th /></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.userId} className={!r.checkIn ? "att-absent" : r.late ? "att-late" : ""}>
            <td data-label={t("staff.colName")}><strong>{r.name}</strong>{r.position && <div className="small muted">{r.position}</div>}</td>
            <td data-label={t("att.came")}>{r.checkIn ? <>{r.checkIn}{r.late && <span className="owed small"> · {t("att.late")}</span>}</> : <span className="muted">{t("att.notCame")}</span>}
              {r.corrected && <div className="small muted">✎ {r.note}</div>}</td>
            <td data-label={t("att.left")}>{r.checkOut ?? "—"}</td>
            <td data-label={t("att.hours")} className="num">{r.hours ?? "—"}</td>
            <td>{canEdit && (edit?.userId === r.userId ? (
              <span className="att-edit">
                <input type="time" value={edit.checkIn} onChange={(e) => setEdit({ ...edit, checkIn: e.target.value })} aria-label={t("att.came")} />
                <input type="time" value={edit.checkOut} onChange={(e) => setEdit({ ...edit, checkOut: e.target.value })} aria-label={t("att.left")} />
                <input placeholder={t("att.reasonPh")} value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} />
                <button type="button" className="btn small" disabled={busy || edit.reason.trim().length < 3} onClick={() => send({ action: "correct", date, ...edit, userId: r.userId })}>{t("books.save")}</button>
                <button type="button" className="btn small secondary" onClick={() => setEdit(null)}>{t("att.cancel")}</button>
              </span>
            ) : <button type="button" className="link-btn small" onClick={() => setEdit({ userId: r.userId, checkIn: r.checkIn ?? "", checkOut: r.checkOut ?? "", reason: "" })}>{t("att.fix")}</button>)}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {canEdit && (
        <section className="card att-settings">
          <strong>{t("att.settings")}</strong>
          <label>{t("att.start")} <input type="time" value={s.workStart} onChange={(e) => setS({ ...s, workStart: e.target.value })} /></label>
          <label>{t("att.grace")} <input inputMode="numeric" style={{ width: 70 }} value={s.graceMinutes} onChange={(e) => setS({ ...s, graceMinutes: e.target.value.replace(/\D/g, "") })} /></label>
          <button type="button" className="btn small" disabled={busy} onClick={() => send({ action: "settings", workStart: s.workStart, graceMinutes: s.graceMinutes })}>{t("books.save")}</button>
        </section>
      )}
    </>
  );
}
