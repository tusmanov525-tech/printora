import Link from "next/link";
import StoreTabs from "@/components/StoreTabs";
import LogoutButton from "@/components/LogoutButton";
import { requireWorkspace } from "@/lib/auth/server";
import { localTestMode } from "@/lib/testMode";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** Presentation demo (PO 10.11.2026): mobile-first customer store layout. */
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const s = await requireWorkspace();
  const org = s.memberships.find((m) => m.orgId === s.activeOrgId)!;
  return (
    <div className="store">
      <header className="store-top">
        <div className="store-top-inner">
          <Link href="/workspace" className="store-logo"><img src="/brand/printora-logo-color.svg" alt={t("app.name")} width={109} height={36} /></Link>
          <div className="store-org"><strong>{org.orgName}</strong><span>{s.fullName}</span></div>
          {localTestMode() && <span className="pill demo">DEMO</span>}
          <LogoutButton />
        </div>
        <StoreTabs orgId={s.activeOrgId} />
      </header>
      <main className="store-page">{children}</main>
    </div>
  );
}
