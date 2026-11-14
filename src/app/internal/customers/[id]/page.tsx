import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import OrdersTable from "@/components/OrdersTable";
import { requireInternal } from "@/lib/auth/server";
import { getCustomer } from "@/lib/services/customers";
import { listOrders } from "@/lib/services/orders";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** Presentation demo (PO 10.11.2026): customer profile with order history. */
export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireInternal("customers.view");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const ctx = { zone: "internal" as const, userId: s.userId };
  const c = await getCustomer(ctx, id);
  if (!c) notFound();
  const orders = await listOrders(ctx, { orgId: id });
  const debt = orders.reduce((a, o) => a + o.remainingTiyin, 0);
  return (
    <>
      <p className="small back-link"><Link href="/internal/customers">← {t("admin.customers.back")}</Link></p>
      <div className="page-head">
        <div><h1>{c.name} {c.isTest && <span className="badge test">{t("books.test")}</span>}</h1><div className="muted small"><code className="prefix">{c.orderPrefix}</code> {t(`admin.customers.types.${c.orgType}`)} · {t("customers.created")}: {formatDate(c.createdAt)}</div></div>
      </div>
      <section className="kpis kpis-4">
        <div className="kpi"><span className="kpi-label">{t("admin.customers.orders")}</span><span className="kpi-value">{c.orders}</span></div>
        <div className="kpi"><span className="kpi-label">{t("admin.customers.purchases")}</span><span className="kpi-value sm">{formatUZS(c.purchasesTiyin)}</span><span className="small muted">{t("admin.customers.purchasesHint")}</span></div>
        <div className="kpi"><span className="kpi-label">{t("admin.customers.debt")}</span><span className={`kpi-value sm${debt > 0 ? " owed" : ""}`}>{formatUZS(debt)}</span></div>
        <div className="kpi"><span className="kpi-label">{t("admin.customers.last")}</span><span className="kpi-value sm">{c.lastOrderAt ? formatDate(c.lastOrderAt) : "—"}</span></div>
      </section>
      <div className="split">
        <div>
          <h2>{t("admin.customers.history")}</h2>
          <OrdersTable rows={orders} base="/internal/orders" showOrg />
        </div>
        <div className="card">
          <h2>{t("admin.customers.profile")}</h2>
          <dl className="kv">
            <dt>{t("admin.customers.phone")}</dt><dd>{c.phone ? <a href={`tel:${c.phone}`}>{formatPhone(c.phone)}</a> : "—"}</dd>
            <dt>{t("customers.fields.address")}</dt><dd>{c.address ?? "—"}</dd>
            <dt>{t("customers.owners")}</dt><dd>{c.owners || "—"}</dd>
            <dt>{t("admin.customers.type")}</dt><dd>{t(`admin.customers.types.${c.orgType}`)}</dd>
          </dl>
        </div>
      </div>
    </>
  );
}
