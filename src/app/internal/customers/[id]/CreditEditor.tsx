"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import type { CreditInfo } from "@/lib/services/creditLimit";

const som = (tiyin: number | null) => (tiyin == null ? "" : String(Math.round(tiyin / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " "));
/** 047 (PO 30.11.2026): «Qarz limiti» — how much this customer may owe */
export default function CreditEditor({ orgId, info, canEdit }: { orgId: string; info: CreditInfo; canEdit: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(som(info.limitTiyin));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function trust(allowCredit: boolean) {
    setBusy(true); setMsg(null);
    const r = await callApi(`/api/v1/internal/customers/${orgId}/credit`, { allowCredit });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.error.message });
    setMsg({ kind: "ok", text: t("books.saved") }); router.refresh();
  }
  async function save(limit: string) {
    setBusy(true); setMsg(null);
    const r = await callApi(`/api/v1/internal/customers/${orgId}/credit`, { limit });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setV(limit); setMsg({ kind: "ok", text: t("books.saved") }); router.refresh();
  }
  const over = info.freeTiyin != null && info.freeTiyin < 0;
  return (
    <div className="card discount-card credit-card">
      <h2 style={{ marginTop: 0 }}>{t("credit.title")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("credit.hint")}</p>
      {info.limitTiyin != null && (
        <div className={`credit-now${over ? " over" : ""}`}>
          {t("credit.now", { limit: formatUZS(info.limitTiyin), debt: formatUZS(info.debtTiyin) })}
          <strong> {over ? t("credit.overBy", { sum: formatUZS(-info.freeTiyin!) }) : t("credit.free", { sum: formatUZS(info.freeTiyin!) })}</strong>
        </div>
      )}
      {/* 050 (PO 30.11.2026): nasiya only for trusted customers */}
      <label className="check trust-check">
        <input type="checkbox" checked={info.allowCredit} disabled={!canEdit || busy} onChange={(e) => trust(e.target.checked)} />
        <span><strong>{t("credit.trusted")}</strong><br /><span className="small muted">{t("credit.trustedHint")}</span></span>
      </label>
      {canEdit ? (<>
        <div className="discount-row">
          <input type="text" inputMode="numeric" aria-label={t("credit.title")} placeholder={t("credit.none")} value={v} maxLength={20}
            onChange={(e) => setV(e.target.value.replace(/[^\d\s]/g, ""))} />
          <span>so‘m</span>
          <button type="button" className="btn small" disabled={busy || v.trim() === som(info.limitTiyin)} onClick={() => save(v)}>{t("books.save")}</button>
          {info.limitTiyin != null && <button type="button" className="btn small secondary" disabled={busy} onClick={() => save("")}>{t("credit.remove")}</button>}
        </div>
        {info.suggestedTiyin != null && (
          <p className="small muted" style={{ margin: "6px 0 0" }}>{t("credit.suggest", { sum: formatUZS(info.suggestedTiyin) })}{" "}
            <button type="button" className="link-btn small" onClick={() => setV(som(info.suggestedTiyin))}>{t("credit.useSuggest")}</button></p>
        )}
      </>) : <p style={{ margin: 0 }}><strong>{info.limitTiyin == null ? t("credit.none") : formatUZS(info.limitTiyin)}</strong></p>}
      {msg && <div className={`alert ${msg.kind}`} role="status" style={{ marginTop: 8 }}>{msg.text}</div>}
    </div>
  );
}
