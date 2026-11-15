"use client";
import { useEffect, useState } from "react";
import Script from "next/script";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

type Tg = { initData?: string; ready?: () => void; expand?: () => void; close?: () => void };
const tg = (): Tg | undefined => (window as unknown as { Telegram?: { WebApp?: Tg } }).Telegram?.WebApp;

export default function TgEntry({ next }: { next: string }) {
  const [state, setState] = useState<"wait" | "outside" | "contact" | "error">("wait");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!loaded) return;
    const app = tg();
    if (!app?.initData) { setState("outside"); return; }
    app.ready?.(); app.expand?.();
    void callApi<{ redirect: string }>("/api/v1/auth/telegram", { initData: app.initData, next }).then((r) => {
      if (r.ok) window.location.replace(r.data.redirect);
      else setState(r.error.code === "need_contact" ? "contact" : "error");
    });
  }, [loaded, next]);

  return (
    <>
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onLoad={() => setLoaded(true)} onError={() => setState("outside")} />
      {state === "wait" && <p className="muted">{t("tgapp.wait")}</p>}
      {state === "contact" && (
        <>
          <h1>{t("tgapp.contactTitle")}</h1>
          <p>{t("tgapp.contactText")}</p>
          <button type="button" className="btn block tg-btn" onClick={() => tg()?.close?.()}>{t("tgapp.backToBot")}</button>
        </>
      )}
      {state === "outside" && (
        <>
          <p>{t("tgapp.outside")}</p>
          <a className="btn block" href="/login">{t("login.title")}</a>
        </>
      )}
      {state === "error" && (
        <>
          <div className="alert error" role="alert">{t("tgapp.error")}</div>
          <button type="button" className="btn block" onClick={() => window.location.reload()}>{t("tgapp.retry")}</button>
        </>
      )}
    </>
  );
}
