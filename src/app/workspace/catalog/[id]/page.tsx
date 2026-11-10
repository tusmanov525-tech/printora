import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import Cover from "@/components/Cover";
import BuyBox from "./BuyBox";
import { requireWorkspace } from "@/lib/auth/server";
import { getCatalogBook } from "@/lib/services/books";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** Presentation demo (PO 10.11.2026): book page in the customer store. */
export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireWorkspace();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const b = await getCatalogBook({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId }, id);
  if (!b) notFound();
  const title = b.title.replace(/\s*\(TEST\)$/, "");
  return (
    <>
      <p className="small back-link"><Link href="/workspace/catalog">← {t("store.back")}</Link></p>
      <div className="book-page">
        <div className="book-page-cover"><Cover title={b.title} subject={b.subject} level={b.level} large /></div>
        <div className="book-page-info">
          <div className="chips"><Link className="chip" href={`/workspace/catalog?subject=${encodeURIComponent(b.subject)}`}>{b.subject}</Link>{b.level && <span className="chip static">{b.level}</span>}</div>
          <h1 className="book-page-title">{title} {b.isTest && <span className="badge test">{t("books.test")}</span>}</h1>
          <div className="book-page-price">{formatUZS(b.priceTiyin)}</div>
          <dl className="kv">
            <dt>{t("store.subject")}</dt><dd>{b.subject}</dd>
            <dt>{t("store.level")}</dt><dd>{b.level ?? "—"}</dd>
            {b.pages && (<><dt>{t("books.fields.pages")}</dt><dd>{t("store.pages", { n: b.pages })}</dd></>)}
            <dt>{t("store.availability")}</dt><dd className="ok-text">{t("store.onDemand")}</dd>
          </dl>
          <BuyBox orgId={s.activeOrgId} bookId={b.id} title={title} priceTiyin={b.priceTiyin} />
          {b.description && (<div className="book-desc"><h2>{t("store.description")}</h2><p>{b.description}</p></div>)}
        </div>
      </div>
    </>
  );
}
