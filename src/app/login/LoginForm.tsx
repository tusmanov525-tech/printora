"use client";
import { useState } from "react";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** PO 13.11.2026: without SMS the code comes through the Telegram bot (telegramBot); codeOnScreen = local/DEMO only. */
export default function LoginForm({ noAccess, telegramBot, codeOnScreen }: { noAccess: boolean; telegramBot: string | null; codeOnScreen: boolean }) {
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(noAccess ? t("login.noAccess") : null);
  const [busy, setBusy] = useState(false);
  const [viaTelegram, setViaTelegram] = useState(false);
  const phoneOk = phone.replace(/\D/g, "").length >= 9;

  function telegramCode() {
    setError(null);
    window.open(`https://t.me/${telegramBot}?start=login`, "_blank", "noopener");
    setViaTelegram(true); setDevCode(null); setStep("code");
  }

  const err = (code: string) => t(`login.errors.${code}`) !== `login.errors.${code}` ? t(`login.errors.${code}`) : t("common.error");

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await callApi<{ devCode?: string }>("/api/v1/auth/otp/request", { phone });
    setBusy(false);
    if (!r.ok) return setError(err(r.error.code));
    setDevCode(r.data.devCode ?? null);
    setStep("code");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await callApi<{ redirect: string }>("/api/v1/auth/otp/verify", { phone, code });
    if (!r.ok) { setBusy(false); return setError(err(r.error.code)); }
    window.location.href = r.data.redirect;
  }

  return step === "phone" ? (
    <form onSubmit={sendCode} noValidate>
      <h1>{t("login.title")}</h1>
      <p className="muted" style={{ marginTop: 0 }}>{telegramBot ? t("login.subtitleTelegram") : t("login.subtitle")}</p>
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="field">
        <label htmlFor="phone">{t("login.phone")}</label>
        <div className="phone-row">
          <span className="prefix">+998</span>
          <input id="phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="90 123 45 67"
            value={phone} onChange={(e) => setPhone(e.target.value)} required autoFocus />
        </div>
      </div>
      {telegramBot && <button type="button" className="btn block tg-btn" disabled={!phoneOk} onClick={telegramCode}>{t("login.viaTelegram")}</button>}
      {telegramBot && <p className="small muted">{t("login.telegramSteps")}</p>}
      {(codeOnScreen || !telegramBot) && <button className={telegramBot ? "btn secondary block" : "btn block"} disabled={busy || !phoneOk}>{t("login.sendCode")}</button>}
      <p className="small muted" style={{ marginBottom: 0 }}>{t("login.notRegistered")}</p>
    </form>
  ) : (
    <form onSubmit={verify} noValidate>
      <h1>{t("login.code")}</h1>
      <p className="muted" style={{ marginTop: 0 }}>{viaTelegram ? t("login.telegramSent") : t("login.sent")}</p>
      {viaTelegram && <p className="small"><a href={`https://t.me/${telegramBot}?start=login`} target="_blank" rel="noopener">t.me/{telegramBot}</a></p>}
      {devCode && <div className="alert dev">{t("login.devCode")} <strong>{devCode}</strong></div>}
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="field">
        <label htmlFor="code">{t("login.codeHint")}</label>
        <input id="code" className="code-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
          value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus />
      </div>
      <button className="btn block" disabled={busy || code.length !== 6}>{t("login.verify")}</button>
      <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={() => { setStep("phone"); setCode(""); setError(null); setViaTelegram(false); }}>
        {t("login.changePhone")}
      </button>
    </form>
  );
}
