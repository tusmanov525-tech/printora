"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

/** D-60: "Telegramga ulash" — opens the bot with a one-time code; the bot links this chat. */
export default function TelegramConnect({ endpoint, linked, configured, hint }: { endpoint: string; linked: boolean; configured: boolean; hint: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!configured) return null;

  async function connect() {
    setBusy(true); setError(null);
    const r = await callApi<{ url: string }>(endpoint, {});
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    window.open(r.data.url, "_blank", "noopener");
    setOpened(true);
  }
  async function disconnect() {
    setBusy(true);
    await callApi(endpoint, {}, "DELETE");
    setBusy(false);
    router.refresh();
  }

  return (
    <section className="tg-card">
      <span className="tg-icon" aria-hidden>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M21.9 4.3 18.6 20c-.2 1-.9 1.3-1.8.8l-5-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.4-5.1 9.2-8.3c.4-.4-.1-.6-.6-.2L6 13.4 1.1 11.9c-1-.3-1.1-1 .2-1.5L20.5 3c.9-.3 1.7.2 1.4 1.3z"/></svg>
      </span>
      <div className="tg-text">
        <strong>{linked ? t("telegram.linked") : t("telegram.title")}</strong>
        <span className="small muted">{opened && !linked ? t("telegram.afterOpen") : hint}</span>
        {error && <span className="small owed">{error}</span>}
      </div>
      {linked
        ? <button type="button" className="btn ghost" disabled={busy} onClick={disconnect}>{t("telegram.unlink")}</button>
        : opened
          ? <button type="button" className="btn secondary" onClick={() => router.refresh()}>↻</button>
          : <button type="button" className="btn" disabled={busy} onClick={connect}>{t("telegram.connect")}</button>}
    </section>
  );
}
