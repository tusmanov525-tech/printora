import { notFound } from "next/navigation";
import { z } from "zod";
import OrderDetail from "@/components/OrderDetail";
import OrderStatusActions from "@/components/OrderStatusActions";
import PaymentsPanel from "@/components/PaymentsPanel";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import DeliveryEditor from "@/components/DeliveryEditor";
import { DELIVERY_FINAL, getOrder, STATUS_FLOW, unverifiedDeliveryAllowed } from "@/lib/services/orders";
import { listPayments, orderBalance } from "@/lib/services/payments";

export const dynamic = "force-dynamic";
export default async function InternalOrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const s = await requireInternal();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const ctx = { zone: "internal" as const, userId: s.userId };
  const order = await getOrder(ctx, id);
  if (!order) notFound();
  const payments = await listPayments(ctx, id);
  const balance = orderBalance(order.status, order.totalTiyin, payments);
  const actions = hasPermission(s.internalRole, "orders.manage")
    ? <OrderStatusActions key={order.status} orderId={order.id} status={order.status} next={STATUS_FLOW[order.status]} deliveryAllowed={unverifiedDeliveryAllowed()} />
    : undefined;
  return (
    <OrderDetail order={order} back="/internal/orders" created={(await searchParams).created === "1"} showOrg actions={actions}
      deliveryEditor={<DeliveryEditor key={order.updatedAt.toString()} orderId={order.id} delivery={order.delivery}
        canEdit={hasPermission(s.internalRole, "orders.manage") && !DELIVERY_FINAL.includes(order.status)} />}
      payments={<PaymentsPanel orderId={order.id} status={order.status} totalTiyin={order.totalTiyin} {...balance} payments={payments}
        canManage={hasPermission(s.internalRole, "payments.manage")} />} />
  );
}
