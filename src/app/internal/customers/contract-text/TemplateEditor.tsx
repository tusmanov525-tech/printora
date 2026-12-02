"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** 070: the contract text editor — saved for new contracts only */
export default function TemplateEditor({ body }: { body: string }) {
  const router = useRouter();
  const [v, setV] = useState(body);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function save() {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/contracts", { action: "template", body: v });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("ctr.textSaved") }); router.refresh();
  }
  return (
    <div className="card">
      <textarea className="ctr-text" value={v} maxLength={20000} onChange={(e) => setV(e.target.value)} aria-label={t("ctr.textTitle")} />
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      <div className="status-buttons" style={{ marginTop: 10 }}>
        <button type="button" className="btn" disabled={busy || v.trim().length < 50 || v === body} onClick={save}>{t("ctr.textSave")}</button>
        <span className="small muted">{v.length} / 20000</span>
      </div>
    </div>
  );
}
