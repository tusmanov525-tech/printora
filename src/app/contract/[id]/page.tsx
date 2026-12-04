import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import PrintButton from "@/app/invoice/[id]/PrintButton";
import Seal from "@/components/Seal";
import AcceptContract from "@/components/AcceptContract";
import { formatDateTime } from "@/lib/date";
import { currentSession } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getContract } from "@/lib/services/contracts";
import { todayYmd } from "@/lib/services/finance";
import { formatDate } from "@/lib/date";
import { formatPhone } from "@/lib/phone";
import { COMPANY } from "@/config/company";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shartnoma — PRINTORA" };

const Line = ({ v }: { v: string | null | undefined }) => (v ? <>{v}</> : <span className="inv-blank" />);
const phone = (p: string | null) => (p && /^\+998\d{9}$/.test(p) ? formatPhone(p) : p);
/** a clause heading: «2. NARX VA TO‘LOV TARTIBI» — a number and capital letters only */
const isHeading = (l: string) => /^\d+\.\s+\S/.test(l) && l === l.toUpperCase() && /[A-Z]/.test(l);

/** 070 (PO 02.12.2026): «Shartnoma» — A4, printed or saved as PDF. Staff open any; a customer only its own (RLS). */
export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await currentSession();
  if (!s) redirect("/login");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const internal = !!s.internalRole;
  if (internal && !hasPermission(s, "customers.view")) redirect("/internal/noaccess");
  const ctx = internal ? { zone: "internal" as const, userId: s.userId }
    : s.activeOrgId ? { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId } : null;
  if (!ctx) redirect("/login");
  const c = await getContract(ctx, id, todayYmd());
  if (!c) notFound();
  const back = internal ? `/internal/customers/${c.orgId}` : "/workspace/balance";
  const seller = COMPANY.legalName || `«${COMPANY.name.toUpperCase()}»`;
  return (
    <div className="inv-page">
      <style>{"@media print { @page { size: A4 portrait; margin: 16mm 14mm; } }"}</style>
      <div className="inv-tools no-print">
        <Link href={back} className="btn secondary">← {t("stmt.back")}</Link>
        <PrintButton label={t("invoice.print")} />
        <span className="small muted">{t("ctr.pdfHint")}</span>
      </div>
      <article className="inv ctr">
        {c.cancelledAt && <div className="inv-stamp">{t("ctr.stampCancelled")}</div>}
        <header className="ctr-head">
          <img src="/brand/printora-logo-color.svg" alt="PRINTORA" width={130} height={43} />
          <h1>{t("ctr.doc", { n: c.number })}</h1>
          <div className="ctr-subject">{t("ctr.subject")}</div>
        </header>
        <div className="ctr-place"><span>{t("ctr.city")}</span><span>{formatDate(c.signedOn)}</span></div>
        <p className="ctr-p">{t("ctr.preamble", {
          seller, director: COMPANY.director, buyer: `«${c.buyerName}»`,
          buyerDirector: c.buyerDirector ? t("ctr.buyerBy", { name: c.buyerDirector }) : t("ctr.buyerByBlank"),
        })}</p>
        <div className="ctr-body">
          {c.body.split("\n").map((l, k) => (l.trim() === "" ? <div key={k} className="ctr-gap" />
            : isHeading(l.trim()) ? <h3 key={k}>{l.trim()}</h3> : <p key={k} className="ctr-p">{l}</p>))}
        </div>
        <p className="ctr-p ctr-term"><strong>{t("ctr.term", { from: formatDate(c.signedOn), to: formatDate(c.validUntil) })}</strong></p>

        <h3 className="ctr-req-title">{t("ctr.requisites")}</h3>
        <section className="inv-parties ctr-parties">
          <div>
            <h2>{t("ctr.seller")}</h2>
            <dl>
              <dt>{t("invoice.org")}</dt><dd><strong>{seller}</strong></dd>
              <dt>{t("invoice.inn")}</dt><dd><Line v={COMPANY.inn} /></dd>
              <dt>{t("invoice.address")}</dt><dd><Line v={COMPANY.address} /></dd>
              <dt>{t("invoice.phone")}</dt><dd><Line v={COMPANY.phone} /></dd>
              <dt>{t("invoice.account")}</dt><dd><Line v={COMPANY.bankAccount} /></dd>
              <dt>{t("invoice.bank")}</dt><dd><Line v={COMPANY.bankName} /></dd>
              <dt>MFO</dt><dd><Line v={COMPANY.mfo} /></dd>
            </dl>
            <div className="ctr-sign">
              <div>{t("ctr.director")}: <span className="inv-blank" /> <span className="small">{COMPANY.director}</span></div>
              <Seal id="ctrseal" />
            </div>
          </div>
          <div>
            <h2>{t("ctr.buyer")}</h2>
            <dl>
              <dt>{t("invoice.org")}</dt><dd><strong>«{c.buyerName}»</strong></dd>
              <dt>{t("invoice.inn")}</dt><dd><Line v={c.buyerInn} /></dd>
              <dt>{t("invoice.address")}</dt><dd><Line v={c.buyerAddress} /></dd>
              <dt>{t("invoice.phone")}</dt><dd><Line v={phone(c.buyerPhone)} /></dd>
              <dt>{t("invoice.account")}</dt><dd><Line v={c.buyerAccount} /></dd>
              <dt>{t("invoice.bank")}</dt><dd><Line v={c.buyerBank} /></dd>
              <dt>MFO</dt><dd><Line v={c.buyerMfo} /></dd>
            </dl>
            <div className="ctr-sign">
              <div>{t("ctr.director")}: <span className="inv-blank" /> <span className="small">{c.buyerDirector ?? ""}</span></div>
              <div className="inv-mp">{t("ctr.stamp")}</div>
            </div>
          </div>
        </section>
        {/* 071 (PO 04.12.2026): «shartnomaga "tasdiqlandi" degan pechat urilsin va kim qaysi kuni urgani yozib qo'yilsin» */}
        {c.acceptedAt && (
          <div className="ctr-accepted" role="img" aria-label={t("ctr.stampAccepted")}>
            <strong>✔ {t("ctr.stampAccepted")}</strong>
            <span>{c.acceptedByName ?? ""}</span>
            <span>{formatDateTime(c.acceptedAt)}</span>
            {c.acceptedVia && <span className="ctr-accepted-via">{t(`ctr.via.${c.acceptedVia}`)}</span>}
          </div>
        )}
        {!internal && !c.acceptedAt && !c.cancelledAt && c.validUntil >= todayYmd() && <AcceptContract id={c.id} />}
        {c.cancelledAt && <p className="small warn-text">{t("ctr.cancelledLine", { d: formatDate(c.cancelledAt), r: c.cancelReason ?? "" })}</p>}
        <p className="small muted inv-note">{t("ctr.note")}</p>
      </article>
    </div>
  );
}
