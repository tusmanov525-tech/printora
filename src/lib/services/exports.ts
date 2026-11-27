import { getPayrollSheet, ALL_RATES } from "@/lib/services/payroll";
import type { Ctx } from "@/lib/db";
import type { Sheet } from "@/lib/xlsx";
import { listOrders, paymentState, type OrderStatus } from "@/lib/services/orders";
import { listDebts } from "@/lib/services/payments";
import { periodLabel, salesReport, type ReportRange } from "@/lib/services/salesReport";
import { financeReport, getFinance } from "@/lib/services/finance";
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

/** PO 14.11.2026: the report for the chosen interval and grouping (days / months / years). */
export async function reportsSheets(ctx: Ctx, range: ReportRange): Promise<Sheet[]> {
  staffOnly(ctx);
  const r = await salesReport(ctx, range, 200);
  const statuses: OrderStatus[] = ["NEW", "CONFIRMED", "PRINTING", "READY", "DELIVERED", "CANCELLED"];
  const col = range.group === "day" ? "Kun" : range.group === "month" ? "Oy" : "Yil";
  return [
    { name: "Savdo", header: [col, "Buyurtmalar", "Nusxa", "Sotuv (so‘m)"],
      rows: [...r.periods.map((p): (string | number)[] => [periodLabel(p.key), p.orders, p.copies, som(p.salesTiyin)]), ["JAMI", r.totals.orders, r.totals.copies, som(r.totals.salesTiyin)]] },
    { name: "Kitoblar", header: ["Kitob", "Fan", "Daraja", "Nusxa", "Summa (so‘m)"], rows: r.topBooks.map((b) => [b.title, b.subject ?? "", b.level ?? "", b.copies, som(b.revenueTiyin)]) },
    { name: "Umumiy", header: ["Ko‘rsatkich", "Qiymat"], rows: [
      ["Davr", `${periodLabel(range.from)} — ${periodLabel(range.to)}`],
      ["Buyurtmalar", r.totals.orders], ["Nusxa", r.totals.copies], ["Sotuv (so‘m)", som(r.totals.salesTiyin)], ["Shu davrda to‘langan (so‘m)", som(r.totals.paidTiyin)],
      ...statuses.map((x): [string, number] => [`Holat: ${t(`orders.statusLabels.${x}`)}`, r.byStatus[x] ?? 0]),
    ] },
  ];
}

/** PO 18.11.2026 (Moliya, 2nd step): income, expenses, profit for the interval + every record of that interval. */
/** PO 27.11.2026: «Ish haqi vedomosti» — the sheet and the work behind it */
export async function payrollSheets(ctx: Ctx, range: { from: string; to: string }): Promise<Sheet[]> {
  staffOnly(ctx);
  const d = await getPayrollSheet(ctx, range);
  const st = (k: string, b: Partial<Record<string, number>>) => som(b[k] ?? 0);
  const stages = ALL_RATES;
  return [
    { name: "Vedomost", header: ["Ism-familiya", "Lavozim", ...stages.map((s) => `${t(`pay.stage.${s}`)} (so‘m)`), "Hisoblangan (so‘m)", "Shu davrda to‘langan (so‘m)", "Hozir qarz (so‘m)", "Imzo"],
      rows: [...d.rows.map((r) => [r.name, r.position ?? "", ...stages.map((s) => st(s, r.byStage)), som(r.earnedTiyin), som(r.paidTiyin), som(r.owedTiyin), ""]),
        ["JAMI", "", ...stages.map((s) => st(s, d.totals.byStage)), som(d.totals.earnedTiyin), som(d.totals.paidTiyin), som(d.totals.owedTiyin), ""]] },
    { name: "Ishlar", header: ["Sana", "Xodim", "Jarayon", "Buyurtma", "Kitob", "Nusxa", "Bet", "Summa (so‘m)"],
      rows: d.work.map((w) => [formatDate(w.date), w.worker, t(`pay.stage.${w.stage}`), w.orderCode, w.title, w.copies, w.pages, som(w.amountTiyin)]) },
  ];
}

export async function financeSheets(ctx: Ctx, range: ReportRange): Promise<Sheet[]> {
  staffOnly(ctx);
  const r = await financeReport(ctx, range);
  const d = await getFinance(ctx, { from: range.from, to: range.to }, 20000);
  const col = range.group === "day" ? "Kun" : range.group === "month" ? "Oy" : "Yil";
  const acc = (c: string | null) => (c ? t(`fin.acc.${c}`) : "");
  const kind = { INCOME: "Kirim", EXPENSE: "Chiqim", TRANSFER: "O‘tkazma", OPENING: "Boshlang‘ich qoldiq" } as const;
  const records: (string | number)[][] = [
    ...d.payments.map((p) => [formatDate(p.date), "Kirim", "Mijoz to‘lovi", `${p.orderCode} · ${p.orgName}`, acc(p.account), "", som(p.amountTiyin), ""]),
    ...d.entries.map((e) => [formatDate(e.date), kind[e.kind], e.categoryName ?? "", e.note ?? "", acc(e.account), acc(e.toAccount),
      som(e.amountTiyin), e.voidedAt ? `Bekor qilingan: ${e.voidReason ?? ""}` : ""]),
  ].sort((a, b) => String(b[0]).split(".").reverse().join("").localeCompare(String(a[0]).split(".").reverse().join("")));
  return [
    { name: "Davrlar", header: [col, "Mijozlardan (so‘m)", "Boshqa kirim (so‘m)", "Jami kirim (so‘m)", "Chiqim (so‘m)", "Foyda (so‘m)"],
      rows: [...r.periods.map((p): (string | number)[] => [periodLabel(p.key), som(p.paymentsTiyin), som(p.otherIncomeTiyin), som(p.incomeTiyin), som(p.expenseTiyin), som(p.profitTiyin)]),
        ["JAMI", som(r.totals.paymentsTiyin), som(r.totals.otherIncomeTiyin), som(r.totals.incomeTiyin), som(r.totals.expenseTiyin), som(r.totals.profitTiyin)]] },
    { name: "Chiqim turlari", header: ["Turi", "Summa (so‘m)"], rows: r.expenseByCategory.map((c) => [c.name, som(c.tiyin)]) },
    { name: "Yozuvlar", header: ["Sana", "Nima", "Turi", "Izoh", "Kassa", "Qaysi kassaga", "Summa (so‘m)", "Holati"], rows: records },
    { name: "Kassalar", header: ["Kassa", "Hozirgi qoldiq (so‘m)"], rows: [...d.accounts.map((a) => [acc(a.code), som(a.balanceTiyin)]), ["Hammasi bo‘lib", som(d.accounts.reduce((s, a) => s + a.balanceTiyin, 0))]] },
  ];
}
