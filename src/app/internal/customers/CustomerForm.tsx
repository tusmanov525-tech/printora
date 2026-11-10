"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

const EMPTY = { orgName: "", address: "", ownerName: "", ownerPhone: "", orderPrefix: "" };
type K = keyof typeof EMPTY;

export default function CustomerForm() {
  const router = useRouter();
  const [v, setV] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErrors({}); setMsg(null);
    const r = await callApi("/api/v1/internal/customers", v);
    setBusy(false);
    if (!r.ok) { setErrors(r.error.details ?? {}); return setMsg({ kind: "error", text: r.error.message }); }
    setMsg({ kind: "ok", text: t("customers.registered") });
    setV(EMPTY);
    router.refresh();
  }

  const F = (k: K, type = "text", hint?: string) => (
    <div className="field">
      <label htmlFor={`c-${k}`}>{t(`customers.fields.${k}`)}</label>
      <input id={`c-${k}`} type={type} value={v[k]} aria-invalid={!!errors[k]}
        onChange={(e) => setV({ ...v, [k]: k === "orderPrefix" ? e.target.value.toUpperCase() : e.target.value })}
        inputMode={type === "tel" ? "tel" : undefined}
        {...(k === "orderPrefix" ? { maxLength: 4, autoCapitalize: "characters", spellCheck: false, className: "prefix-input" } : {})} />
      {hint && <span className="hint">{hint}</span>}
      {errors[k] && <span className="err">{errors[k][0]}</span>}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {F("orgName")}
      {F("address")}
      {F("ownerName")}
      {F("ownerPhone", "tel", t("login.phoneHint"))}
      {F("orderPrefix", "text", t("customers.prefixHint"))}
      <p className="small muted">{t("customers.note")}</p>
      <button className="btn block" disabled={busy}>{t("customers.register")}</button>
    </form>
  );
}
