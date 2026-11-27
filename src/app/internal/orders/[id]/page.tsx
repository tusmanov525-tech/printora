import { notFound } from "next/navigation";
import { z } from "zod";
import OrderDetail from "@/components/OrderDetail";
import OrderStatusActions from "@/components/OrderStatusActions";
import PaymentsPanel from "@/components/PaymentsPanel";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import DeliveryEditor from "@/components/DeliveryEditor";
import { DELIVERY_FINAL, getOrder, STATUS_FLOW } from "@/lib/services/orders";
import { listPayments, orderBalance } from "@/lib/services/payments";
import { orderPaper } from "@/lib/services/paperOut";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
export default async function InternalOrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const s = await requireInternal("orders.view");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const ctx = { zone: "internal" as const, userId: s.userId };
  const order = await getOrder(ctx, id);
  if (!order) notFound();
  const payments = await listPayments(ctx, id);
  const balance = orderBalance(order.status, order.totalTiyin, payments);
  const paper = await orderPaper(ctx, id); // 029: paper taken from the warehouse when printing started
  const fq = (x: number) => x.toLocaleString("ru-RU", { maximumFractionDigits: 3 }).replace(/\u00a0/g, " ");
  const paperBox = paper.length > 0 && (
    <div className="paper-out">
      <h3>{t("paperOut.title")}</h3>
      {paper.map((p, k) => (
        <div key={k} className={`small${p.voided ? " muted" : ""}`}>
          <strong>{p.itemName}</strong>: {p.sheets} {t("paperOut.sheets")} = {fq(p.needed)} {p.unit}
          {p.taken < p.needed ? <span className="owed"> · {t("paperOut.taken", { n: fq(p.taken), unit: p.unit })} · {t("paperOut.missing", { n: fq(p.needed - p.taken), unit: p.unit })}</span>
            : <span className="ok-text"> · {t("paperOut.done")}</span>}
          {p.voided && <span> · {t("fin.voided")}</span>}
        </div>
      ))}
    </div>
  );
  const actions = (hasPermission(s, "orders.manage") || paperBox) ? <>
    {hasPermission(s, "orders.manage") && <OrderStatusActions key={order.status} orderId={order.id} status={order.status} next={STATUS_FLOW[order.status].filter((x) => x !== "CANCELLED" || hasPermission(s, "orders.delete"))} />}
    {paperBox}
  </> : undefined;
  return (
    <OrderDetail order={order} back="/internal/orders" created={(await searchParams).created === "1"} showOrg actions={actions}
      deliveryEditor={<DeliveryEditor key={order.updatedAt.toString()} orderId={order.id} delivery={order.delivery}
        canEdit={hasPermission(s, "orders.manage") && !DELIVERY_FINAL.includes(order.status)} />}
      payments={<PaymentsPanel orderId={order.id} status={order.status} totalTiyin={order.totalTiyin} {...balance} payments={payments}
        canManage={hasPermission(s, "payments.manage")} canVoid={hasPermission(s, "payments.delete")} />} />
  );
}
