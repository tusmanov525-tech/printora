"use client";
import { useEffect } from "react";
import { t } from "@/i18n";

/** Review 27.11.2026: an Uzbek page when something breaks — try again or go home; the code helps to find it in the logs. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className="err-page">
      <img src="/brand/printora-logo-color.svg" alt={t("app.name")} width={140} height={46} />
      <h1>{t("errors.title")}</h1>
      <p className="muted">{t("errors.text")}</p>
      <div className="wh-btns" style={{ justifyContent: "center" }}>
        <button type="button" className="btn" onClick={() => reset()}>{t("errors.retry")}</button>
        <a className="btn secondary" href="/">{t("errors.home")}</a>
      </div>
      {error.digest && <p className="small muted">{t("errors.code")}: {error.digest}</p>}
    </main>
  );
}
