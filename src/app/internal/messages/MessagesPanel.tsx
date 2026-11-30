"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";
import type { AutoMessage } from "@/lib/services/messages";
import { SEND_TIMES } from "@/lib/sendTimes";

const DAYS = [1, 2, 3, 4, 5, 6, 7];

/** PO 14.11.2026: send a text to all customers now; switch the automatic messages on/off and edit them. */
export default function MessagesPanel({ auto, customers, part = "all" }: { auto: AutoMessage[]; customers: number; part?: "all" | "manual" | "auto" }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [draft, setDraft] = useState<Record<string, AutoMessage>>(Object.fromEntries(auto.map((a) => [a.kind, a])));

  async function call(payload: Record<string, unknown>, okText: (d: Record<string, unknown>) => string) {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/messages", payload);
    setBusy(false);
    if (!r.ok) { setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") }); return false; }
    setMsg({ kind: "ok", text: okText(r.data) });
    router.refresh();
    return true;
  }
  async function send() {
    if (await call({ action: "send", body }, (d) => t("msg.sentTo", { n: Number(d.recipients ?? 0) }) + (Number(d.failed) > 0 ? " " + t("msg.failedN", { n: Number(d.failed) }) : ""))) { setBody(""); }
    setConfirming(false);
  }
  const set = (k: string, patch: Partial<AutoMessage>) => setDraft({ ...draft, [k]: { ...draft[k], ...patch } });

  return (
    <>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {part !== "auto" && <section className="card msg-card">
        <h2>{t("msg.manualTitle")}</h2>
        <p className="small muted" style={{ marginTop: 0 }}>{t("msg.manualHint", { n: customers })}</p>
        <div className="field">
          <label htmlFor="msg-body">{t("msg.text")}</label>
          <textarea id="msg-body" rows={4} maxLength={1000} value={body} placeholder={t("msg.manualPh")} onChange={(e) => { setBody(e.target.value); setConfirming(false); }} />
          <span className="hint">{body.length} / 1000</span>
        </div>
        {!confirming
          ? <button type="button" className="btn" disabled={busy || body.trim().length < 5 || customers === 0} onClick={() => setConfirming(true)}>{t("msg.send")}</button>
          : <div className="msg-confirm">
              <div className="alert dev" style={{ margin: 0 }}>{t("msg.confirm", { n: customers })}</div>
              <div className="status-buttons">
                <button type="button" className="btn" disabled={busy} onClick={send}>{busy ? "…" : t("msg.confirmYes", { n: customers })}</button>
                <button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirming(false)}>{t("orders.cancelBack")}</button>
              </div>
            </div>}
      </section>}

      {part !== "manual" && <>
      <h2>{t("msg.autoTitle")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("msg.autoHint")}</p>
      <div className="msg-auto">
        {auto.map((a) => {
          const d = draft[a.kind];
          return (
            <section key={a.kind} className={`card msg-card${d.isEnabled ? " on" : ""}`}>
              <div className="card-head">
                <h3>{t(`msg.kinds.${a.kind}`)}</h3>
                <label className="switch"><input type="checkbox" checked={d.isEnabled} onChange={(e) => set(a.kind, { isEnabled: e.target.checked })} />
                  <span>{d.isEnabled ? t("msg.on") : t("msg.off")}</span></label>
              </div>
              <p className="small muted" style={{ marginTop: 0 }}>{t(`msg.kindHints.${a.kind}`)}</p>
              <div className="field">
                <label htmlFor={`msg-${a.kind}`}>{t("msg.text")}</label>
                <textarea id={`msg-${a.kind}`} rows={4} maxLength={1000} value={d.body} onChange={(e) => set(a.kind, { body: e.target.value })} />
                {a.kind !== "FRIDAY" && <span className="hint">{t(a.kind === "DEBT" ? "msg.varsDebt" : "msg.vars")}</span>}
              </div>
              {a.kind === "FRIDAY" ? <p className="small">{t("msg.everyFriday")}</p> : (
                <div className="field">
                  <span className="small" style={{ fontWeight: 600 }}>{t("msg.days")}</span>
                  <div className="msg-days">
                    {DAYS.map((n) => (
                      <label key={n} className={`chip${d.weekdays.includes(n) ? " active" : ""}`}>
                        <input type="checkbox" hidden checked={d.weekdays.includes(n)}
                          onChange={(e) => set(a.kind, { weekdays: e.target.checked ? [...d.weekdays, n].sort() : d.weekdays.filter((x) => x !== n) })} />
                        {t(`msg.weekday.${n}`)}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div className="field msg-time">
                <label htmlFor={`msg-time-${a.kind}`}>{t("msg.time")}</label>
                <select id={`msg-time-${a.kind}`} value={d.sendTime} onChange={(e) => set(a.kind, { sendTime: e.target.value })}>
                  {SEND_TIMES.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
                <span className="hint">{t("msg.timeHint")}</span>
              </div>
              <button type="button" className="btn" disabled={busy || d.body.trim().length < 5 || d.weekdays.length === 0}
                onClick={() => call({ action: "saveAuto", kind: a.kind, isEnabled: d.isEnabled, body: d.body, weekdays: d.weekdays, sendTime: d.sendTime }, () => t("books.saved"))}>{t("books.save")}</button>
            </section>
          );
        })}
      </div>
      </>}
    </>
  );
}
