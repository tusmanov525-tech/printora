import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import PrintButton from "./PrintButton";
import { currentSession } from "@/lib/auth/server";
import { getOrder } from "@/lib/services/orders";
import { listPayments, orderBalance } from "@/lib/services/payments";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { somInWords } from "@/lib/numberWords";
import { COMPANY } from "@/config/company";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hisob — PRINTORA" };

/** PO 13.11.2026: a stamp-like mark with PRINTORA instead of the empty "M.O‘." circle. */
function Seal({ id }: { id: string }) {
  return (
    <svg className="inv-seal" viewBox="0 0 120 120" role="img" aria-label="PRINTORA">
      <defs><path id={id} d="M60,60 m-45,0 a45,45 0 1,1 90,0 a45,45 0 1,1 -90,0" /></defs>
      <circle cx="60" cy="60" r="57" fill="none" stroke="currentColor" strokeWidth="3" />
      <circle cx="60" cy="60" r="35" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <text fontSize="11.5" fontWeight="700" letterSpacing="1.6" fill="currentColor"><textPath href={`#${id}`}>★ PRINTORA ★ NAMANGAN SHAHRI ★</textPath></text>
      <text x="60" y="58" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="currentColor">PRINTORA</text>
      <text x="60" y="72" textAnchor="middle" fontSize="7" fontWeight="700" fill="currentColor" letterSpacing="1">NASHRIYOT</text>
    </svg>
  );
}

const Line = ({ v }: { v: string }) => (v ? <>{v}</> : <span className="inv-blank" />);

/**
 * Invoice (hisob) for one order — PO 13.11.2026: "Mijozga berib yuborish uchun INVOICE".
 * PRINTORA staff open any order; a customer only its own (RLS). Printed or saved as PDF from the browser.
 * This is a payment invoice, not the official electronic tax invoice (e-faktura).
 */
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const s = await currentSession();
  if (!s) redirect("/login");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const ctx = s.internalRole ? { zone: "internal" as const, userId: s.userId }
    : s.activeOrgId ? { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId } : null;
  if (!ctx) redirect("/login");
  const order = await getOrder(ctx, id);
  if (!order) notFound();
  const payments = await listPayments(ctx, id);
  const { paidTiyin } = orderBalance(order.status, order.totalTiyin, payments);
  const due = Math.max(0, order.totalTiyin - paidTiyin);
  const back = ctx.zone === "internal" ? `/internal/orders/${id}` : `/workspace/orders/${id}`;
  const cancelled = order.status === "CANCELLED";

  return (
    <div className="inv-page">
      <div className="inv-tools no-print">
        <Link href={back} className="btn secondary">← {t("invoice.back")}</Link>
        <PrintButton label={t("invoice.print")} />
        <span className="small muted">{t("invoice.pdfHint")}</span>
      </div>

      <div className="inv-sheet">
      {[1, 2].map((copy) => (
        <article className={copy === 2 ? "inv print-only" : "inv"} key={copy}>
          <div className="inv-copy print-only">{t(`invoice.copy${copy}`)}</div>
          {cancelled && <div className="inv-stamp">{t("orders.statusLabels.CANCELLED")}</div>}
          <header className="inv-head">
            <div>
              <img src="/brand/printora-logo-color.svg" alt="PRINTORA" width={150} height={50} />
              <div className="small muted">{t("app.tagline")}</div>
            </div>
            <div className="inv-title">
              <h1>{t("invoice.title", { n: order.code })}</h1>
              <div>{t("invoice.date")}: <strong>{formatDate(new Date())}</strong></div>
              <div className="small muted">{t("invoice.orderDate")}: {formatDate(order.createdAt)}</div>
            </div>
          </header>
  
          <section className="inv-parties">
            <div>
              <h2>{t("invoice.seller")}</h2>
              <dl>
                <dt>{t("invoice.org")}</dt><dd><strong><Line v={COMPANY.legalName || COMPANY.name} /></strong></dd>
                {/* PO 13.11.2026: STIR and bank account are not needed for now — shown only when filled in */}
                {COMPANY.inn && (<><dt>{t("invoice.inn")}</dt><dd>{COMPANY.inn}</dd></>)}
                <dt>{t("invoice.address")}</dt><dd><Line v={COMPANY.address} /></dd>
                <dt>{t("invoice.phone")}</dt><dd><Line v={COMPANY.phone} /></dd>
                {COMPANY.bankAccount && (<><dt>{t("invoice.account")}</dt><dd>{COMPANY.bankAccount}</dd>
                  <dt>{t("invoice.bank")}</dt><dd><Line v={COMPANY.bankName} />{COMPANY.mfo ? `, MFO ${COMPANY.mfo}` : ""}</dd></>)}
              </dl>
            </div>
            <div>
              <h2>{t("invoice.buyer")}</h2>
              <dl>
                <dt>{t("invoice.org")}</dt><dd><strong>{order.orgName}</strong></dd>
                <dt>{t("invoice.phone")}</dt><dd>{order.orgPhone ? formatPhone(order.orgPhone) : <Line v="" />}</dd>
                <dt>{t("invoice.address")}</dt><dd>{order.orgAddress ?? <Line v="" />}</dd>
                {order.delivery && (<><dt>{t("delivery.title")}</dt><dd>{order.delivery.name}, {formatPhone(order.delivery.phone)}<br />{order.delivery.address}</dd></>)}
              </dl>
            </div>
          </section>
  
          <table className="inv-table">
            <thead><tr><th>№</th><th>{t("orders.book")}</th><th className="num">{t("orders.qty")}</th><th className="num">{t("orders.unit")}</th><th className="num">{t("orders.sum")}</th></tr></thead>
            <tbody>
              {order.items.map((i, k) => (
                <tr key={k}><td>{k + 1}</td><td>{i.title.replace(/\s*\(TEST\)$/, "")}{i.paperName && <span className="small"> · {i.formatCode ? `${i.formatCode}, ` : ""}{t("paper.label").toLowerCase()}: {i.paperName}</span>}</td><td className="num">{i.quantity}</td><td className="num">{formatUZS(i.unitTiyin)}</td><td className="num">{formatUZS(i.totalTiyin)}</td></tr>
              ))}
            </tbody>
            <tfoot>
              {order.discountPct > 0 && <tr><td colSpan={4}>{t("discount.applied", { p: order.discountPct })}</td><td className="num">−{formatUZS(order.savedTiyin)}</td></tr>}
              <tr><td colSpan={4}>{t("orders.total")}{COMPANY.vatPayer ? "" : ` (${t("invoice.noVat")})`}</td><td className="num">{formatUZS(order.totalTiyin)}</td></tr>
              {paidTiyin > 0 && <tr className="inv-paid"><td colSpan={4}>{t("payments.paid")}</td><td className="num">−{formatUZS(paidTiyin)}</td></tr>}
              <tr className="inv-due"><td colSpan={4}>{t("invoice.due")}</td><td className="num">{formatUZS(cancelled ? 0 : due)}</td></tr>
            </tfoot>
          </table>
          <p className="inv-words">{t("invoice.inWords")}: <strong>{somInWords(cancelled ? 0 : due)}</strong></p>
  
          <footer className="inv-sign">
            <div>{t("invoice.director")}: <span className="inv-blank" /><div className="small">{COMPANY.director}</div></div>
            <div>{t("invoice.accountant")}: <span className="inv-blank" /></div>
            <Seal id={`seal${copy}`} />
          </footer>
          <p className="small muted inv-note">{t("invoice.note")}</p>
        </article>
      ))}
      </div>
    </div>
  );
}
