import Link from "next/link";
import BookCard from "@/components/BookCard";
import Icon from "@/components/Icon";
import { requireWorkspace } from "@/lib/auth/server";
import { listCatalog } from "@/lib/services/books";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
export default async function CatalogPage({ searchParams }: { searchParams: Promise<{ q?: string; subject?: string }> }) {
  const s = await requireWorkspace();
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 100);
  const subject = (sp.subject ?? "").slice(0, 80);
  const { books, subjects } = await listCatalog({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId }, { q, subject });
  const href = (sub: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (sub) p.set("subject", sub);
    const qs = p.toString();
    return "/workspace/catalog" + (qs ? "?" + qs : "");
  };
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t("catalog.title")}</h1>
          <div className="muted small">{t("catalog.count", { n: books.length })}</div>
        </div>
        <a className="btn secondary" href="/pricelist">📄 {t("pl.open")}</a>
      </div>
      <form action="/workspace/catalog" role="search" className="search-box big">
        {subject && <input type="hidden" name="subject" value={subject} />}
        <Icon name="search" size={20} />
        <input type="search" name="q" defaultValue={q} placeholder={t("store.search")} aria-label={t("store.search")} />
      </form>
      <div className="chips scroll">
        <Link className={"chip" + (!subject ? " active" : "")} href={href("")}>{t("catalog.all")}</Link>
        {subjects.map((sub) => (
          <Link key={sub} className={"chip" + (subject === sub ? " active" : "")} href={href(sub)}>{sub}</Link>
        ))}
      </div>
      {books.length === 0 ? (
        <div className="card muted">{t("catalog.empty")}</div>
      ) : (
        <div className="books">{books.map((b) => <BookCard key={b.id} b={b} orgId={s.activeOrgId} />)}</div>
      )}
    </>
  );
}
