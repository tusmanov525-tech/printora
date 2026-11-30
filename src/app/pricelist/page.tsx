import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import PrintButton from "@/app/invoice/[id]/PrintButton";
import { currentSession } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { priceList } from "@/lib/services/priceList";
import { publicSite } from "@/lib/services/landing";
import { withContext } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { COMPANY } from "@/config/company";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
export const metadata = { title: "Prays-list — PRINTORA" };

/** PO 30.11.2026: «Prays-list» — the price list to print or save as PDF; with a customer chosen, its own prices. */
export default async function PriceListPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const s = await currentSession();
  if (!s) redirect("/login");
  const internal = !!s.internalRole;
  if (internal && !hasPermission(s, "books.view") && !hasPermission(s, "prices.view")) redirect("/internal/noaccess");
  const ctx = internal ? { zone: "internal" as const, userId: s.userId } : s.activeOrgId ? { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId } : null;
  if (!ctx) redirect("/login");
  const asked = (await searchParams).org;
  const orgId = internal ? (asked && z.string().uuid().safeParse(asked).success ? asked : null) : s.activeOrgId!;
  const pl = await priceList(ctx, orgId);
  if (orgId && !pl.org) notFound();
  const orgs = internal ? await withContext(ctx, async (db) => (await db.query("select id, name from organizations where status = 'ACTIVE' and is_test = $1 order by name", [localTestMode()])).rows as { id: string; name: string }[]) : [];
  const site = await publicSite();
  const subjects = [...new Set(pl.rows.map((r) => r.subject))];
  return (
    <div className="inv-page pl-page">
      <div className="inv-tools no-print">
        <Link href={internal ? (orgId ? `/internal/customers/${orgId}` : "/internal/books") : "/workspace/catalog"} className="btn secondary">← {t("pl.back")}</Link>
        <PrintButton label={t("invoice.print")} />
        {internal && (
          <form method="get" className="pl-org">
            <select name="org" defaultValue={orgId ?? ""} aria-label={t("pl.forCustomer")}>
              <option value="">{t("pl.general")}</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name.replace(/\s*\(TEST\)$/, "")}</option>)}
            </select>
            <button className="btn small secondary">{t("pl.show")}</button>
          </form>
        )}
      </div>
      <article className="inv pl">
        <header className="inv-head">
          <div><img src="/brand/printora-logo-color.svg" alt="PRINTORA" width={150} height={50} /><div className="small muted">{t("app.tagline")}</div></div>
          <div className="inv-title">
            <h1>{t("pl.title")}</h1>
            <div>{formatDate(pl.date)}</div>
            {pl.org && <div className="small"><strong>{pl.org.name}</strong>{pl.org.discountPct > 0 ? ` · ${t("pl.withDiscount", { p: pl.org.discountPct })}` : ""}</div>}
            <div className="small muted">{site.phone ?? COMPANY.phone}{site.telegramUrl ? ` · ${site.telegramUrl.replace("https://", "")}` : ""}</div>
          </div>
        </header>
        {pl.rows.length === 0 ? <p className="muted">{t("pl.empty")}</p> : (
          <div className="stmt-scroll"><table className="inv-table pl-table">
            <thead><tr><th>{t("pl.book")}</th><th className="num">{t("pl.pages")}</th>{pl.formats.map((f) => <th key={f.code} className="num">{f.code}</th>)}</tr></thead>
            {subjects.map((sub) => (
              <tbody key={sub}>
                <tr className="pl-subject"><td colSpan={2 + pl.formats.length}>{sub}</td></tr>
                {pl.rows.filter((r) => r.subject === sub).map((r) => (
                  <tr key={r.bookId}><td>{r.title}{r.level ? <span className="small muted"> · {r.level}</span> : null}{r.own ? <span className="small muted"> · {t("pl.own")}</span> : null}</td>
                    <td className="num">{r.pages ?? "—"}</td>
                    {pl.formats.map((f) => <td key={f.code} className="num">{r.prices[f.code] != null ? formatUZS(r.prices[f.code]!) : "—"}</td>)}</tr>
                ))}
              </tbody>
            ))}
          </table></div>
        )}
        <ul className="small pl-terms">
          <li>{t("pl.termPrice", { papers: pl.formats.map((f) => `${f.code} — ${f.paperName ?? ""}`).join(", ") })}</li>
          <li>{t("pl.termDelivery", { n: site.deliveryFreeFrom })}</li>
          <li>{t("pl.termOrder")}</li>
        </ul>
      </article>
    </div>
  );
}
