import Link from "next/link";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import PrintButton from "@/app/invoice/[id]/PrintButton";
import { payslips } from "@/lib/services/payslips";
import { prevMonth } from "@/lib/services/monthSummary";
import { monthName } from "@/lib/services/salesReport";
import { todayYmd } from "@/lib/services/finance";
import { formatUZS } from "@/lib/money";
import { telegramConfigured } from "@/lib/services/telegram";
import { t } from "@/i18n";
import SendSlip from "./SendSlip";

export const dynamic = "force-dynamic";
/** PO 1.12.2026: «Oylik varaqlar» — every staff member's month on one page; print / PDF; send again. */
export default async function PayslipsPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const s = await requireInternal("payroll.view");
  const today = todayYmd();
  const asked = (await searchParams).m ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= today.slice(0, 7) ? asked : prevMonth(today.slice(0, 7));
  const list = await payslips({ zone: "internal", userId: s.userId }, month);
  const label = `${monthName(Number(month.slice(5, 7)))} ${month.slice(0, 4)}`;
  const canSend = hasPermission(s, "payroll.manage") && telegramConfigured();
  const next = (() => { const [y, m] = month.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; })();
  return (
    <div className="inv-page slip-page">
      <div className="inv-tools no-print">
        <Link href="/internal/payroll" className="btn secondary">← {t("slip.back")}</Link>
        <PrintButton label={t("invoice.print")} />
        <Link className="btn small secondary" href={`?m=${prevMonth(month)}`}>←</Link>
        <strong>{label}</strong>
        {next <= today.slice(0, 7) && <Link className="btn small secondary" href={`?m=${next}`}>→</Link>}
        {canSend && list.length > 0 && <SendSlip month={month} label={t("slip.sendAll")} />}
      </div>
      {list.length === 0 ? <div className="card muted">{t("slip.none")}</div> : list.map((p) => {
        const work = Object.entries(p.byStage).filter(([k, v]) => k !== "MONTHLY" && v);
        return (
          <article key={p.userId} className="inv slip">
            <header className="slip-head">
              <div><h2 style={{ margin: 0 }}>{p.name}</h2><div className="small muted">{p.position ?? ""}</div></div>
              <div className="small" style={{ textAlign: "right" }}><strong>{t("slip.title", { m: label })}</strong><br /><span className="muted">PRINTORA</span></div>
            </header>
            <table className="inv-table slip-table"><tbody>
              <tr><td>{t("slip.days")}</td><td className="num">{p.days}{p.late ? ` · ${t("slip.lateN", { n: p.late })}` : ""}</td></tr>
              {work.map(([k, v]) => <tr key={k}><td>{t(`pay.stage.${k}`)}</td><td className="num">{formatUZS(v!)}</td></tr>)}
              {p.byStage.MONTHLY ? <tr><td>{t("pay.stage.MONTHLY")}</td><td className="num">{formatUZS(p.byStage.MONTHLY)}</td></tr> : null}
              <tr className="slip-sum"><td>{t("slip.earned")}</td><td className="num">{formatUZS(p.earnedTiyin)}</td></tr>
              <tr><td>{t("slip.paid")}</td><td className="num">{formatUZS(p.paidTiyin)}</td></tr>
              <tr className="inv-due"><td>{t("slip.owed")}</td><td className="num">{formatUZS(Math.max(0, p.owedTiyin))}</td></tr>
            </tbody></table>
            <footer className="slip-foot small">
              <span>{t("slip.sign")}: ____________</span>
              {canSend && (p.linked ? <SendSlip month={month} userId={p.userId} label={t("slip.send")} /> : <span className="muted no-print">{t("slip.noTg")}</span>)}
            </footer>
          </article>
        );
      })}
      <p className="small muted no-print">{t("slip.rule")}</p>
    </div>
  );
}
