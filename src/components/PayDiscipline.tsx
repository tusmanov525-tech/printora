import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import { PAY_TERM_DAYS, type PayDiscipline } from "@/lib/services/payDiscipline";

const ICON = { GOOD: "🟢", SOMETIMES: "🟡", OFTEN: "🔴", NEW: "○" } as const;

/** PO 04.12.2026: the customer's payment habit — a small badge (debts list, order page) */
export function PayBadge({ d }: { d: PayDiscipline | undefined }) {
  if (!d) return null;
  return <span className={`pay-badge pay-${d.grade.toLowerCase()}`} title={t("payd.hint", { n: PAY_TERM_DAYS })}>{ICON[d.grade]} {t(`payd.grade.${d.grade}`)}</span>;
}

/** the card on the customer page */
export function PayDisciplineCard({ d, children }: { d: PayDiscipline; children?: React.ReactNode }) {
  return (
    <div className="card pay-card">
      <h2 style={{ marginTop: 0 }}>💳 {t("payd.title")}</h2>
      <div className="pay-grade"><PayBadge d={d} /></div>
      {d.orders === 0 ? <p className="small muted">{t("payd.none")}</p> : (
        <ul className="pay-lines">
          <li>{t("payd.orders", { n: d.orders })}</li>
          {d.avgDays != null && <li>{t("payd.avg", { n: d.avgDays })}</li>}
          <li className={d.lateCount ? "warn-text" : undefined}>{d.lateCount ? t("payd.late", { n: d.lateCount, max: d.maxLateDays }) : t("payd.noLate")}</li>
          {d.overdueNow > 0 && <li className="warn-text">🔴 {t("payd.overdue", { n: d.overdueNow, sum: formatUZS(d.overdueTiyin) })}</li>}
        </ul>
      )}
      <p className="small muted" style={{ marginBottom: 0 }}>{t("payd.hint", { n: PAY_TERM_DAYS })}</p>
      {children}
    </div>
  );
}
