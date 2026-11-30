"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** 049: write down a call to a quiet customer */
export default function CallNote({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true); setError(null);
    const r = await callApi("/api/v1/internal/followups", { orgId, note });
    setBusy(false);
    if (!r.ok) return setError([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setOpen(false); setNote(""); router.refresh();
  }
  if (!open) return <button type="button" className="btn small" onClick={() => setOpen(true)}>📞 {t("quiet.called")}</button>;
  return (
    <div className="call-note">
      <input autoFocus maxLength={500} placeholder={t("quiet.notePh")} value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="button" className="btn small" disabled={busy || note.trim().length < 3} onClick={save}>{busy ? "…" : t("quiet.save")}</button>
      <button type="button" className="btn small secondary" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>{t("quiet.cancel")}</button>
      {error && <div className="alert error" role="alert">{error}</div>}
    </div>
  );
}
