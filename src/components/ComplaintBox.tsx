"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { Complaint } from "@/lib/services/complaints";

/** 056: «⚠️ Muammo bor» on a delivered order (customer) and the complaints of the order */
export default function ComplaintBox({ orderId, books, rows, endpoint }: { orderId: string; books: { bookId: string; title: string; qty: number }[]; rows: Complaint[]; endpoint: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ bookId: books.length === 1 ? books[0].bookId : "", qty: "1", body: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function send() {
    setBusy(true); setMsg(null);
    const r = await callApi(endpoint, { action: "create", orderId, ...f });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setOpen(false); setF({ ...f, qty: "1", body: "" }); setMsg({ kind: "ok", text: t("cmp.sent") }); router.refresh();
  }
  return (
    <div className="cmp-box" id="muammo">
      {rows.length > 0 && (
        <ul className="cmp-list">{rows.map((c) => (
          <li key={c.id}><strong>{t(`cmp.status.${c.status}`)}</strong> · {c.title} · {c.qty} {t("cmp.pcs")} · <span className="small muted">{formatDate(c.createdAt.slice(0, 10))}</span>
            <div className="small">«{c.body}»</div>
            {c.status === "COMPENSATED" && <div className="small ok-text">{t("cmp.compensated", { sum: formatUZS(c.compensationTiyin ?? 0) })}</div>}
            {c.status === "REPRINT" && <div className="small">{c.reprintDone ? t("cmp.reprintDone") : t("cmp.reprintWait")}</div>}
            {c.decisionNote && <div className="small muted">{c.decisionNote}</div>}
          </li>
        ))}</ul>
      )}
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {!open ? <button type="button" className="btn small secondary" onClick={() => { setOpen(true); setMsg(null); }}>⚠️ {t("cmp.button")}</button> : (
        <div className="cmp-form">
          {books.length > 1 && <label className="field"><span>{t("cmp.book")}</span>
            <select value={f.bookId} onChange={(e) => setF({ ...f, bookId: e.target.value })}>
              <option value="">{t("cmp.pickBook")}</option>{books.map((b) => <option key={b.bookId} value={b.bookId}>{b.title} ({b.qty})</option>)}</select></label>}
          <label className="field small-field"><span>{t("cmp.qty")}</span><input inputMode="numeric" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, "") })} /></label>
          <label className="field grow"><span>{t("cmp.body")}</span><textarea rows={2} maxLength={1000} placeholder={t("cmp.bodyPh")} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
          <div className="status-buttons">
            <button type="button" className="btn small" disabled={busy || !f.bookId || !f.qty || f.body.trim().length < 3} onClick={send}>{busy ? "…" : t("cmp.send")}</button>
            <button type="button" className="btn small secondary" disabled={busy} onClick={() => setOpen(false)}>{t("cmp.cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
