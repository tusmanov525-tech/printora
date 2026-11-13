import Link from "next/link";
import Cover from "./Cover";
import AddToCart from "./AddToCart";
import { formatUZS } from "@/lib/money";
import type { Book } from "@/lib/services/books";
import { t } from "@/i18n";

/** Customer store book card: cover and title open the book page; the button adds to the cart. */
export default function BookCard({ b, orgId }: { b: Book; orgId: string }) {
  const title = b.title.replace(/\s*\(TEST\)$/, "");
  return (
    <article className="book">
      <Link href={`/workspace/catalog/${b.id}`} className="book-link" aria-label={title}><Cover title={b.title} subject={b.subject} level={b.level} /></Link>
      <div className="book-body">
        <Link href={`/workspace/catalog/${b.id}`} className="book-title">{title}</Link>
        <div className="book-meta">{[b.subject, b.level].filter(Boolean).join(" · ")}</div>
        {b.orgId && <span className="badge private">{t("books2.privateBadge")}</span>}
        <div className="book-price">{formatUZS(b.priceTiyin)}</div>
        <div className="book-actions"><AddToCart orgId={orgId} bookId={b.id} title={title} /></div>
      </div>
    </article>
  );
}
