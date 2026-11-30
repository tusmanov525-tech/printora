"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

const STAGES = ["PRINT", "COVER", "BIND", "CUT"] as const;
/** 051 (PO 30.11.2026): «Brak yozish» — how many copies came out spoiled, at which stage, why */
export default function DefectButton({ orderId, books }: { orderId: string; books: { bookId: string; title: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ bookId: books.length === 1 ? books[0].bookId : "", stage: "PRINT", qty: "1", reason: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "dev"; text: string } | null>(null);
  async function save() {
    setBusy(true); setMsg(null);
    const r = await callApi<{ costTiyin: number; warning: string | null }>("/api/v1/internal/defects", { action: "add", orderId, ...f });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setOpen(false); setF({ ...f, qty: "1", reason: "" });
    setMsg({ kind: r.data.warning ? "dev" : "ok", text: t("defect.saved", { sum: formatUZS(r.data.costTiyin) }) + (r.data.warning ? " " + r.data.warning : "") });
    router.refresh();
  }
  return (
    <div className="defect-box">
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {!open ? <button type="button" className="btn small secondary" onClick={() => { setOpen(true); setMsg(null); }}>⚠️ {t("defect.add")}</button> : (
        <div className="defect-form">
          {books.length > 1 && (
            <label className="field"><span>{t("defect.book")}</span>
              <select value={f.bookId} onChange={(e) => setF({ ...f, bookId: e.target.value })}>
                <option value="">{t("defect.pickBook")}</option>
                {books.map((b) => <option key={b.bookId} value={b.bookId}>{b.title}</option>)}
              </select></label>
          )}
          <label className="field"><span>{t("defect.stage")}</span>
            <select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}>{STAGES.map((s) => <option key={s} value={s}>{t(`pay.stage.${s}`)}</option>)}</select></label>
          <label className="field small-field"><span>{t("defect.qty")}</span><input inputMode="numeric" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, "") })} /></label>
          <label className="field grow"><span>{t("defect.reason")}</span><input maxLength={500} placeholder={t("defect.reasonPh")} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
          <div className="status-buttons">
            <button type="button" className="btn small" disabled={busy || !f.bookId || !f.qty || f.reason.trim().length < 3} onClick={save}>{busy ? "…" : t("defect.save")}</button>
            <button type="button" className="btn small secondary" disabled={busy} onClick={() => setOpen(false)}>{t("defect.cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
