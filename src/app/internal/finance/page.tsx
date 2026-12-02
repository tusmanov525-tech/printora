import FinancePanel from "./FinancePanel";
import FinanceTabs from "./FinanceTabs";
import FinanceReportView from "./FinanceReportView";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { financeRange, financeReport, getFinance, todayYmd } from "@/lib/services/finance";
import { staffWithOwed } from "@/lib/services/payroll";
import { normalizeRange } from "@/lib/services/salesReport";
import { t } from "@/i18n";
import CashCountBox from "./CashCountBox";
import BudgetView from "./BudgetView";
import { getBudget, monthParam } from "@/lib/services/budget";
import { monthName } from "@/lib/services/salesReport";
import { listCashCounts } from "@/lib/services/cashCount";
import RecurringView from "./RecurringView";
import { listRecurring, recurringCategories } from "@/lib/services/recurring";

export const dynamic = "force-dynamic";
/** PO 18.11.2026 (022): «Moliya» — Kassa, Kirim, Chiqim, Hisobot. */
export default async function FinancePage({ searchParams }: { searchParams: Promise<{ tab?: string; from?: string; to?: string; group?: string; month?: string }> }) {
  const s = await requireInternal("finance.view");
  const sp = await searchParams;
  const ctx = { zone: "internal" as const, userId: s.userId };
  const head = <div className="page-head"><h1 className="staff-h1"><Icon name="wallet" size={26} />{t("fin.title")}</h1></div>;
  if (sp.tab === "report") {
    const r = await financeReport(ctx, normalizeRange(sp));
    return <>{head}<FinanceTabs tab="report" from={r.range.from} to={r.range.to} /><FinanceReportView r={r} today={todayYmd()} /></>;
  }
  // 065 (PO 02.12.2026): «Xarajat rejasi»
  if (sp.tab === "budget") {
    const today = todayYmd();
    const month = monthParam(sp.month, today);
    const months = [0, 1, 2].map((k) => { const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - k, 1)); const key = d.toISOString().slice(0, 7);
      return { key, label: `${monthName(Number(key.slice(5, 7)))} ${key.slice(0, 4)}` }; });
    const r = financeRange(sp);
    return <>{head}<FinanceTabs tab="budget" from={r.from} to={r.to} /><BudgetView b={await getBudget(ctx, month, today)} canManage={hasPermission(s, "finance.manage")} months={months} /></>;
  }
  // 066 (PO 02.12.2026): «Doimiy xarajatlar»
  if (sp.tab === "recurring") {
    const today = todayYmd();
    const r = financeRange(sp);
    const canManage = hasPermission(s, "finance.manage");
    return <>{head}<FinanceTabs tab="recurring" from={r.from} to={r.to} /><RecurringView items={await listRecurring(ctx, today)} categories={canManage ? await recurringCategories(ctx) : []} canManage={canManage} today={today} /></>;
  }
  const tab = sp.tab === "income" || sp.tab === "expense" || sp.tab === "types" ? sp.tab : "cash";
  const data = await getFinance(ctx, financeRange(sp));
  // PO 27.11.2026: «Ish haqi» in Chiqim asks whom it was paid to — staff with what is owed to each
  const canPay = hasPermission(s, "finance.manage") && hasPermission(s, "payroll.manage");
  const staff = tab === "expense" && hasPermission(s, "finance.manage") ? await staffWithOwed(ctx) : [];
  // 046 (PO 30.11.2026): «Kassani yopish» — expected = the «Naqd pul» balance now
  const cashExtra = tab === "cash"
    ? <CashCountBox expected={data.accounts.find((a) => a.code === "CASH")?.balanceTiyin ?? 0} counts={await listCashCounts(ctx)} canManage={hasPermission(s, "finance.manage")} today={todayYmd()} />
    : undefined;
  return <>{head}<FinancePanel cashExtra={cashExtra} data={data} tab={tab} canManage={hasPermission(s, "finance.manage")} canDelete={hasPermission(s, "finance.delete")} today={todayYmd()} staff={staff} canPay={canPay} /></>;
}
