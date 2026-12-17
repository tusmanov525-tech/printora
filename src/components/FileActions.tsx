"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** 074: «Yuklab olish» and, for PRINTORA, «O‘chirish» with a confirmation and a required reason. */
export default function FileActions({ id, name, canDelete }: { id: string; name: string; canDelete: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function remove() {
    setBusy(true); setErr(null);
    const r = await callApi(`/api/v1/internal/files/${id}`, { reason }, "DELETE");
    setBusy(false);
    if (!r.ok) return setErr([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setOpen(false); router.refresh();
  }
  return (
    <>
      <div className="status-buttons">
        <a className="btn small secondary" href={`/api/v1/files/${id}`} download>{t("files.download")}</a>
        {canDelete && !open && <button type="button" className="btn small secondary danger" onClick={() => { setOpen(true); setReason(""); setErr(null); }}>{t("files.del")}</button>}
      </div>
      {open && (
        <div className="files-confirm" role="dialog" aria-label={t("files.delTitle")}>
          <strong>{t("files.delTitle")}</strong>
          <p className="small">{t("files.delText", { name })}</p>
          <label className="field"><span>{t("files.reason")}</span>
            <input maxLength={300} placeholder={t("files.reasonPh")} value={reason} autoFocus onChange={(e) => setReason(e.target.value)} /></label>
          {err && <div className="alert error" role="status">{err}</div>}
          <div className="status-buttons">
            <button type="button" className="btn small danger" disabled={busy || reason.trim().length < 3} onClick={remove}>{busy ? "…" : t("files.delYes")}</button>
            <button type="button" className="btn small secondary" disabled={busy} onClick={() => setOpen(false)}>{t("files.cancel")}</button>
          </div>
        </div>
      )}
    </>
  );
}
