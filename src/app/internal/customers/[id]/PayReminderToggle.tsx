"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** 072 (PO 04.12.2026): leave this customer out of the bot's payment reminders (or back in) */
export default function PayReminderToggle({ orgId, off, canEdit }: { orgId: string; off: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function toggle() {
    setBusy(true); setErr(null);
    const r = await callApi("/api/v1/internal/pay-reminder", { action: "optout", orgId, off: !off });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    router.refresh();
  }
  return (
    <div className="prem-toggle">
      <span className="small">{off ? t("prem.cardOff") : t("prem.cardOn")}</span>
      {canEdit && <button type="button" className="btn small secondary" disabled={busy} onClick={toggle}>{off ? t("prem.turnOn") : t("prem.turnOff")}</button>}
      {err && <span className="small warn-text" role="alert">{err}</span>}
    </div>
  );
}
