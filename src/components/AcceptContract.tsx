"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** 071 (PO 04.12.2026): «Roziman» + «✅ Tasdiqlayman» — the customer accepts PRINTORA's contract */
export default function AcceptContract({ id }: { id: string }) {
  const router = useRouter();
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function accept() {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/workspace/contracts", { action: "accept", id, agree: true });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.error.message });
    setMsg({ kind: "ok", text: t("ctr.gateDone") }); router.refresh();
  }
  return (
    <div className="ctr-accept no-print">
      <label className="ctr-agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> {t("ctr.gateAgree")}</label>
      <button type="button" className="btn" disabled={!agree || busy} onClick={accept}>{t("ctr.gateAccept")}</button>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
    </div>
  );
}
