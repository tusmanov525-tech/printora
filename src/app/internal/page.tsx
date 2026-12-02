import Link from "next/link";
import Icon from "@/components/Icon";
import StatusBadge from "@/components/StatusBadge";
import { BarChart, RankBars, StatusBreakdown, dayLabel } from "@/components/Charts";
import { requireInternal } from "@/lib/auth/server";
import { dashboardStats } from "@/lib/services/stats";
import { listOrders } from "@/lib/services/orders";
import { formatUZS } from "@/lib/money";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";
import { hasPermission } from "@/lib/auth/permissions";
import TelegramConnect from "@/components/TelegramConnect";
import TodayActions from "@/components/TodayActions";
import { todayActions } from "@/lib/services/todayActions";
import { todayYmd } from "@/lib/services/finance";
import { isLinked, telegramConfigured } from "@/lib/services/telegram";
import SalesPlanCard from "@/components/SalesPlanCard";
import { getSalesPlan } from "@/lib/services/salesTarget";

export const dynamic = "force-dynamic";
/** Presentation demo (PO 10.11.2026): admin dashboard. All figures are computed from the database. */
export default async function Dashboard() {
  const s = await requireInternal("dashboard.view");
  const ctx = { zone: "internal" as const, userId: s.userId };
  const { kpis, daily, topBooks } = await dashboardStats(ctx, { days: 14, top: 5 });
  const recent = (await listOrders(ctx)).slice(0, 6);
  const st = kpis.byStatus;
  const tg = telegramConfigured();
  const linked = tg ? await isLinked(ctx) : false;
  const cards = [
    { label: t("admin.dash.total"), value: kpis.total, icon: "orders", href: "/internal/orders" },
    { label: t("admin.dash.today"), value: kpis.today, icon: "plus", href: "/internal/orders" },
    { label: t("admin.dash.new"), value: st.NEW ?? 0, icon: "orders", href: "/internal/orders?status=NEW", tone: "new" },
    { label: t("admin.dash.confirmed"), value: st.CONFIRMED ?? 0, icon: "check", href: "/internal/orders?status=CONFIRMED", tone: "conf" },
    { label: t("admin.dash.ready"), value: st.READY ?? 0, icon: "book", href: "/internal/orders?status=READY", tone: "ready" },
    { label: t("admin.dash.delivered"), value: st.DELIVERED ?? 0, icon: "check", href: "/internal/orders?status=DELIVERED", tone: "done" },
  ];
  return (
    <>
      <div className="page-head">
        <div><h1>{t("admin.dash.title")}</h1><div className="muted small">{t("admin.dash.subtitle")}</div></div>
        {hasPermission(s, "orders.manage") && <Link className="btn" href="/internal/orders/new"><Icon name="plus" size={18} />{t("orders.new")}</Link>}
      </div>
      <p className="small muted data-note">{kpis.isTest ? t("admin.dash.testData") : t("admin.dash.realData")}</p>

      <TelegramConnect endpoint="/api/v1/internal/telegram" linked={linked} configured={tg} hint={t("telegram.staffHint")} />

      {/* PO 30.11.2026: «Bugungi ishlar» — for those who see the reports */}
      {hasPermission(s, "reports.view") && <TodayActions actions={await todayActions({ zone: "internal", userId: s.userId }, todayYmd())} />}
      {/* 069 (PO 02.12.2026): the month's sales target */}
      {hasPermission(s, "reports.view") && <SalesPlanCard p={await getSalesPlan(ctx, todayYmd())} />}
      <section className="kpi-hero">
        <div className="kpi-big">
          <div className="kpi-label">{t("admin.dash.sales")}</div>
          <div className="kpi-big-value">{formatUZS(kpis.salesTiyin)}</div>
          <div className="small">{t("admin.dash.salesHint")}</div>
        </div>
        <div className="kpi-big light"><div className="kpi-label">{t("admin.dash.paid")}</div><div className="kpi-mid">{formatUZS(kpis.paidTiyin)}</div></div>
        <div className="kpi-big light"><div className="kpi-label">{t("admin.dash.debt")}</div><div className="kpi-mid owed">{formatUZS(Math.max(0, kpis.salesTiyin - kpis.paidTiyin))}</div></div>
        <div className="kpi-big light"><div className="kpi-label">{t("admin.dash.customers")}</div><div className="kpi-mid">{kpis.customers}</div></div>
      </section>

      <section className="kpis">
        {cards.map((c) => (
          <Link key={c.label} href={c.href} className={`kpi${c.tone ? ` tone-${c.tone}` : ""}`}>
            <span className="kpi-icon"><Icon name={c.icon} /></span>
            <span className="kpi-label">{c.label}</span>
            <span className="kpi-value">{c.value}</span>
          </Link>
        ))}
      </section>

      <div className="dash-grid">
        <section className="card">
          <div className="card-head"><h2>{t("admin.dash.chart")}</h2><Link className="small" href="/internal/reports">{t("nav.reports")} →</Link></div>
          <BarChart data={daily.map((d) => ({ label: dayLabel(d.day), value: d.salesTiyin }))} />
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("admin.dash.status")}</h2></div>
          <StatusBreakdown byStatus={st} />
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("admin.dash.recent")}</h2><Link className="small" href="/internal/orders">{t("admin.dash.all")}</Link></div>
          {recent.length === 0 ? <p className="muted small">{t("admin.dash.noData")}</p> : (
            <ul className="recent">
              {recent.map((o) => (
                <li key={o.id}>
                  <Link href={`/internal/orders/${o.id}`} className="recent-row">
                    <span><strong>{o.code}</strong><span className="small muted">{o.orgName} · {formatDateTime(o.createdAt)}</span></span>
                    <span className="recent-right"><strong>{formatUZS(o.totalTiyin)}</strong><StatusBadge status={o.status} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <div className="card-head"><h2>{t("admin.dash.top")}</h2></div>
          <RankBars rows={topBooks.map((b) => ({ label: b.title, sub: [b.subject, b.level].filter(Boolean).join(", "), value: b.copies, valueLabel: t("admin.dash.copies", { n: b.copies }) }))} />
        </section>
      </div>
    </>
  );
}
