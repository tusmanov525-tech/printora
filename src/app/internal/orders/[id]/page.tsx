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
import { orderProfits } from "@/lib/services/bookCost";
import DueEditor from "@/components/DueEditor";
import { getFeedback } from "@/lib/services/feedback";
import { todayYmd } from "@/lib/services/finance";
import { formatUZS } from "@/lib/money";
import Link from "next/link";
import DispatchForm from "@/components/DispatchForm";
import DefectButton from "@/components/DefectButton";
import DefectList from "@/components/DefectList";
import { orderDefects } from "@/lib/services/defects";
import { creditInfo } from "@/lib/services/creditLimit";
import { PayBadge } from "@/components/PayDiscipline";
import { payDiscipline } from "@/lib/services/payDiscipline";
import { deliveryStaff } from "@/lib/services/delivery";
import { t } from "@/i18n";
import FilesPanel from "@/components/FilesPanel";
import { listOrderFiles, OPEN_FOR_FILES } from "@/lib/services/files";
import { filesDir, maxFileBytes } from "@/lib/fileStore";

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
  // PO 29.11.2026: the order's net profit — sales − materials − production pay (those who see reports)
  const pr = hasPermission(s, "reports.view") ? (await orderProfits(ctx, [id])).get(id) ?? null : null;
  const profitBox = pr && pr.salesTiyin > 0 && (
    <div className="profit-box">
      <h3>{t("profit.title")}</h3>
      <div className="profit-eq">
        <span>{t("profit.sales")} <strong>{formatUZS(pr.salesTiyin)}</strong></span>
        <span>− {t("profit.materials")} <strong>{formatUZS(pr.materialsTiyin)}</strong></span>
        <span>− {t("profit.pay")} <strong>{formatUZS(pr.payTiyin)}</strong></span>
        {pr.defectsTiyin > 0 && <span>− {t("defect.inProfit")} <strong>{formatUZS(pr.defectsTiyin)}</strong></span>}
        <span className={pr.profitTiyin < 0 ? "owed" : "ok-text"}>= {t("profit.profit")} <strong>{formatUZS(pr.profitTiyin)}</strong>{pr.marginPct != null && ` (${pr.marginPct}%)`}</span>
      </div>
      {!pr.complete && <p className="small warn-text" style={{ margin: "6px 0 0" }}>{t("profit.incomplete")} <Link href="/internal/books">{t("profit.toBooks")}</Link></p>}
      {pr.payTiyin === 0 && <p className="small muted" style={{ margin: "4px 0 0" }}>{t("profit.noPay")}</p>}
    </div>
  );
  // 043: the customer's rating and comment
  const fb = order.status === "DELIVERED" ? await getFeedback(ctx, id) : null;
  const fbBox = fb && (
    <div className="feedback-view">
      <h3>{t("feedback.title")}</h3>
      <div><span className={`stars-static r${fb.rating}`}>{"★".repeat(fb.rating)}{"☆".repeat(5 - fb.rating)}</span> <span className="small muted">{t(`feedback.word.${fb.rating}`)} · {t(`feedback.via.${fb.via}`)}</span></div>
      {fb.comment && <p className="note-text" style={{ margin: "6px 0 0" }}>«{fb.comment}»</p>}
    </div>
  );
  // 047 (PO 30.11.2026): before confirming — would the customer's debt go above their limit?
  const credit = order.status === "NEW" ? await creditInfo(ctx, order.orgId) : null;
  const over = credit && credit.limitTiyin != null && credit.debtTiyin + order.totalTiyin > credit.limitTiyin;
  const creditBox = credit && credit.limitTiyin != null && (
    <div className={`credit-box${over ? " over" : ""}`}>
      <strong>{over ? "⚠️ " + t("credit.overTitle") : "✓ " + t("credit.okTitle")}</strong>
      <div className="small">{t("credit.line", { limit: formatUZS(credit.limitTiyin), debt: formatUZS(credit.debtTiyin), order: formatUZS(order.totalTiyin) })}</div>
    </div>
  );
  // PO 04.12.2026: before confirming — how this customer usually pays; a warning when it is often late
  const pay = order.status === "NEW" ? (await payDiscipline(ctx, [order.orgId], todayYmd())).get(order.orgId) : undefined;
  const payBox = pay && (
    <div className={`credit-box${pay.grade === "OFTEN" ? " over" : ""}`}>
      <strong>{pay.grade === "OFTEN" ? "⚠️ " + t("payd.warnTitle") : t("payd.title")}: </strong><PayBadge d={pay} />
      {pay.grade === "OFTEN" && <div className="small">{t("payd.late", { n: pay.lateCount, max: pay.maxLateDays })}{order.payTerm === "CREDIT" ? " · " + t("payd.warnCredit") : ""}</div>}
      {pay.overdueNow > 0 && <div className="small">{t("payd.overdue", { n: pay.overdueNow, sum: formatUZS(pay.overdueTiyin) })}</div>}
    </div>
  );
  // 051: spoiled copies
  const defects = await orderDefects(ctx, id);
  const canDefect = (hasPermission(s, "production.manage") || hasPermission(s, "orders.manage")) && ["PRINTING", "READY", "DELIVERED"].includes(order.status);
  const defectBox = (defects.length > 0 || canDefect) && (
    <div className="defect-order">
      <DefectList rows={defects} canVoid={hasPermission(s, "orders.delete")} />
      {canDefect && <DefectButton orderId={order.id} books={order.items.map((i) => ({ bookId: i.bookId, title: i.title.replace(/\s*\(TEST\)$/, "") }))} />}
    </div>
  );
  const actions = (hasPermission(s, "orders.manage") || paperBox || profitBox || fbBox || defectBox) ? <>
    {creditBox}
    {payBox}
    {hasPermission(s, "orders.manage") && <OrderStatusActions key={order.status} orderId={order.id} status={order.status} next={STATUS_FLOW[order.status].filter((x) => x !== "CANCELLED" || hasPermission(s, "orders.delete"))} />}
    {paperBox}
    {defectBox}
    {profitBox}
    {fbBox}
  </> : undefined;
  return (
    <OrderDetail order={order} back="/internal/orders" created={(await searchParams).created === "1"} showOrg actions={actions}
      dispatchTools={hasPermission(s, "orders.manage") && !DELIVERY_FINAL.includes(order.status)
        ? <DispatchForm orderId={order.id} method={order.deliveryMethod} status={order.status} sent={!!order.dispatch} staff={order.status === "READY" ? await deliveryStaff(ctx) : []} /> : undefined}
      dueEditor={hasPermission(s, "orders.manage") && !DELIVERY_FINAL.includes(order.status) ? <DueEditor orderId={order.id} due={order.dueDate} today={todayYmd()} /> : undefined}
      deliveryEditor={<DeliveryEditor key={order.updatedAt.toString()} orderId={order.id} delivery={order.delivery}
        canEdit={hasPermission(s, "orders.manage") && !DELIVERY_FINAL.includes(order.status)} />}
      // 074 (PO 17.12.2026): the order's PDF files — PRINTORA downloads them and deletes them from the server
      files={<FilesPanel files={await listOrderFiles(ctx, id)} enabled={!!filesDir()} maxMb={maxFileBytes() / 1048576}
        canDelete={hasPermission(s, "orders.delete")}
        uploadUrl={hasPermission(s, "orders.manage") && OPEN_FOR_FILES.includes(order.status) ? `/api/v1/internal/orders/${order.id}/files` : null}
        closed={!OPEN_FOR_FILES.includes(order.status)} printing={order.status === "PRINTING"} />}
      payments={<PaymentsPanel orderId={order.id} status={order.status} totalTiyin={order.totalTiyin} {...balance} payments={payments}
        canManage={hasPermission(s, "payments.manage")} canVoid={hasPermission(s, "payments.delete")} />} />
  );
}
