"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

type Method = "PRINTORA" | "TAXI";
/** 045: the staff side of delivery — switch the method, «Jo‘natildi», and (in the list) «Topshirildi». */
export default function DispatchForm({ orderId, method, status, sent, staff, handover, sentLabel }: {
  orderId: string; method: Method | null; status: string; sent: boolean; staff: { id: string; name: string }[]; handover?: boolean; sentLabel?: string;
}) {
  const router = useRouter();
  const [courierId, setCourier] = useState("");
  const [phone, setPhone] = useState("");
  const [car, setCar] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const m: Method = method ?? "TAXI";
  const other: Method = m === "PRINTORA" ? "TAXI" : "PRINTORA";
  async function go(url: string, body: unknown) {
    setBusy(true); setError(null);
    const r = await callApi(url, body);
    setBusy(false);
    if (!r.ok) return setError([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setNote(null); router.refresh();
  }
  const closed = status === "DELIVERED" || status === "CANCELLED";
  if (closed) return null;
  return (
    <div className="dispatch-form">
      {error && <div className="alert error" role="alert">{error}</div>}
      {status === "READY" && !sent && (
        <div className="dispatch-row">
          {m === "PRINTORA" ? (
            <label className="field"><span>{t("delivery2.courier")}</span>
              <select value={courierId} onChange={(e) => setCourier(e.target.value)}>
                <option value="">{t("delivery2.pick")}</option>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select></label>
          ) : (<>
            <label className="field"><span>{t("delivery2.taxiPhone")}</span><input inputMode="tel" placeholder="+998 90 123 45 67" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
            <label className="field"><span>{t("delivery2.taxiCar")}</span><input maxLength={20} placeholder={t("delivery2.carPh")} value={car} onChange={(e) => setCar(e.target.value)} /></label>
          </>)}
          <button type="button" className="btn" disabled={busy || (m === "PRINTORA" ? !courierId : !phone.trim())}
            onClick={() => go("/api/v1/internal/delivery", m === "PRINTORA" ? { action: "dispatch", orderId, courierId } : { action: "dispatch", orderId, taxiPhone: phone, taxiCar: car })}>
            {busy ? "…" : t("delivery2.send")}</button>
        </div>
      )}
      {handover && status === "READY" && sent && (note === null
        ? <button type="button" className="btn" disabled={busy} onClick={() => setNote(sentLabel ?? "")}>✓ {t("delivery2.handed")}</button>
        : <div className="dispatch-row">
            <label className="field grow"><span>{t("delivery2.handedHint")}</span><input value={note} maxLength={500} placeholder={t("delivery2.handedPh")} onChange={(e) => setNote(e.target.value)} /></label>
            <button type="button" className="btn" disabled={busy || note.trim().length < 3}
              onClick={() => go(`/api/v1/internal/orders/${orderId}/status`, { from: "READY", to: "DELIVERED", note })}>{busy ? "…" : t("delivery2.handed")}</button>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => setNote(null)}>{t("delivery2.cancel")}</button>
          </div>)}
      <button type="button" className="link-btn small" disabled={busy} onClick={() => go("/api/v1/internal/delivery", { action: "setMethod", orderId, method: other })}>
        {t("delivery2.switchTo", { m: t(`delivery2.method.${other}`) })}</button>
    </div>
  );
}
