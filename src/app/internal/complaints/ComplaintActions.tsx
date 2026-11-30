"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** 056: the three decisions (and «reprinted») for one complaint */
export default function ComplaintActions({ id, status, reprintDone, canPay = true }: { id: string; status: string; reprintDone: boolean; canPay?: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<null | "compensate" | "reject">(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function send(body: Record<string, unknown>) {
    setBusy(true); setErr(null);
    const r = await callApi("/api/v1/internal/complaints", { id, ...body });
    setBusy(false);
    if (!r.ok) return setErr([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setMode(null); router.refresh();
  }
  if (status === "REPRINT" && !reprintDone) return <button type="button" className="btn small" disabled={busy} onClick={() => send({ action: "reprinted" })}>✓ {t("cmp.markReprinted")}</button>;
  if (status !== "OPEN") return null;
  return (
    <div className="cmp-actions">
      {err && <div className="alert error" role="alert">{err}</div>}
      {!mode && <div className="status-buttons">
        <button type="button" className="btn small" disabled={busy} onClick={() => send({ action: "reprint" })}>🖨️ {t("cmp.reprint")}</button>
        {canPay && <button type="button" className="btn small secondary" disabled={busy} onClick={() => setMode("compensate")}>💰 {t("cmp.compensate")}</button>}
        <button type="button" className="btn small secondary danger" disabled={busy} onClick={() => setMode("reject")}>✕ {t("cmp.reject")}</button>
      </div>}
      {mode && <div className="cmp-decide">
        {mode === "compensate" && <input inputMode="decimal" autoFocus placeholder={t("cmp.amountPh")} value={amount} onChange={(e) => setAmount(e.target.value)} />}
        <input autoFocus={mode === "reject"} placeholder={mode === "reject" ? t("cmp.rejectPh") : t("cmp.notePh")} value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="button" className="btn small" disabled={busy || (mode === "compensate" ? !amount : note.trim().length < 3)}
          onClick={() => send(mode === "compensate" ? { action: "compensate", amount, note } : { action: "reject", note })}>{t("cmp.save")}</button>
        <button type="button" className="btn small secondary" disabled={busy} onClick={() => setMode(null)}>{t("cmp.cancel")}</button>
      </div>}
    </div>
  );
}
