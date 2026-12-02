import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import PrintButton from "@/app/invoice/[id]/PrintButton";
import { currentSession } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { defaultPeriod, statementInput } from "@/lib/services/statement";
import { brandStatement } from "@/lib/services/brandStatement";
import { todayYmd } from "@/lib/services/finance";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { COMPANY } from "@/config/company";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
export const metadata = { title: "Brend bo‘yicha hisob-kitob — PRINTORA" };

/** 064 (PO 02.12.2026): every branch of a brand on one sheet — printed or saved as PDF. */
export default async function BrandStatementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const s = await currentSession();
  if (!s) redirect("/login");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const internal = !!s.internalRole;
  if (internal && !hasPermission(s, "customers.view") && !hasPermission(s, "debts.view")) redirect("/internal/noaccess");
  const ctx = internal ? { zone: "internal" as const, userId: s.userId }
    : s.activeOrgId ? { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId } : null;
  if (!ctx) redirect("/login");
  const sp = await searchParams;
  const today = todayYmd();
  const asked = statementInput.safeParse({ from: sp.from, to: sp.to });
  const period = asked.success ? asked.data : defaultPeriod(today);
  const st = await brandStatement(ctx, id, period, internal ? undefined : s.memberships.map((m) => m.orgId));
  if (!st) notFound();
  const back = internal ? `/internal/customers/${st.rows[0].orgId}` : "/workspace/balance";
  const quick = [
    { label: t("stmt.thisMonth"), ...defaultPeriod(today) },
    { label: t("stmt.lastMonth"), ...(() => { const d = new Date(today.slice(0, 8) + "01T00:00:00Z"); d.setUTCDate(0); const e = d.toISOString().slice(0, 10); return { from: e.slice(0, 8) + "01", to: e }; })() },
    { label: t("stmt.thisYear"), from: today.slice(0, 4) + "-01-01", to: today },
  ];
  const href = (p: { from: string; to: string }) => `/brand-statement/${id}?from=${p.from}&to=${p.to}`;
  const debt = (v: number) => (v >= 0 ? formatUZS(v) : `${formatUZS(-v)} ${t("bst.over")}`);
  return (
    <div className="inv-page">
      <div className="inv-tools no-print">
        <Link href={back} className="btn secondary">← {t("stmt.back")}</Link>
        <PrintButton label={t("invoice.print")} />
      </div>
      <form className="stmt-period no-print card" method="get">
        <label>{t("stmt.from")} <input type="date" name="from" defaultValue={st.from} max={today} /></label>
        <label>{t("stmt.to")} <input type="date" name="to" defaultValue={st.to} max={today} /></label>
        <button className="btn" type="submit">{t("stmt.show")}</button>
        <span className="chips">{quick.map((q) => <Link key={q.label} className={`chip${q.from === st.from && q.to === st.to ? " active" : ""}`} href={href(q)}>{q.label}</Link>)}</span>
        {!asked.success && (sp.from || sp.to) && <span className="small warn-text">{t("stmt.badPeriod")}</span>}
      </form>

      <article className="inv stmt">
        <header className="inv-head">
          <div>
            <img src="/brand/printora-logo-color.svg" alt="PRINTORA" width={150} height={50} />
            <div className="small muted">{t("app.tagline")}</div>
          </div>
          <div className="inv-title">
            <h1>{t("bst.title")}</h1>
            <div><strong>{st.brand.name}</strong> · {t("bst.branches", { n: st.rows.length })}</div>
            <div>{t("stmt.period", { from: formatDate(st.from), to: formatDate(st.to) })}</div>
            <div className="small muted">{COMPANY.legalName || COMPANY.name} · {t("invoice.date")}: {formatDate(today)}</div>
          </div>
        </header>

        <div className="stmt-scroll"><table className="inv-table stmt-table bst-table">
          <thead><tr><th>{t("bst.branch")}</th><th className="num">{t("bst.opening")}</th><th className="num">{t("bst.billed")}</th><th className="num">{t("stmt.paid")}</th><th className="num">{t("bst.closing")}</th></tr></thead>
          <tbody>{st.rows.map((r) => {
            const own = internal || r.orgId === s.activeOrgId;
            return (
              <tr key={r.orgId}>
                <td>{own ? <Link href={`/statement/${r.orgId}?from=${st.from}&to=${st.to}`}>{r.name}</Link> : r.name} <span className="small muted">{r.prefix}</span></td>
                <td className="num">{debt(r.openingTiyin)}</td>
                <td className="num">{formatUZS(r.billedTiyin)}<div className="small muted">{t("bst.orders", { n: r.orders })}</div></td>
                <td className="num">{formatUZS(r.paidTiyin)}</td>
                <td className="num"><strong>{debt(r.closingTiyin)}</strong></td>
              </tr>);
          })}</tbody>
          <tfoot>
            <tr className="inv-due"><td>{t("bst.total")}</td><td className="num">{debt(st.totals.openingTiyin)}</td>
              <td className="num">{formatUZS(st.totals.billedTiyin)}<div className="small">{t("bst.orders", { n: st.totals.orders })}</div></td>
              <td className="num">{formatUZS(st.totals.paidTiyin)}</td><td className="num">{debt(st.totals.closingTiyin)}</td></tr>
          </tfoot>
        </table></div>
        <p className="small muted">{t("bst.rule")}{st.partial ? " " + t("bst.partial") : ""}</p>
      </article>
    </div>
  );
}
