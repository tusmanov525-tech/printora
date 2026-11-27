import Link from "next/link";
import { t } from "@/i18n";

/** Review 27.11.2026: an Uzbek page for a wrong address (instead of the framework's English one). */
export default function NotFound() {
  return (
    <main className="err-page">
      <img src="/brand/printora-logo-color.svg" alt={t("app.name")} width={140} height={46} />
      <h1>{t("errors.notFoundTitle")}</h1>
      <p className="muted">{t("errors.notFoundText")}</p>
      <Link className="btn" href="/">{t("errors.home")}</Link>
    </main>
  );
}
