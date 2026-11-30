"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** 043 (PO 30.11.2026): «Buyurtmangiz sizga yoqdimi?» — stars and a comment; the customer can change them later */
export default function FeedbackBox({ orderId, rating, comment }: { orderId: string; rating: number | null; comment: string | null }) {
  const router = useRouter();
  const [r, setR] = useState(rating ?? 0);
  const [c, setC] = useState(comment ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function save() {
    setBusy(true); setMsg(null);
    const res = await callApi(`/api/v1/workspace/orders/${orderId}/feedback`, { rating: r, comment: c });
    setBusy(false);
    if (!res.ok) return setMsg({ kind: "error", text: res.error.message });
    setMsg({ kind: "ok", text: t("feedback.saved") });
    router.refresh();
  }
  return (
    <div className="card feedback-box" id="baho">
      <h2 style={{ marginTop: 0 }}>{rating ? t("feedback.yours") : t("feedback.ask")}</h2>
      <div className="stars" role="radiogroup" aria-label={t("feedback.ask")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={r === n} aria-label={t("feedback.starN", { n })}
            className={`star${n <= r ? " on" : ""}`} onClick={() => setR(n)}>★</button>
        ))}
        {r > 0 && <span className="small muted">{t(`feedback.word.${r}`)}</span>}
      </div>
      <div className="field"><label htmlFor="fb-comment">{t("feedback.comment")}</label>
        <textarea id="fb-comment" rows={3} maxLength={1000} placeholder={t("feedback.commentPh")} value={c} onChange={(e) => setC(e.target.value)} /></div>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      <button type="button" className="btn" disabled={busy || r === 0 || (r === rating && c === (comment ?? ""))} onClick={save}>{busy ? "…" : rating ? t("feedback.update") : t("feedback.send")}</button>
    </div>
  );
}
