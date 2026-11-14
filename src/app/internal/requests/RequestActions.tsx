"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** Accept (create the customer's private book) or reject (with a reason) a PDF book request. */
export default function RequestActions({ id, defaultTitle, subjects }: { id: string; defaultTitle: string; subjects: string[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<null | "accept" | "reject">(null);
  const [v, setV] = useState({ title: defaultTitle, subject: "", level: "", pages: "", price: "", description: "" });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = mode === "accept"
      ? await callApi(`/api/v1/internal/book-requests/${id}/accept`, v)
      : await callApi(`/api/v1/internal/book-requests/${id}/reject`, { reason });
    setBusy(false);
    if (!r.ok) return setError([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setMode(null);
    router.refresh();
  }

  if (!mode) return (
    <div className="status-buttons">
      <button type="button" className="btn" onClick={() => setMode("accept")}>{t("requests.accept")}</button>
      <button type="button" className="btn secondary danger" onClick={() => setMode("reject")}>{t("requests.reject")}</button>
    </div>
  );
  const f = (k: keyof typeof v, label: string, extra: Record<string, unknown> = {}) => (
    <div className="field"><label htmlFor={`rq-${id}-${k}`}>{label}</label>
      <input id={`rq-${id}-${k}`} type="text" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} {...extra} /></div>
  );
  return (
    <form onSubmit={go} noValidate className="request-form">
      {error && <div className="alert error" role="alert">{error}</div>}
      {mode === "accept" ? (<>
        <p className="small muted" style={{ marginTop: 0 }}>{t("requests.acceptHint")} <a href="/internal/pricing" target="_blank" rel="noopener">{t("calc.open")} →</a></p>
        {f("title", t("books.fields.title"))}
        <div className="grid-2">
          {f("subject", t("books.fields.subject"), { list: "rq-subjects" })}
          {f("level", t("books.fields.level"))}
          {f("pages", t("books.fields.pages"), { inputMode: "numeric" })}
          {f("price", t("books.fields.price"), { inputMode: "numeric", placeholder: "35000" })}
        </div>
        <datalist id="rq-subjects">{subjects.map((s) => <option key={s} value={s} />)}</datalist>
      </>) : (
        <div className="field"><label htmlFor={`rq-${id}-reason`}>{t("requests.rejectReason")}</label>
          <textarea id={`rq-${id}-reason`} value={reason} maxLength={500} placeholder={t("requests.rejectPh")} onChange={(e) => setReason(e.target.value)} /></div>
      )}
      <div className="status-buttons">
        <button className={mode === "accept" ? "btn" : "btn danger"} disabled={busy}>{mode === "accept" ? t("requests.accept") : t("requests.reject")}</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => { setMode(null); setError(null); }}>{t("orders.cancelBack")}</button>
      </div>
    </form>
  );
}
