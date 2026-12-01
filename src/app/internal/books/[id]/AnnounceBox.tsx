"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";
import type { Audience } from "@/lib/services/bookAnnounce";

/** 062: «📣 Mijozlarga xabar berish» on a book */
export default function AnnounceBox({ bookId, aud, configured }: { bookId: string; aud: Audience; configured: boolean }) {
  const router = useRouter();
  const [scope, setScope] = useState<"similar" | "all">(aud.isPrivate ? "all" : aud.similar > 0 ? "similar" : "all");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const n = scope === "similar" ? aud.similar : aud.all;
  async function send() {
    setBusy(true); setMsg(null);
    const r = await callApi<{ customers: number; failed: number }>("/api/v1/internal/book-announce", { bookId, scope });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.error.message });
    setMsg({ kind: "ok", text: t("ann.done", { n: r.data.customers }) }); router.refresh();
  }
  return (
    <section className="card ann-card">
      <h2 style={{ marginTop: 0 }}>📣 {t("ann.title")}</h2>
      {!configured ? <p className="small muted">{t("ann.noTg")}</p> : (<>
        <p className="small muted" style={{ marginTop: -6 }}>{t("ann.hint")}{aud.sent ? " " + t("ann.already", { n: aud.sent }) : ""}</p>
        {!aud.isPrivate && (
          <div className="ann-scope">
            <label className="check"><input type="radio" name="scope" checked={scope === "similar"} onChange={() => setScope("similar")} /> {t("ann.similar", { s: aud.subject, n: aud.similar })}</label>
            <label className="check"><input type="radio" name="scope" checked={scope === "all"} onChange={() => setScope("all")} /> {t("ann.all", { n: aud.all })}</label>
          </div>
        )}
        <button type="button" className="btn" disabled={busy || n === 0} onClick={send}>{busy ? "…" : t("ann.send", { n })}</button>
        {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      </>)}
    </section>
  );
}
