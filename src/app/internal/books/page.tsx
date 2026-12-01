import Link from "next/link";
import Cover from "@/components/Cover";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { listAllBooks } from "@/lib/services/books";
import { listCustomers } from "@/lib/services/customers";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import BookForm from "./BookForm";
import { bookCosts } from "@/lib/services/bookCost";
import { listPaperTypes } from "@/lib/services/paper";

export const dynamic = "force-dynamic";
export default async function BooksPage({ searchParams }: { searchParams: Promise<{ denied?: string; q?: string; subject?: string }> }) {
  const s = await requireInternal("books.view");
  const sp = await searchParams;
  const all = await listAllBooks({ zone: "internal", userId: s.userId });
  const canManage = hasPermission(s, "books.manage");
  const costs = hasPermission(s, "warehouse.view") || hasPermission(s, "finance.view") ? await bookCosts({ zone: "internal", userId: s.userId }) : null; // 025
  const orgs = (await listCustomers({ zone: "internal", userId: s.userId })).filter((o) => o.status === "ACTIVE").map((o) => ({ id: o.id, name: o.name }));
  const subjects = [...new Set(all.map((b) => b.subject))].sort((a, b) => a.localeCompare(b));
  const q = (sp.q ?? "").trim().slice(0, 100).toLowerCase();
  const subject = (sp.subject ?? "").slice(0, 80);
  const books = all.filter((b) => (!subject || b.subject === subject) && (!q || b.title.toLowerCase().includes(q) || b.subject.toLowerCase().includes(q)));
  const href = (sub: string) => { const p = new URLSearchParams(); if (sp.q) p.set("q", sp.q); if (sub) p.set("subject", sub); const x = p.toString(); return "/internal/books" + (x ? "?" + x : ""); };
  return (
    <>
      {sp.denied && <div className="alert error">{t("common.denied")}</div>}
      <div className="page-head"><div><h1>{t("books.title")}</h1><div className="muted small">{t("catalog.count", { n: books.length })}</div></div>
        <a className="btn secondary" href="/pricelist">📄 {t("pl.open")}</a></div>
      <div className="toolbar">
        <form action="/internal/books" role="search" className="search-box">
          {subject && <input type="hidden" name="subject" value={subject} />}
          <Icon name="search" size={18} />
          <input type="search" name="q" defaultValue={sp.q ?? ""} placeholder={t("admin.books.search")} aria-label={t("admin.books.search")} />
        </form>
      </div>
      <nav className="chips">
        <Link className={`chip${subject ? "" : " active"}`} href={href("")}>{t("admin.books.allSubjects")}</Link>
        {subjects.map((x) => <Link key={x} className={`chip${subject === x ? " active" : ""}`} href={href(x)}>{x}</Link>)}
      </nav>
      <div className="split">
        <div>
          <div className="table-wrap">
            <table className="stack books-table">
              <thead><tr><th>{t("admin.books.cover")}</th><th>{t("books.fields.title")}</th><th>{t("books.fields.subject")}</th><th>{t("books.fields.level")}</th><th className="num">{t("books.fields.price")}</th><th>{t("books2.owner")}</th><th>{t("orders.status")}</th></tr></thead>
              <tbody>
                {books.map((b) => (
                  <tr key={b.id} className="clickable">
                    <td data-label={t("admin.books.cover")}><Link href={`/internal/books/${b.id}`} className="thumb"><Cover title={b.title} subject={b.subject} level={b.level} small /></Link></td>
                    <td data-label={t("books.fields.title")}>
                      <Link href={`/internal/books/${b.id}`}><strong>{b.title.replace(/\s*\(TEST\)$/, "")}</strong></Link>{" "}
                      {b.isTest && <span className="badge test">{t("books.test")}</span>}
                      {b.pages && <div className="small muted">{t("store.pages", { n: b.pages })}</div>}
                    </td>
                    <td data-label={t("books.fields.subject")}>{b.subject}</td>
                    <td data-label={t("books.fields.level")}>{b.level ?? "—"}</td>
                    <td data-label={t("books.fields.price")} className="num"><strong>{formatUZS(b.priceTiyin)}</strong>
                      {costs?.get(b.id) && <div className="small muted nowrap">{t("cost.short")}: {formatUZS(costs.get(b.id)!.costTiyin)}{costs.get(b.id)!.complete ? "" : " *"}</div>}</td>
                    <td data-label={t("books2.owner")} className="small">{b.orgId ? <><span className="badge private">{t("books2.private")}: {b.ownerName}</span>{b.brandName && <span className="small muted"> · {t("brand.shared", { brand: b.brandName, n: b.brandBranches })}</span>}</> : <span className="muted">{t("books2.everyone")}</span>}</td>
                    <td data-label={t("orders.status")}>{b.isActive ? <span className="badge ok">{t("books.status.active")}</span> : <span className="badge">{t("books.status.hidden")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted">{t("admin.books.formatNote")}</p>
        </div>
        {canManage && (
          <div className="card">
            <h2>{t("books.add")}</h2>
            <BookForm subjects={subjects} orgs={orgs} papers={(await listPaperTypes({ zone: "internal", userId: s.userId })).filter((p) => p.isActive).map((p) => ({ id: p.id, name: `${p.formatCode} · ${p.name}`, isDefault: p.isDefault && p.formatCode === "A4" }))} />
          </div>
        )}
      </div>
    </>
  );
}
