import Link from "next/link";
import { redirect } from "next/navigation";
import Brand from "@/components/Brand";
import { currentSession } from "@/lib/auth/server";
import { homeFor } from "@/lib/auth/session";
import { telegramConfigured } from "@/lib/services/telegram";
import { t } from "@/i18n";
import SignupForm from "./SignupForm";

export const dynamic = "force-dynamic";
/** 040 (PO 29.11.2026): «Ro‘yxatdan o‘tish» — a request PRINTORA approves («B variant»). */
export default async function SignupPage() {
  const s = await currentSession();
  if (s) redirect(homeFor(s));
  return (
    <div className="login-wrap">
      <div className="card login-card signup-card">
        <Brand />
        <h1 style={{ fontSize: 22, margin: "8px 0 4px" }}>{t("signup.title")}</h1>
        <p className="small muted" style={{ marginTop: 0 }}>{t("signup.hint")}</p>
        <SignupForm bot={telegramConfigured() ? process.env.TELEGRAM_BOT_USERNAME ?? null : null} />
        <p className="small" style={{ marginBottom: 0 }}>{t("signup.haveAccount")} <Link href="/login">{t("lp.signIn")}</Link></p>
      </div>
    </div>
  );
}
