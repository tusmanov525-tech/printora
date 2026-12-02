import Link from "next/link";
import OrdersTable from "@/components/OrdersTable";
import { requireWorkspace } from "@/lib/auth/server";
import { listOrders } from "@/lib/services/orders";
import { listDebts } from "@/lib/services/payments";
import { advanceLeft } from "@/lib/services/advances";
import { myBrandLink } from "@/lib/services/brandStatement";
import { formatUZS } from "@/lib/money";
import { listContracts } from "@/lib/services/contracts";
import { todayYmd } from "@/lib/services/finance";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** Step 4 (D-41): customer cabinet — own debt to PRINTORA (RLS: only the active organisation is visible). */
export default async function BalancePage() {
  const s = await requireWorkspace();
  const ctx = { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId };
  const [mine] = (await listDebts(ctx)).filter((d) => d.orgId === s.activeOrgId);
  const adv = await advanceLeft(ctx, s.activeOrgId); // 054
  const brand = await myBrandLink(ctx, s.memberships.map((m) => m.orgId)); // 064
  const contracts = (await listContracts(ctx, s.activeOrgId, todayYmd())).filter((c) => !c.cancelledAt).slice(0, 3); // 070
  const open = await listOrders(ctx, { orgId: s.activeOrgId, onlyOpen: true, limit: 5000 }); // review 27.11.2026: every unpaid order, not only the newest 200
  return (
    <>
      <div className="page-head"><div><h1>{t("debts.myTitle")}</h1><div className="muted small">{t("debts.rule")}</div></div>
        <span className="status-buttons"><Link className="btn secondary" href={`/statement/${s.activeOrgId}`} title={t("stmt.hint")}>📄 {t("stmt.open")}</Link>
          {brand && <Link className="btn secondary" href={`/brand-statement/${brand}`}>📊 {t("bst.open")}</Link>}
          {contracts.map((c) => <Link key={c.id} className="btn secondary" href={`/contract/${c.id}`}>📃 {t("ctr.doc", { n: c.number }).toLowerCase().replace(/^./, (x) => x.toUpperCase())}</Link>)}</span></div>
      <div className="balance-cards">
        <div className="card"><div className="muted small">{t("debts.billed")}</div><div className="total">{formatUZS(mine?.billedTiyin ?? 0)}</div></div>
        <div className="card"><div className="muted small">{t("debts.paid")}</div><div className="total">{formatUZS(mine?.paidTiyin ?? 0)}</div></div>
        <div className="card"><div className="muted small">{t("debts.remaining")}</div><div className={`total${(mine?.remainingTiyin ?? 0) > 0 ? " owed" : ""}`}>{formatUZS(mine?.remainingTiyin ?? 0)}</div></div>
      </div>
      {adv > 0 && <div className="alert ok adv-banner" role="status">{t("adv.customer", { sum: formatUZS(adv) })}</div>}
      <h2 style={{ marginTop: 20 }}>{t("debts.myOrders")}</h2>
      {open.length ? <OrdersTable rows={open} base="/workspace/orders" /> : <div className="card muted">{t("debts.empty")}</div>}
    </>
  );
}
