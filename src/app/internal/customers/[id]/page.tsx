import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import OrdersTable from "@/components/OrdersTable";
import { requireInternal } from "@/lib/auth/server";
import { getCustomer } from "@/lib/services/customers";
import { listOrders, pageOrders } from "@/lib/services/orders";
import Pager from "@/components/Pager";
import DiscountEditor from "./DiscountEditor";
import CreditEditor from "./CreditEditor";
import BrandEditor from "./BrandEditor";
import { brandInfo } from "@/lib/services/brands";
import AdvancePanel from "./AdvancePanel";
import ContractsPanel from "./ContractsPanel";
import { PayDisciplineCard } from "@/components/PayDiscipline";
import { payDiscipline } from "@/lib/services/payDiscipline";
import PayReminderToggle from "./PayReminderToggle";
import { isOptedOut } from "@/lib/services/payReminders";
import { contractPrefill, listContracts } from "@/lib/services/contracts";
import { advanceLeft, listAdvances } from "@/lib/services/advances";
import { todayYmd } from "@/lib/services/finance";
import { creditInfo } from "@/lib/services/creditLimit";
import { getOrgDiscount } from "@/lib/services/orders";
import { hasPermission } from "@/lib/auth/permissions";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** Presentation demo (PO 10.11.2026): customer profile with order history. */
export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const s = await requireInternal("customers.view");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const ctx = { zone: "internal" as const, userId: s.userId };
  const c = await getCustomer(ctx, id);
  if (!c) notFound();
  // review 27.11.2026: history 50 to a page; the debt counts every unpaid order, not only the newest
  const pg = await pageOrders(ctx, { orgId: id, page: Number((await searchParams).page) || 1 });
  const orders = pg.rows;
  const debt = (await listOrders(ctx, { orgId: id, onlyOpen: true, limit: 5000 })).reduce((a, o) => a + o.remainingTiyin, 0);
  const discount = await getOrgDiscount(ctx, id); // 044
  const brand = await brandInfo(ctx, id); // 063
  return (
    <>
      <p className="small back-link"><Link href="/internal/customers">← {t("admin.customers.back")}</Link></p>
      <div className="page-head">
        <div><h1>{c.name} {c.isTest && <span className="badge test">{t("books.test")}</span>}</h1><div className="muted small"><code className="prefix">{c.orderPrefix}</code> {t(`admin.customers.types.${c.orgType}`)} · {t("customers.created")}: {formatDate(c.createdAt)}</div></div>
        <span className="status-buttons"><Link className="btn secondary" href={`/statement/${id}`}>📄 {t("stmt.open")}</Link>
          <a className="btn secondary" href={`/pricelist?org=${id}`}>🏷️ {t("pl.open")}</a></span>
      </div>
      <section className="kpis kpis-4">
        <div className="kpi"><span className="kpi-label">{t("admin.customers.orders")}</span><span className="kpi-value">{c.orders}</span></div>
        <div className="kpi"><span className="kpi-label">{t("admin.customers.purchases")}</span><span className="kpi-value sm">{formatUZS(c.purchasesTiyin)}</span><span className="small muted">{t("admin.customers.purchasesHint")}</span></div>
        <div className="kpi"><span className="kpi-label">{t("admin.customers.debt")}</span><span className={`kpi-value sm${debt > 0 ? " owed" : ""}`}>{formatUZS(debt)}</span></div>
        <div className="kpi"><span className="kpi-label">{t("admin.customers.last")}</span><span className="kpi-value sm">{c.lastOrderAt ? formatDate(c.lastOrderAt) : "—"}</span></div>
      </section>
      <div className="split">
        <div>
          {brand && <BrandEditor orgId={id} info={brand} canEdit={hasPermission(s, "customers.register")} />}
          <DiscountEditor orgId={id} pct={discount} canEdit={hasPermission(s, "prices.manage")} />
          <AdvancePanel orgId={id} left={await advanceLeft(ctx, id)} rows={await listAdvances(ctx, id)} today={todayYmd()}
            canManage={hasPermission(s, "payments.manage")} canVoid={hasPermission(s, "payments.delete")} />
          {/* PO 04.12.2026: how the customer usually pays */}
          <PayDisciplineCard d={(await payDiscipline(ctx, [id], todayYmd())).get(id)!}>
            <PayReminderToggle orgId={id} off={await isOptedOut(ctx, id)} canEdit={hasPermission(s, "messages.manage")} />
          </PayDisciplineCard>
          {/* 070 (PO 02.12.2026): contracts */}
          <ContractsPanel orgId={id} rows={await listContracts(ctx, id, todayYmd())} today={todayYmd()}
            prefill={hasPermission(s, "customers.register") ? await contractPrefill(ctx, id) : null}
            canManage={hasPermission(s, "customers.register")} canEditText={hasPermission(s, "staff.manage")} />
          <CreditEditor orgId={id} info={await creditInfo(ctx, id)} canEdit={hasPermission(s, "prices.manage")} />
          <h2>{t("admin.customers.history")}</h2>
          <OrdersTable rows={orders} base="/internal/orders" showOrg />
          <Pager page={pg.page} pages={pg.pages} href={(n) => `/internal/customers/${id}${n > 1 ? `?page=${n}` : ""}`} />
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
