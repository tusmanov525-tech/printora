import PriceCalculator from "@/components/PriceCalculator";
import TariffEditor from "./TariffEditor";
import PaperTypesEditor from "./PaperTypesEditor";
import { listFormats, listPaperTypes } from "@/lib/services/paper";
import { getWarehouse } from "@/lib/services/warehouse";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getAdminTariff, getTariff } from "@/lib/services/pricing";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 14.11.2026: "Kitob narxi kalkulyatori" — calculator on today's prices, and the tariffs admin enters by hand. */
export default async function PricingPage() {
  const s = await requireInternal("prices.view");
  const ctx = { zone: "internal" as const, userId: s.userId };
  const tariff = await getTariff(ctx);
  const admin = await getAdminTariff(ctx);
  const papers = await listPaperTypes(ctx);
  const formats = await listFormats(ctx);
  // the calculator offers what customers can choose: active formats and paper types
  const calcPapers = papers.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name, perPageTiyin: p.surchargePerPageTiyin, isDefault: p.isDefault, formatId: p.formatId }));
  const calcFormats = formats.filter((f) => f.isActive).map((f) => ({ id: f.id, code: f.code, coverItemId: f.coverItemId, isDefault: f.isDefault }));
  const materials = hasPermission(s, "prices.manage") ? (await getWarehouse(ctx, "MATERIAL")).items.filter((i) => i.isActive).map((i) => ({ id: i.id, name: i.name, unit: i.unit })) : [];
  return (
    <>
      <div className="page-head"><div><h1>{t("calc.title")}</h1><div className="muted small">{t("calc.subtitle")}</div></div></div>
      <section className="card" style={{ marginBottom: 20 }}>
        <PriceCalculator items={tariff.items} rules={tariff.rules} papers={calcPapers} formats={calcFormats} />
      </section>
      <PaperTypesEditor papers={papers} formats={formats} covers={tariff.items.filter((i) => i.kind === "COVER").map((i) => ({ id: i.id, name: i.name, priceTiyin: i.priceTiyin }))} materials={materials} canManage={hasPermission(s, "prices.manage")} />
      <h2>{t("calc.tariffs")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("calc.tariffsHint")}</p>
      {hasPermission(s, "prices.manage")
        ? <TariffEditor items={admin.items} rules={admin.rules} today={admin.today} />
        : <div className="alert info">{t("common.denied")}</div>}
    </>
  );
}
