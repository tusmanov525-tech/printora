import type { Ctx } from "@/lib/db";
import type { Sheet } from "@/lib/xlsx";
import { listOrders, paymentState, type OrderStatus } from "@/lib/services/orders";
import { listDebts } from "@/lib/services/payments";
import { dashboardStats } from "@/lib/services/stats";
import { formatDate } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { t } from "@/i18n";

/**
 * Excel exports for PRINTORA staff (PO 14.11.2026): orders, debts, reports. Amounts are numbers in so'm.
 * Staff only — the data comes from the same services as the pages, so the same access rules apply.
 */
const som = (tiyin: number) => tiyin / 100;
const staffOnly = (ctx: Ctx) => { if (ctx.zone !== "internal") throw new Error("exports are for PRINTORA staff only"); };
export const EXPORT_MAX_ORDERS = 5000;

export async function ordersSheets(ctx: Ctx, filter: { status?: OrderStatus; q?: string } = {}): Promise<Sheet[]> {
  staffOnly(ctx);
  let rows = await listOrders(ctx, { status: filter.status, limit: EXPORT_MAX_ORDERS });
  const q = (filter.q ?? "").trim().toLowerCase(); const digits = q.replace(/\D/g, "");
  if (q) rows = rows.filter((o) => o.code.toLowerCase().includes(q) || o.orgName.toLowerCase().includes(q) || (digits.length >= 3 && (o.orgPhone ?? "").includes(digits)));
  return [{
    name: "Buyurtmalar",
    header: ["Buyurtma №", "Sana", "Mijoz", "Telefon", "Kitob turi", "Nusxa", "Jami (so‘m)", "To‘langan (so‘m)", "Qoldiq (so‘m)", "To‘lov holati", "Holati", "Kim kiritdi"],
    rows: rows.map((o) => [
      o.code, formatDate(o.createdAt), o.orgName, o.orgPhone ? formatPhone(o.orgPhone) : "", o.lines, o.copies,
      som(o.totalTiyin), som(o.paidTiyin), som(o.remainingTiyin),
      paymentState(o) === "NONE" ? "" : t(`admin.orders.pay.${paymentState(o)}`), t(`orders.statusLabels.${o.status}`),
      o.placedVia === "PRINTORA" ? "PRINTORA" : "Mijoz o‘zi",
    ]),
  }];
}

export async function debtsSheets(ctx: Ctx): Promise<Sheet[]> {
  staffOnly(ctx);
  const rows = await listDebts(ctx, {});
  return [{
    name: "Qarzlar",
    header: ["Mijoz", "Prefiks", "Hisoblangan (so‘m)", "To‘langan (so‘m)", "Qarz (so‘m)", "To‘lanmagan buyurtmalar"],
    rows: rows.map((d) => [d.orgName, d.orderPrefix, som(d.billedTiyin), som(d.paidTiyin), som(d.remainingTiyin), d.openOrders]),
  }];
}

export async function reportsSheets(ctx: Ctx): Promise<Sheet[]> {
  staffOnly(ctx);
  const { kpis, daily, monthly, topBooks } = await dashboardStats(ctx, { days: 92, months: 12, top: 50 });
  const dmy = (ymd: string) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(0, 4)}`;
  const statuses: OrderStatus[] = ["NEW", "CONFIRMED", "PRINTING", "READY", "DELIVERED", "CANCELLED"];
  return [
    { name: "Kunlik savdo", header: ["Kun", "Buyurtmalar", "Sotuv (so‘m)"], rows: daily.map((d) => [dmy(d.day), d.orders, som(d.salesTiyin)]) },
    { name: "Oylik savdo", header: ["Oy", "Buyurtmalar", "Sotuv (so‘m)"], rows: monthly.map((d) => [`${d.day.slice(5, 7)}.${d.day.slice(0, 4)}`, d.orders, som(d.salesTiyin)]) },
    { name: "Kitoblar", header: ["Kitob", "Fan", "Daraja", "Nusxa", "Summa (so‘m)"], rows: topBooks.map((b) => [b.title, b.subject ?? "", b.level ?? "", b.copies, som(b.revenueTiyin)]) },
    { name: "Umumiy", header: ["Ko‘rsatkich", "Qiymat"], rows: [
      ["Jami buyurtmalar", kpis.total], ["Jami sotuv (so‘m)", som(kpis.salesTiyin)], ["To‘langan (so‘m)", som(kpis.paidTiyin)],
      ["Qarz (so‘m)", som(Math.max(0, kpis.salesTiyin - kpis.paidTiyin))], ["Faol mijozlar", kpis.customers],
      ...statuses.map((s): [string, number] => [`Holat: ${t(`orders.statusLabels.${s}`)}`, kpis.byStatus[s] ?? 0]),
    ] },
  ];
}
