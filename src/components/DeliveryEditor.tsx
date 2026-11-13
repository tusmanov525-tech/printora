"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatPhone } from "@/lib/phone";
import { t } from "@/i18n";

type D = { name: string; phone: string; address: string } | null;

/** PO 13.11.2026 (option b): PRINTORA staff change delivery details with a reason. */
export default function DeliveryEditor({ orderId, delivery, canEdit }: { orderId: string; delivery: D; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: delivery?.name ?? "", phone: delivery ? formatPhone(delivery.phone) : "", address: delivery?.address ?? "", reason: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await callApi(`/api/v1/internal/orders/${orderId}/delivery`, f);
    setBusy(false);
    if (!r.ok) return setError([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setOpen(false); setF((x) => ({ ...x, reason: "" }));
    router.refresh();
  }

  if (!open) return canEdit
    ? <button type="button" className="btn secondary" onClick={() => setOpen(true)}>{delivery ? t("delivery.edit") : t("delivery.add")}</button>
    : null;
  return (
    <form onSubmit={save} noValidate className="delivery-form">
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="field"><label htmlFor="d-name">{t("store.checkout.name")}</label>
        <input id="d-name" type="text" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
      <div className="field"><label htmlFor="d-phone">{t("store.checkout.phone")}</label>
        <input id="d-phone" type="tel" value={f.phone} maxLength={20} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
      <div className="field"><label htmlFor="d-addr">{t("store.checkout.address")}</label>
        <textarea id="d-addr" rows={2} value={f.address} maxLength={300} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
      <div className="field"><label htmlFor="d-reason">{t("delivery.reason")}</label>
        <input id="d-reason" type="text" value={f.reason} maxLength={500} placeholder={t("delivery.reasonPh")} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        <span className="hint">{t("delivery.reasonHint")}</span></div>
      <div className="status-buttons">
        <button className="btn" disabled={busy || f.reason.trim().length < 3}>{t("delivery.save")}</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>{t("orders.cancelBack")}</button>
      </div>
    </form>
  );
}
