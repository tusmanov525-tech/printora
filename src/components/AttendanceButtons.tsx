"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** 055 (PO 30.11.2026): «🟢 Ishga keldim» / «🔴 Ketdim» on «Mening ishlarim» */
export default function AttendanceButtons({ today, month }: { today: { checkIn: string | null; checkOut: string | null }; month: { days: number; hours: number; late: number } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go(what: "IN" | "OUT") {
    setBusy(true); setMsg(null);
    const r = await callApi<{ result: string; time: string | null }>("/api/v1/internal/attendance", { action: "tap", what });
    setBusy(false);
    if (!r.ok) return setMsg(r.error.message);
    setMsg(t(`att.r.${r.data.result}`, { time: r.data.time ?? "" })); router.refresh();
  }
  return (
    <section className="card att-card">
      <div className="att-head">
        <div><strong>{t("att.myTitle")}</strong>
          <div className="small muted">{today.checkIn ? t("att.myIn", { t: today.checkIn }) : t("att.myNotIn")}{today.checkOut ? " · " + t("att.myOut", { t: today.checkOut }) : ""}</div></div>
        <div className="status-buttons">
          <button type="button" className="btn small" disabled={busy || !!today.checkIn} onClick={() => go("IN")}>🟢 {t("att.in")}</button>
          <button type="button" className="btn small secondary" disabled={busy || !today.checkIn} onClick={() => go("OUT")}>🔴 {t("att.out")}</button>
        </div>
      </div>
      {msg && <div className="alert ok" role="status">{msg}</div>}
      <div className="small muted">{t("att.myMonth", { d: month.days, h: month.hours, l: month.late })}</div>
    </section>
  );
}
