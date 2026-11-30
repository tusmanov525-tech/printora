"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** 044: the customer's own discount (0 … 50 %), applied by itself to their new orders */
export default function DiscountEditor({ orgId, pct, canEdit }: { orgId: string; pct: number; canEdit: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(String(pct));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function save() {
    setBusy(true); setMsg(null);
    const r = await callApi(`/api/v1/internal/customers/${orgId}/discount`, { discountPct: v.replace(",", ".") || "0" });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") }); router.refresh();
  }
  return (
    <div className="card discount-card">
      <h2 style={{ marginTop: 0 }}>{t("discount.title")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("discount.hint")}</p>
      {canEdit ? (
        <div className="discount-row">
          <input type="text" inputMode="decimal" aria-label={t("discount.title")} value={v} maxLength={5} onChange={(e) => setV(e.target.value.replace(/[^\d.,]/g, ""))} />
          <span>%</span>
          <button type="button" className="btn small" disabled={busy || v === String(pct)} onClick={save}>{t("books.save")}</button>
        </div>
      ) : <p style={{ margin: 0 }}><strong>{pct}%</strong></p>}
      {msg && <div className={`alert ${msg.kind}`} role="status" style={{ marginTop: 8 }}>{msg.text}</div>}
    </div>
  );
}
