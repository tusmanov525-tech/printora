import Link from "next/link";
import Icon from "@/components/Icon";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

export type WhTab = "materials" | "books" | "debts" | "check";
/** PO 18.11.2026: the buttons of «Ombor»; red counters = items running low, the debt total on «Mahsulotdan qarzlar». */
export default function WarehouseTabs({ tab, low, debtTiyin }: { tab: WhTab; low: { MATERIAL: number; BOOK: number }; debtTiyin: number }) {
  const b = (x: WhTab, href: string, label: string, icon: string, badge: React.ReactNode, extra = "") => (
    <Link role="tab" aria-selected={tab === x} className={`tab-btn${extra}${tab === x ? " active" : ""}`} href={href}><Icon name={icon} size={18} />{label}{badge}</Link>
  );
  return (
    <div className="staff-tabs" role="tablist">
      {b("materials", "/internal/warehouse", t("wh.tabMaterials"), "box", low.MATERIAL > 0 && <span className="tab-count low">{low.MATERIAL}</span>)}
      {b("books", "/internal/warehouse?tab=books", t("wh.tabBooks"), "book", low.BOOK > 0 && <span className="tab-count low">{low.BOOK}</span>)}
      {b("debts", "/internal/warehouse?tab=debts", t("wh.tabDebts"), "wallet", debtTiyin > 0 && <span className="tab-count low">{formatUZS(debtTiyin)}</span>, " accent")}
      {b("check", "/internal/warehouse?tab=check", t("check.tab"), "chart", null)}
    </div>
  );
}
