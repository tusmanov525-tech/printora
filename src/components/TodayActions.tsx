import Link from "next/link";
import { t } from "@/i18n";
import type { TodayAction } from "@/lib/services/todayActions";

/** PO 30.11.2026: «Bugungi ishlar» on the dashboard — the same list as in the evening report */
export default function TodayActions({ actions }: { actions: TodayAction[] }) {
  return (
    <section className="card today-card">
      <h2 style={{ marginTop: 0 }}>📋 {t("today.title")}</h2>
      {actions.length === 0 ? <p className="muted" style={{ margin: 0 }}>{t("today.none")}</p> : (
        <ol className="today-list">{actions.map((a) => (
          <li key={a.key}><span className="today-text">{a.icon} {a.text}</span><Link className="btn small secondary" href={a.href}>{a.button} →</Link></li>
        ))}</ol>
      )}
    </section>
  );
}
