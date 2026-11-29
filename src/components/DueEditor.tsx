"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { DateField } from "@/components/DateField";
import { t } from "@/i18n";

/** 042: staff set, change or clear the due date of an open order */
export default function DueEditor({ orderId, due, today }: { orderId: string; due: string | null; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(due ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function save(value: string) {
    setBusy(true); setErr(null);
    const r = await callApi(`/api/v1/internal/orders/${orderId}/due`, { dueDate: value });
    setBusy(false);
    if (!r.ok) return setErr([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setOpen(false); router.refresh();
  }
  if (!open) return <button type="button" className="link-btn small" onClick={() => setOpen(true)}>{due ? t("due.change") : t("due.set")}</button>;
  return (
    <div className="due-editor">
      <DateField min={today} value={v} onChange={setV} aria-label={t("due.ask")} />
      <button type="button" className="btn small" disabled={busy || !v} onClick={() => save(v)}>{t("books.save")}</button>
      {due && <button type="button" className="btn small secondary" disabled={busy} onClick={() => save("")}>{t("due.clear")}</button>}
      <button type="button" className="btn small secondary" onClick={() => setOpen(false)}>{t("orders.cancelBack")}</button>
      {err && <div className="small owed">{err}</div>}
    </div>
  );
}
