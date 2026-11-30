import Link from "next/link";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { listPurchaseOrders, purchaseText } from "@/lib/services/purchaseOrders";
import { getSupplierDebts } from "@/lib/services/warehouse";
import { todayYmd } from "@/lib/services/finance";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { COMPANY } from "@/config/company";
import { telegramConfigured } from "@/lib/services/telegram";
import { t } from "@/i18n";
import { OrderTools, ReceiveLine } from "./Receive";

export const dynamic = "force-dynamic";
const num = (x: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(x).replace(/\u00a0/g, " ");
/** 058 (PO 30.11.2026): «Kutilayotgan kirimlar» — orders to suppliers, what came, what is still coming. */
export default async function PurchaseOrdersPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const s = await requireInternal("warehouse.view");
  const ctx = { zone: "internal" as const, userId: s.userId };
  const all = (await searchParams).all === "1";
  const pos = await listPurchaseOrders(ctx, !all);
  const canManage = hasPermission(s, "warehouse.manage");
  const canFinance = hasPermission(s, "finance.manage");
  const categories = canManage ? (await getSupplierDebts(ctx)).expenseCategories : [];
  const today = todayYmd();
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="box" size={26} />{t("po.title")}</h1><div className="muted small">{t("po.subtitle")}</div></div>
        <Link className="btn secondary" href="/internal/purchase-plan">{t("plan.nav")}</Link></div>
      <div className="staff-tabs" role="tablist">
        <Link role="tab" aria-selected={!all} className={`tab-btn${!all ? " active" : ""}`} href="/internal/purchase-orders">{t("po.tabOpen")}</Link>
        <Link role="tab" aria-selected={all} className={`tab-btn${all ? " active" : ""}`} href="/internal/purchase-orders?all=1">{t("po.tabAll")}</Link>
      </div>
      {pos.length === 0 ? <div className="card muted">{t("po.none")}</div> : pos.map((p) => (
        <article key={p.id} className={`card po-card${p.late ? " late" : ""} ${p.status.toLowerCase()}`}>
          <div className="po-head">
            <div><strong>№{p.id} · {p.supplierName}</strong>{p.supplierPhone && <span className="small muted"> · {p.supplierPhone}</span>}
              <div className="small muted">{formatDate(p.createdAt.slice(0, 10))}{p.expectedOn ? ` · ${t("po.expectedOn", { d: formatDate(p.expectedOn) })}` : ""}
                {p.late && <span className="owed"> · {t("po.late")}</span>}{p.note ? ` · ${p.note}` : ""}
                {p.supplierLinked && <span className="ok-text"> · 📨 {t("po.tgOn")}</span>}</div></div>
            <span className="small"><strong>{t(`po.status.${p.status}`)}</strong> · ≈ {formatUZS(p.totalTiyin)}</span>
          </div>
          <ul className="po-items">{p.lines.map((l) => {
            const left = Math.max(0, Math.round((l.qty - l.received) * 1000) / 1000);
            return (
              <li key={l.id}><span><strong>{l.name}</strong> — {num(l.qty)} {l.unit} × {formatUZS(l.priceTiyin)}
                <span className={`small ${left === 0 ? "ok-text" : "muted"}`}> · {left === 0 ? t("po.allCame") : t("po.came", { r: num(l.received), left: num(left), unit: l.unit })}</span></span>
                {canManage && p.status === "OPEN" && left > 0 && <ReceiveLine lineId={l.id} left={left} unit={l.unit} today={today} canFinance={canFinance} categories={categories} />}</li>
            );
          })}</ul>
          {p.status === "CANCELLED" && p.cancelReason && <div className="small muted">{t("po.cancelled", { r: p.cancelReason })}</div>}
          {canManage && p.status === "OPEN" && <OrderTools id={p.id} text={purchaseText(p, COMPANY.legalName || "PRINTORA")} supplierId={p.supplierId} linked={p.supplierLinked} sentAt={p.sentAt} tg={telegramConfigured()} />}
        </article>
      ))}
      <p className="small muted">{t("po.rule")}</p>
    </>
  );
}
