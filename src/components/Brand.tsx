import { t } from "@/i18n";
/** Logo: brand/printora-logo-color.svg (PO decision 2026-11-09, item 3). Full logo ≥ 120 px wide (brand README). */
export default function Brand({ sub }: { sub?: string }) {
  return (
    <div className="brand">
      <img className="brand-logo" src="/brand/printora-logo-color.svg" alt={t("app.name")} width={121} height={40} />
      <small className="brand-sub">{sub ?? t("app.tagline")}</small>
    </div>
  );
}
