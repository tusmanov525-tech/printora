import Link from "next/link";
import StoreTabs from "@/components/StoreTabs";
import LogoutButton from "@/components/LogoutButton";
import { requireWorkspace } from "@/lib/auth/server";
import { localTestMode } from "@/lib/testMode";
import { t } from "@/i18n";
import AcceptContract from "@/components/AcceptContract";
import { pendingContract } from "@/lib/services/contracts";
import { todayYmd } from "@/lib/services/finance";
import { formatDate } from "@/lib/date";

export const dynamic = "force-dynamic";
/** Presentation demo (PO 10.11.2026): mobile-first customer store layout. */
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const s = await requireWorkspace();
  const org = s.memberships.find((m) => m.orgId === s.activeOrgId)!;
  // 071 (PO 04.12.2026): a contract PRINTORA made must be accepted before working on
  const pending = await pendingContract({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId }, s.activeOrgId, todayYmd());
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
      <main className="store-page">{pending ? (
        <section className="card ctr-gate">
          <h1>📄 {t("ctr.gateTitle")}</h1>
          <p>{t("ctr.gateText", { n: pending.number, d: formatDate(pending.signedOn) })}</p>
          <Link className="btn secondary" href={`/contract/${pending.id}`}>{t("ctr.gateRead")}</Link>
          <AcceptContract id={pending.id} />
          <p className="small muted">{t("ctr.gateBot")}</p>
        </section>
      ) : children}</main>
    </div>
  );
}
