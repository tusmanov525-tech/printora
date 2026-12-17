import { notFound } from "next/navigation";
import { z } from "zod";
import OrderDetail from "@/components/OrderDetail";
import PaymentsPanel from "@/components/PaymentsPanel";
import ReceiptConfirm from "@/components/ReceiptConfirm";
import ReorderButton from "@/components/ReorderButton";
import ComplaintBox from "@/components/ComplaintBox";
import { listComplaints } from "@/lib/services/complaints";
import { listCatalog } from "@/lib/services/books";
import { requireWorkspace } from "@/lib/auth/server";
import { getOrder } from "@/lib/services/orders";
import { listPayments, orderBalance } from "@/lib/services/payments";
import { getFeedback } from "@/lib/services/feedback";
import FeedbackBox from "@/components/FeedbackBox";
import FilesPanel from "@/components/FilesPanel";
import { listOrderFiles, OPEN_FOR_FILES } from "@/lib/services/files";
import { filesDir, maxFileBytes } from "@/lib/fileStore";

export const dynamic = "force-dynamic";
export default async function MyOrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; reorder?: string }> }) {
  const s = await requireWorkspace();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const ctx = { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId };
  const order = await getOrder(ctx, id); // RLS: other tenants' orders return null
  if (!order) notFound();
  const payments = await listPayments(ctx, id); // customer cabinet (D-41): read-only, no staff names
  const balance = orderBalance(order.status, order.totalTiyin, payments);
  // PO 14.11.2026: repeat order — only books this customer can order today
  const availableIds = (await listCatalog(ctx, {})).books.map((b) => b.id);
  const created = (await searchParams).created === "1";
  const autoReorder = (await searchParams).reorder === "1"; // 053: from the term reminder
  const fb = order.status === "DELIVERED" ? await getFeedback(ctx, id) : null; // 043
  return (
    <OrderDetail order={order} back="/workspace/orders" created={created}
      headExtra={created ? undefined : <ReorderButton auto={autoReorder} orgId={s.activeOrgId} code={order.code} availableIds={availableIds}
        items={order.items.map((i) => ({ bookId: i.bookId, quantity: i.quantity }))} />}
      actions={order.status === "READY" ? <ReceiptConfirm orderId={order.id} defaultName={order.delivery?.name ?? s.fullName} />
        : order.status === "DELIVERED" ? <>
            <FeedbackBox orderId={order.id} rating={fb?.rating ?? null} comment={fb?.comment ?? null} />
            {/* 056 (PO 30.11.2026) */}
            <ComplaintBox orderId={order.id} endpoint="/api/v1/workspace/complaints" rows={await listComplaints(ctx, { orderId: order.id })}
              books={order.items.map((i) => ({ bookId: i.bookId, title: i.title.replace(/\s*\(TEST\)$/, ""), qty: i.quantity }))} />
          </> : undefined}
      // 074 (PO 17.12.2026): the customer uploads and downloads the print PDF of its own order
      files={<FilesPanel files={await listOrderFiles(ctx, id)} enabled={!!filesDir()} maxMb={maxFileBytes() / 1048576} canDelete={false}
        uploadUrl={OPEN_FOR_FILES.includes(order.status) ? `/api/v1/workspace/orders/${order.id}/files` : null}
        closed={!OPEN_FOR_FILES.includes(order.status)} printing={order.status === "PRINTING"} />}
      payments={<PaymentsPanel orderId={order.id} status={order.status} totalTiyin={order.totalTiyin} {...balance} payments={payments} canManage={false} />} />
  );
}
