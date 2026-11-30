import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import PrintButton from "@/app/invoice/[id]/PrintButton";
import { currentSession } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { customerStatement, defaultPeriod, statementInput } from "@/lib/services/statement";
import { todayYmd } from "@/lib/services/finance";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { COMPANY } from "@/config/company";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hisob-kitob varag‘i — PRINTORA" };

/** PO 30.11.2026: «Hisob-kitob varag‘i» (akt sverka) for one customer and a period — printed or saved as PDF. */
export default async function StatementPage({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const s = await currentSession();
  if (!s) redirect("/login");
  const { orgId } = await params;
  if (!z.string().uuid().safeParse(orgId).success) notFound();
  const internal = !!s.internalRole;
  if (internal && !hasPermission(s, "customers.view") && !hasPermission(s, "debts.view")) redirect("/internal/noaccess");
  const ctx = internal ? { zone: "internal" as const, userId: s.userId }
    : s.activeOrgId ? { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId } : null;
  if (!ctx) redirect("/login");
  const sp = await searchParams;
  const today = todayYmd();
  const asked = statementInput.safeParse({ from: sp.from, to: sp.to });
  const period = asked.success ? asked.data : defaultPeriod(today);
  const st = await customerStatement(ctx, orgId, period);
  if (!st) notFound();
  const back = internal ? `/internal/customers/${orgId}` : "/workspace/balance";
  const quick = [
    { label: t("stmt.thisMonth"), ...defaultPeriod(today) },
    { label: t("stmt.lastMonth"), ...(() => { const d = new Date(today.slice(0, 8) + "01T00:00:00Z"); d.setUTCDate(0); const e = d.toISOString().slice(0, 10); return { from: e.slice(0, 8) + "01", to: e }; })() },
    { label: t("stmt.thisYear"), from: today.slice(0, 4) + "-01-01", to: today },
  ];
  const href = (p: { from: string; to: string }) => `/statement/${orgId}?from=${p.from}&to=${p.to}`;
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
            <h1>{t("stmt.title")}</h1>
            <div>{t("stmt.period", { from: formatDate(st.from), to: formatDate(st.to) })}</div>
            <div className="small muted">{t("invoice.date")}: {formatDate(today)}</div>
          </div>
        </header>
        <section className="inv-parties">
          <div>
            <h2>{t("invoice.seller")}</h2>
            <dl><dt>{t("invoice.org")}</dt><dd><strong>{COMPANY.legalName || COMPANY.name}</strong></dd>
              <dt>{t("invoice.phone")}</dt><dd>{COMPANY.phone}</dd></dl>
          </div>
          <div>
            <h2>{t("invoice.buyer")}</h2>
            <dl><dt>{t("invoice.org")}</dt><dd><strong>{st.org.name.replace(/\s*\(TEST\)$/, "")}</strong></dd>
              {st.org.phone && (<><dt>{t("invoice.phone")}</dt><dd>{formatPhone(st.org.phone)}</dd></>)}
              {st.org.address && (<><dt>{t("invoice.address")}</dt><dd>{st.org.address}</dd></>)}</dl>
          </div>
        </section>

        <div className="stmt-scroll"><table className="inv-table stmt-table">
          <thead><tr><th>{t("stmt.date")}</th><th>{t("stmt.what")}</th><th className="num">{t("stmt.billed")}</th><th className="num">{t("stmt.paid")}</th><th className="num">{t("stmt.balance")}</th></tr></thead>
          <tbody>
            <tr className="stmt-open"><td>{formatDate(st.from)}</td><td>{t("stmt.opening")}</td><td /><td /><td className="num">{formatUZS(st.openingTiyin)}</td></tr>
            {st.lines.length === 0 && <tr><td colSpan={5} className="muted">{t("stmt.empty")}</td></tr>}
            {st.lines.map((l, k) => (
              <tr key={k}>
                <td className="nowrap">{formatDate(l.date)}</td>
                <td>{l.kind === "ORDER" ? t("stmt.order", { code: l.ref, n: l.copies ?? 0 }) : l.kind === "ADVANCE" ? t("adv.stmtIn", { method: t(`payments.methods.${l.method}`) })
                  : l.kind === "REFUND" ? t("adv.stmtRefund", { method: t(`payments.methods.${l.method}`) }) : l.kind === "CREDIT" ? t("adv.stmtCredit") : t("stmt.payment", { code: l.ref, method: t(`payments.methods.${l.method}`) })}</td>
                <td className="num">{l.debitTiyin ? formatUZS(l.debitTiyin) : ""}</td>
                <td className="num">{l.creditTiyin ? formatUZS(l.creditTiyin) : ""}</td>
                <td className="num">{formatUZS(l.balanceTiyin)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={2}>{t("stmt.turnover")}</td><td className="num">{formatUZS(st.billedTiyin)}</td><td className="num">{formatUZS(st.paidTiyin)}</td><td /></tr>
            <tr className="inv-due"><td colSpan={4}>{st.closingTiyin >= 0 ? t("stmt.closing", { d: formatDate(st.to) }) : t("stmt.closingOver", { d: formatDate(st.to) })}</td><td className="num">{formatUZS(Math.abs(st.closingTiyin))}</td></tr>
          </tfoot>
        </table></div>
        <p className="small muted">{t("stmt.rule")}</p>
        <footer className="inv-sign stmt-sign">
          <div>{t("stmt.signPrintora")}: <span className="inv-blank" /><div className="small">{COMPANY.director}</div></div>
          <div>{t("stmt.signCustomer")}: <span className="inv-blank" /></div>
        </footer>
      </article>
    </div>
  );
}
