import Link from "next/link";
import Icon from "@/components/Icon";
import { t } from "@/i18n";

export type FinTab = "cash" | "income" | "expense" | "report" | "types" | "budget" | "recurring";
/** PO 18.11.2026: the four buttons of «Moliya». The chosen dates go along to the next tab. */
export default function FinanceTabs({ tab, from, to }: { tab: FinTab; from: string; to: string }) {
  const href = (x: FinTab) => `/internal/finance?${new URLSearchParams({ ...(x === "cash" ? {} : { tab: x }), from, to })}`;
  const b = (x: FinTab, label: string, icon: React.ReactNode, extra = "") => (
    <Link role="tab" aria-selected={tab === x} className={`tab-btn${extra}${tab === x ? " active" : ""}`} href={href(x)}>{icon}{label}</Link>
  );
  return (
    <div className="staff-tabs" role="tablist">
      {b("cash", t("fin.tabCash"), <Icon name="wallet" size={18} />)}
      {b("income", t("fin.tabIncome"), <Icon name="plus" size={18} />)}
      {b("expense", t("fin.tabExpense"), <span aria-hidden>−</span>, " accent")}
      {b("report", t("fin.tabReport"), <Icon name="chart" size={18} />)}
      {b("budget", t("budget.tab"), <span aria-hidden>🎯</span>)}
      {b("recurring", t("rec.tab"), <span aria-hidden>🔁</span>)}
      {b("types", t("fin.tabTypes"), <Icon name="grid" size={18} />)}
    </div>
  );
}
