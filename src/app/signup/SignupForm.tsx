"use client";
import { useState } from "react";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

export default function SignupForm({ bot }: { bot: string | null }) {
  const [f, setF] = useState({ fullName: "", phone: "", orgName: "", orgType: "", address: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<null | "ok" | "exists" | "pending">(null);
  async function send() {
    setBusy(true); setErr(null);
    const r = await callApi<{ result: "ok" | "exists" | "pending" }>("/api/v1/auth/signup", f);
    setBusy(false);
    if (!r.ok) return setErr([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    setDone(r.data.result);
  }
  if (done) return (
    <div className={`alert ${done === "ok" ? "ok" : "info"}`} role="status">
      <strong>{t(`signup.done.${done}`)}</strong>
      <p style={{ margin: "6px 0 0" }}>{t(`signup.doneText.${done}`)}</p>
      {bot && done !== "exists" && <p style={{ margin: "6px 0 0" }}><a href={`https://t.me/${bot}`} target="_blank" rel="noopener">{t("signup.openBot")}</a></p>}
    </div>
  );
  const field = (k: keyof typeof f, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={`su-${k}`}>{label}</label>
      <input id={`su-${k}`} type="text" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} /></div>
  );
  return (
    <form onSubmit={(e) => { e.preventDefault(); send(); }}>
      {field("fullName", t("signup.fullName"), { autoComplete: "name", maxLength: 120, required: true })}
      {field("phone", t("signup.phone"), { type: "tel", inputMode: "tel", autoComplete: "tel", placeholder: "90 123 45 67", maxLength: 30, required: true })}
      {field("orgName", t("signup.orgName"), { maxLength: 200, required: true, placeholder: t("signup.orgNamePh") })}
      <div className="field"><label htmlFor="su-type">{t("signup.orgType")}</label>
        <select id="su-type" value={f.orgType} required onChange={(e) => setF({ ...f, orgType: e.target.value })}>
          <option value="">{t("signup.chooseType")}</option>
          {(["SCHOOL", "CENTER", "TUTOR"] as const).map((x) => <option key={x} value={x}>{t(`admin.customers.types.${x}`)}</option>)}
        </select></div>
      {field("address", t("signup.address"), { maxLength: 300, placeholder: t("signup.optional") })}
      <div className="field"><label htmlFor="su-note">{t("signup.note")}</label>
        <textarea id="su-note" rows={2} maxLength={500} placeholder={t("signup.notePh")} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      {err && <div className="alert error" role="alert">{err}</div>}
      <button className="btn" style={{ width: "100%" }} disabled={busy}>{busy ? "…" : t("signup.send")}</button>
    </form>
  );
}
