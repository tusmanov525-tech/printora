import Link from "next/link";
import PriceCalculator from "@/components/PriceCalculator";
import { requireWorkspace } from "@/lib/auth/server";
import { getTariff } from "@/lib/services/pricing";
import { listFormats, listPaperTypes } from "@/lib/services/paper";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 14.11.2026: customers estimate the price of their own book (services that have a price today). */
export default async function CustomerCalculatorPage() {
  const s = await requireWorkspace();
  const ctx = { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId };
  const { items, rules } = await getTariff(ctx);
  const papers = (await listPaperTypes(ctx)).filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name, perPageTiyin: p.surchargePerPageTiyin, isDefault: p.isDefault, formatId: p.formatId }));
  const formats = (await listFormats(ctx)).filter((f) => f.isActive).map((f) => ({ id: f.id, code: f.code, coverItemId: f.coverItemId, isDefault: f.isDefault }));
  return (
    <>
      <p className="small back-link"><Link href="/workspace">← {t("store.tabs.home")}</Link></p>
      <div className="page-head"><div><h1>{t("calc.title")}</h1><div className="muted small">{t("calc.customerHint")}</div></div></div>
      <section className="card"><PriceCalculator items={items.filter((i) => i.priceTiyin != null)} rules={rules} papers={papers} formats={formats} /></section>
    </>
  );
}
