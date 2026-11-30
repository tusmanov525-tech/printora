"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** 058: «Keldi» for one line, and the order's cancel / copy-text buttons */
export function ReceiveLine({ lineId, left, unit, today, canFinance, categories }: { lineId: string; left: number; unit: string; today: string; canFinance: boolean; categories: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ qty: String(left), date: today, how: "credit", account: "CASH", categoryId: categories[0]?.id ?? "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setBusy(true); setErr(null);
    const r = await callApi("/api/v1/internal/purchase-orders", { action: "receive", lineId, qty: f.qty, date: f.date,
      pay: f.how === "credit" ? { how: "credit" } : { how: "paid", account: f.account, categoryId: f.categoryId } });
    setBusy(false);
    if (!r.ok) return setErr([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setOpen(false); router.refresh();
  }
  if (!open) return <button type="button" className="btn small" onClick={() => setOpen(true)}>✓ {t("po.arrived")}</button>;
  return (
    <span className="po-receive">
      <input inputMode="decimal" style={{ width: 80 }} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} aria-label={t("po.qty")} /> {unit}
      <input type="date" max={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <select value={f.how} onChange={(e) => setF({ ...f, how: e.target.value })}>
        <option value="credit">{t("po.onCredit")}</option>
        {canFinance && <option value="paid">{t("po.paidNow")}</option>}
      </select>
      {f.how === "paid" && <>
        <select value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })}>{["CASH", "BANK", "CARD"].map((a) => <option key={a} value={a}>{t(`fin.acc.${a}`)}</option>)}</select>
        <select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </>}
      <button type="button" className="btn small" disabled={busy || !f.qty} onClick={save}>{t("po.save")}</button>
      <button type="button" className="btn small secondary" disabled={busy} onClick={() => setOpen(false)}>{t("po.cancel")}</button>
      {err && <span className="small owed">{err}</span>}
    </span>
  );
}

export function OrderTools({ id, text, supplierId, linked, sentAt, tg }: { id: string; text: string; supplierId: string | null; linked: boolean; sentAt: string | null; tg: boolean }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [sent, setSent] = useState<string | null>(sentAt);
  async function send() {
    setBusy(true); setErr(null);
    const r = await callApi<{ sentAt: string }>("/api/v1/internal/purchase-orders", { action: "send", id });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    setSent(r.data.sentAt); router.refresh();
  }
  async function makeLink() {
    setBusy(true); setErr(null);
    const r = await callApi<{ url: string }>("/api/v1/internal/purchase-orders", { action: "tgLink", supplierId });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    setLink(r.data.url);
  }
  const hhmm = (iso: string) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  const [cancel, setCancel] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function doCancel() {
    const r = await callApi("/api/v1/internal/purchase-orders", { action: "cancel", id, reason: cancel });
    if (!r.ok) return setErr(r.error.message);
    router.refresh();
  }
  return (
    <div className="po-tools">
      {/* 059 (PO 30.11.2026) */}
      {tg && linked && <button type="button" className="btn small" disabled={busy} onClick={send}>📨 {sent ? t("po.resend") : t("po.sendTg")}</button>}
      {sent && <span className="small ok-text">{t("po.sentAt", { t: hhmm(sent) })}</span>}
      {tg && !linked && supplierId && !link && <button type="button" className="btn small secondary" disabled={busy} onClick={makeLink}>🔗 {t("po.linkTg")}</button>}
      {link && <span className="po-link small">{t("po.linkHint")} <code>{link}</code>
        <button type="button" className="link-btn small" onClick={async () => { try { await navigator.clipboard.writeText(link); setLinkCopied(true); } catch { setLinkCopied(false); } }}>{linkCopied ? t("po.copied") : t("po.copy")}</button></span>}
      <button type="button" className="btn small secondary" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } }}>
        📋 {copied ? t("po.copied") : t("po.copy")}</button>
      {cancel === null ? <button type="button" className="link-btn small" onClick={() => setCancel("")}>{t("po.cancelOrder")}</button> : (
        <span className="po-receive"><input autoFocus placeholder={t("po.cancelPh")} value={cancel} onChange={(e) => setCancel(e.target.value)} />
          <button type="button" className="btn small danger" disabled={cancel.trim().length < 3} onClick={doCancel}>{t("po.cancelOrder")}</button>
          <button type="button" className="btn small secondary" onClick={() => setCancel(null)}>{t("po.cancel")}</button></span>
      )}
      {err && <span className="small owed">{err}</span>}
    </div>
  );
}
