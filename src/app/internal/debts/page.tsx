import Link from "next/link";
import { requireInternal } from "@/lib/auth/server";
import { listDebts } from "@/lib/services/payments";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** Step 4 (D-41): PRINTORA receivables per customer organisation (PRINTORA's own customers only). */
export default async function DebtsPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const s = await requireInternal("debts.view");
  const all = (await searchParams).all === "1";
  const rows = await listDebts({ zone: "internal", userId: s.userId }, { onlyOpen: !all });
  const total = rows.reduce((a, r) => a + r.remainingTiyin, 0);
  return (
    <>
      <div className="page-head">
        <div><h1>{t("debts.title")}</h1><div className="muted small">{t("debts.rule")}</div></div>
        <div className="card total-card"><div className="muted small">{t("debts.totalRemaining")}</div><div className="total owed">{formatUZS(total)}</div></div>
      </div>
      <nav className="chips">
        <Link className={`chip${all ? "" : " active"}`} href="/internal/debts">{t("debts.onlyOpen")}</Link>
        <Link className={`chip${all ? " active" : ""}`} href="/internal/debts?all=1">{t("debts.all")}</Link>
        <a className="btn secondary" style={{ marginLeft: "auto" }} href="/api/v1/internal/export/debts">{t("exportX.button")}</a>
      </nav>
      {rows.length === 0 ? <div className="card muted">{t("debts.empty")}</div> : (
        <div className="table-wrap">
          <table className="stack stack-title">
            <thead><tr><th>{t("debts.customer")}</th><th className="num">{t("debts.billed")}</th><th className="num">{t("debts.paid")}</th><th className="num">{t("debts.remaining")}</th><th className="num">{t("debts.openOrders")}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.orgId}>
                  <td data-label={t("debts.customer")}><strong>{r.orgName}</strong> <code className="prefix">{r.orderPrefix}</code></td>
                  <td data-label={t("debts.billed")} className="num">{formatUZS(r.billedTiyin)}</td>
                  <td data-label={t("debts.paid")} className="num">{formatUZS(r.paidTiyin)}</td>
                  <td data-label={t("debts.remaining")} className={`num${r.remainingTiyin > 0 ? " owed" : ""}`}><strong>{formatUZS(r.remainingTiyin)}</strong></td>
                  <td data-label={t("debts.openOrders")} className="num">{r.openOrders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
