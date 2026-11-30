"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";
import type { SiteSettings } from "@/lib/services/landing";

export default function SiteForm({ s }: { s: SiteSettings }) {
  const router = useRouter();
  const [f, setF] = useState({ phone: s.phone ?? "", address: s.address ?? "", hours: s.hours ?? "", telegramUrl: s.telegramUrl ?? "", instagramUrl: s.instagramUrl ?? "",
    heroTitle: s.heroTitle ?? "", heroLead: s.heroLead ?? "", showPrices: s.showPrices, deliveryFreeFrom: String(s.deliveryFreeFrom), creditMarkupPct: String(s.creditMarkupPct), fastPayDays: String(s.fastPayDays) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function save() {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/site", f);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") });
    router.refresh();
  }
  const field = (k: keyof typeof f, label: string, ph = "", max = 120) => (
    <div className="field"><label htmlFor={`site-${k}`}>{label}</label>
      <input id={`site-${k}`} type="text" maxLength={max} placeholder={ph} value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
  );
  return (
    <div className="site-form">
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      <section className="card">
        <h2 style={{ marginTop: 0 }}>{t("site.contacts")}</h2>
        <div className="fin-form-row">
          {field("phone", t("site.phone"), "+998 90 123 45 67", 40)}
          {field("address", t("site.address"), "", 200)}
          {field("hours", t("site.hours"), "Du–Sha, 9:00–18:00", 100)}
        </div>
        <div className="fin-form-row">
          {field("telegramUrl", t("site.telegram"), "https://t.me/...", 80)}
          {field("instagramUrl", t("site.instagram"), "https://instagram.com/...", 100)}
        </div>
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>{t("site.hero")}</h2>
        <p className="small muted" style={{ marginTop: -6 }}>{t("site.heroHint")}</p>
        {field("heroTitle", t("site.heroTitle"), t("lp.heroTitle"), 120)}
        <div className="field"><label htmlFor="site-lead">{t("site.heroLead")}</label>
          <textarea id="site-lead" rows={3} maxLength={400} placeholder={t("lp.heroLead")} value={f.heroLead} onChange={(e) => setF({ ...f, heroLead: e.target.value })} /></div>
        <label className="check"><input type="checkbox" checked={f.showPrices} onChange={(e) => setF({ ...f, showPrices: e.target.checked })} /> {t("site.showPrices")}</label>
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>{t("delivery2.deliveryBlock")}</h2>
        <div className="field"><label htmlFor="site-free">{t("delivery2.freeFrom")}</label>
          <input id="site-free" inputMode="numeric" style={{ maxWidth: 160 }} value={f.deliveryFreeFrom} onChange={(e) => setF({ ...f, deliveryFreeFrom: e.target.value.replace(/\D/g, "") })} />
          <div className="small muted">{t("delivery2.freeFromHint")}</div></div>
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>{t("term.settings")}</h2>
        <p className="small muted" style={{ marginTop: -6 }}>{t("term.settingsHint")}</p>
        <div className="field"><label htmlFor="site-markup">{t("term.markup")}</label>
          <input id="site-markup" inputMode="decimal" style={{ maxWidth: 160 }} value={f.creditMarkupPct} onChange={(e) => setF({ ...f, creditMarkupPct: e.target.value.replace(/[^\d.,]/g, "").replace(",", ".") })} />
          <div className="small muted">{t("term.markupHint")}</div></div>
        <div className="field"><label htmlFor="site-days">{t("term.days")}</label>
          <input id="site-days" inputMode="numeric" style={{ maxWidth: 160 }} value={f.fastPayDays} onChange={(e) => setF({ ...f, fastPayDays: e.target.value.replace(/\D/g, "") })} /></div>
      </section>
      <div className="status-buttons"><button type="button" className="btn" disabled={busy} onClick={save}>{busy ? "…" : t("books.save")}</button></div>
    </div>
  );
}
