import PriceCalculator from "@/components/PriceCalculator";
import TariffEditor from "./TariffEditor";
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
  return (
    <>
      <div className="page-head"><div><h1>{t("calc.title")}</h1><div className="muted small">{t("calc.subtitle")}</div></div></div>
      <section className="card" style={{ marginBottom: 20 }}>
        <PriceCalculator items={tariff.items} rules={tariff.rules} />
      </section>
      <h2>{t("calc.tariffs")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("calc.tariffsHint")}</p>
      {hasPermission(s, "prices.manage")
        ? <TariffEditor items={admin.items} rules={admin.rules} today={admin.today} />
        : <div className="alert info">{t("common.denied")}</div>}
    </>
  );
}
